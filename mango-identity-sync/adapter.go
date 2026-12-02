package main

import (
	"context"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"strings"
)

type Target struct {
	Service  string `json:"service"`
	ID       string `json:"id,omitempty"`
	Username string `json:"username,omitempty"`
	Linked   bool   `json:"linked"`
}
type Adapter struct {
	Name, Issuer, Table, Column string
	DB                          *pgxpool.Pool
}

func (a *Adapter) query() string {
	return `SELECT u.id::text,u.username::text FROM public.users u JOIN public.` + a.Table + ` l ON l.` + a.Column + `=u.id WHERE l.issuer=$1 AND l.subject=$2`
}
func (a *Adapter) Lookup(ctx context.Context, subject string) (t Target, err error) {
	t.Service = a.Name
	err = a.DB.QueryRow(ctx, a.query(), a.Issuer, subject).Scan(&t.ID, &t.Username)
	if errors.Is(err, pgx.ErrNoRows) {
		return t, nil
	}
	t.Linked = err == nil
	return
}
func (a *Adapter) Check(ctx context.Context, name, id string) error {
	var exists bool
	err := a.DB.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM public.users WHERE lower(username::text)=$1 AND id::text<>$2) OR EXISTS(SELECT 1 FROM public.mango_username_reservations WHERE name=$1 AND user_id<>$2)`, name, id).Scan(&exists)
	if err == nil && exists {
		return errConflict
	}
	return err
}
func (a *Adapter) Reserve(ctx context.Context, j *Job, t Target) error {
	tx, e := a.DB.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(context.Background())
	// Serialize with ordinary registrations/renames, including case variants.
	// Locks are acquired before checking to close the check/insert race.
	names := []string{strings.ToLower(t.Username), j.Username}
	if names[0] > names[1] {
		names[0], names[1] = names[1], names[0]
	}
	for _, n := range names {
		if n != "" {
			if _, e = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,72813))`, n); e != nil {
				return e
			}
		}
	}
	if t.Linked {
		var id, old string
		e = tx.QueryRow(ctx, a.query()+` FOR UPDATE OF u`, a.Issuer, j.Subject).Scan(&id, &old)
		if e != nil {
			return e
		}
		if id != t.ID || old != t.Username {
			return errors.New("link or username changed")
		}
	}
	var conflict bool
	e = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM public.users WHERE lower(username::text)=$1 AND id::text<>$2)`, j.Username, t.ID).Scan(&conflict)
	if e != nil {
		return e
	}
	if conflict {
		return errConflict
	}
	// Even an unlinked service participates in collision checking. No account is
	// created and no identity is ever adopted by matching email/username.
	for _, n := range names {
		if n == "" {
			continue
		}
		tag, e := tx.Exec(ctx, `INSERT INTO public.mango_username_reservations(name,operation,user_id) VALUES($1,$2::uuid,$3) ON CONFLICT(name) DO UPDATE SET name=EXCLUDED.name WHERE mango_username_reservations.operation=EXCLUDED.operation`, n, j.ID, t.ID)
		if e != nil {
			return e
		}
		if tag.RowsAffected() != 1 {
			return errConflict
		}
	}
	return tx.Commit(ctx)
}
func (a *Adapter) Apply(ctx context.Context, j *Job, t Target) error {
	if !t.Linked {
		return nil
	}
	tx, e := a.DB.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(context.Background())
	var id, name string
	e = tx.QueryRow(ctx, a.query()+` FOR UPDATE OF u`, a.Issuer, j.Subject).Scan(&id, &name)
	if e != nil {
		return e
	}
	if id != t.ID || (name != t.Username && name != j.Username) {
		return errors.New("identity changed; manual review required")
	}
	var count int
	e = tx.QueryRow(ctx, `SELECT count(*) FROM public.mango_username_reservations WHERE name=$1 AND operation=$2::uuid AND user_id=$3`, j.Username, j.ID, t.ID).Scan(&count)
	if e != nil {
		return e
	}
	if count != 1 {
		return errors.New("reservation missing")
	}
	tag, e := tx.Exec(ctx, `UPDATE public.users SET username=$1 WHERE id::text=$2`, j.Username, t.ID)
	if e != nil {
		return e
	}
	if tag.RowsAffected() != 1 {
		return errors.New("account missing")
	}
	_, e = tx.Exec(ctx, `INSERT INTO public.mango_username_managed(user_id,issuer,subject) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET issuer=EXCLUDED.issuer,subject=EXCLUDED.subject`, t.ID, a.Issuer, j.Subject)
	if e != nil {
		return e
	}
	return tx.Commit(ctx)
}
func (a *Adapter) Release(ctx context.Context, id string) error {
	_, e := a.DB.Exec(ctx, `DELETE FROM public.mango_username_reservations WHERE operation=$1::uuid`, id)
	return e
}
func adapterSpec(name string) (string, string, error) {
	switch name {
	case "SocialNet":
		return "identity_links", "local_user_id", nil
	case "CloudBox":
		return "identity_links", "user_id", nil
	case "Messenger":
		return "federated_identity_links", "local_user_id", nil
	}
	return "", "", fmt.Errorf("unknown adapter %s", name)
}
