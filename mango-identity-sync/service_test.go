package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

type fakeIdentity struct {
	accounts map[string]string
	fail     bool
	writes   int
}

func (f *fakeIdentity) Authenticate(_ context.Context, token string) (Account, error) {
	if token != "test-own-token" {
		return Account{}, errors.New("unauthorized")
	}
	return f.Get(context.Background(), "subject-own")
}
func (f *fakeIdentity) Get(_ context.Context, id string) (Account, error) {
	if f.fail {
		return Account{}, errors.New("offline")
	}
	n, ok := f.accounts[id]
	if !ok {
		return Account{}, errors.New("missing")
	}
	return Account{ID: id, Username: n}, nil
}
func (f *fakeIdentity) Available(_ context.Context, n, id string) error {
	for k, v := range f.accounts {
		if k != id && strings.EqualFold(v, n) {
			return errConflict
		}
	}
	return nil
}
func (f *fakeIdentity) Rename(ctx context.Context, id, n string) error {
	if f.fail {
		return errors.New("offline")
	}
	if e := f.Available(ctx, n, id); e != nil {
		return e
	}
	f.accounts[id] = n
	f.writes++
	return nil
}

func TestUsernameValidation(t *testing.T) {
	for _, v := range []string{"aa", "abc/def", "абв", "name@host", "a.b", strings.Repeat("a", 33)} {
		if _, e := normalized(v); e == nil {
			t.Errorf("accepted %q", v)
		}
	}
	if n, e := normalized(" New_Name "); e != nil || n != "new_name" {
		t.Fatal(n, e)
	}
}
func TestUnauthorizedAndCrossOrigin(t *testing.T) {
	s := &Service{IDP: &fakeIdentity{accounts: map[string]string{"subject-own": "old"}}, Origin: "https://id.test", Slots: make(chan struct{}, 2)}
	for _, tc := range []struct {
		origin, token string
		want          int
	}{{"https://evil.test", "test-own-token", 403}, {"https://id.test", "forged", 401}, {"", "test-own-token", 403}} {
		r := httptest.NewRequest("POST", "/api/identity/username", strings.NewReader(`{}`))
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "Bearer "+tc.token)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Fatal(w.Code, tc.want)
		}
	}
}

// Three independent PostgreSQL databases reproduce the actual BIGINT/UUID and
// identity-link layouts. TEST_DSN must point to an explicitly disposable DB.
func TestIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DSN")
	if dsn == "" {
		t.Skip("TEST_DSN not set")
	}
	ctx := context.Background()
	admin, e := pgxpool.New(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer admin.Close()
	var dbname string
	admin.QueryRow(ctx, `SELECT current_database()`).Scan(&dbname)
	if dbname != "identity_sync_test" {
		t.Fatal("refusing non-test database")
	}
	_, e = admin.Exec(ctx, `DROP SCHEMA public CASCADE; CREATE SCHEMA public`)
	if e != nil {
		t.Fatal(e)
	}
	journal, _ := os.ReadFile("journal.sql")
	if _, e = admin.Exec(ctx, string(journal)); e != nil {
		t.Fatal(e)
	}
	fake := &fakeIdentity{accounts: map[string]string{"subject-own": "old_login", "subject-other": "occupied_id"}}
	s := &Service{DB: admin, IDP: fake, Origin: "https://id.test", Slots: make(chan struct{}, 2)}
	sqlraw, _ := os.ReadFile("adapter.sql")
	for i, name := range []string{"SocialNet", "CloudBox", "Messenger"} {
		table, col, _ := adapterSpec(name)
		db := "identity_adapter_test_" + fmt.Sprint(i)
		admin.Exec(ctx, `DROP DATABASE IF EXISTS `+db+` WITH (FORCE)`)
		if _, e = admin.Exec(ctx, `CREATE DATABASE `+db); e != nil {
			t.Fatal(e)
		}
		cfg, e := pgxpool.ParseConfig(dsn)
		if e != nil {
			t.Fatal(e)
		}
		cfg.ConnConfig.Database = db
		p, e := pgxpool.NewWithConfig(ctx, cfg)
		if e != nil {
			t.Fatal(e)
		}
		defer p.Close()
		kind := "bigint"
		own, other := "1", "2"
		if i == 2 {
			kind = "uuid"
			own = "00000000-0000-4000-8000-000000000001"
			other = "00000000-0000-4000-8000-000000000002"
		}
		_, e = p.Exec(ctx, `CREATE TABLE users(id `+kind+` PRIMARY KEY,username text UNIQUE NOT NULL,password_hash text NOT NULL DEFAULT 'never-read'); CREATE TABLE `+table+`(`+col+` `+kind+` REFERENCES users(id),issuer text,subject text,UNIQUE(issuer,subject));`)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = p.Exec(ctx, `INSERT INTO users(id,username) VALUES($1,'local_old'),($2,'occupied_app')`, own, other); e != nil {
			t.Fatal(e)
		}
		if _, e = p.Exec(ctx, `INSERT INTO `+table+` VALUES($1,'https://id.test/realms/mango','subject-own')`, own); e != nil {
			t.Fatal(e)
		}
		role := "identity_test_broker"
		admin.Exec(ctx, `DO $$ BEGIN CREATE ROLE identity_test_broker LOGIN PASSWORD 'disposable'; EXCEPTION WHEN duplicate_object THEN NULL; END $$`)
		sql := strings.NewReplacer("__LINK_TABLE__", table, "__LINK_COLUMN__", col, "__BROKER_ROLE__", role).Replace(string(sqlraw))
		if _, e = p.Exec(ctx, sql); e != nil {
			t.Fatal(e)
		}
		cfg.ConnConfig.User = role
		cfg.ConnConfig.Password = "disposable"
		b, e := pgxpool.NewWithConfig(ctx, cfg)
		if e != nil {
			t.Fatal(e)
		}
		defer b.Close()
		s.Adapters = append(s.Adapters, &Adapter{Name: name, Issuer: "https://id.test/realms/mango", Table: table, Column: col, DB: b})
	}
	post := func(name, expected, id string, check bool) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(map[string]any{"username": name, "expected": expected, "request_id": id, "check_only": check})
		r := httptest.NewRequest("POST", "/api/identity/username", strings.NewReader(string(raw)))
		r.Header.Set("Origin", s.Origin)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "Bearer test-own-token")
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		return w
	}
	for _, name := range []string{"occupied_id", "OCCUPIED_APP"} {
		w := post(name, "old_login", "", true)
		if w.Code != 409 {
			t.Fatal(w.Code, w.Body.String())
		}
		if fake.writes != 0 {
			t.Fatal("identity mutated on collision")
		}
	}
	id := "00000000-0000-4000-8000-000000000001"
	w := post("shared_new", "old_login", id, false)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"stage":"complete"`) {
		t.Fatal(w.Code, w.Body.String())
	}
	for _, a := range s.Adapters {
		v, e := a.Lookup(ctx, "subject-own")
		if e != nil || v.Username != "shared_new" {
			t.Fatal(v, e)
		}
		var count int
		a.DB.QueryRow(ctx, `SELECT count(*) FROM users`).Scan(&count)
		if count != 2 {
			t.Fatal("account creation detected")
		}
		if _, e = a.DB.Exec(ctx, `SELECT password_hash FROM users`); e == nil {
			t.Fatal("broker can read passwords")
		}
	}
	w = post("shared_new", "old_login", id, false)
	if w.Code != 200 || fake.writes != 1 {
		t.Fatal("retry not idempotent", w.Code, fake.writes)
	}
	// Crash/restart after the identity rename and before all local commits.
	targets, e := s.check(ctx, Account{ID: "subject-own", Username: "shared_new"}, "after_restart")
	if e != nil {
		t.Fatal(e)
	}
	j := &Job{ID: "00000000-0000-4000-8000-000000000002", Subject: "subject-own", Before: "shared_new", Username: "after_restart", Stage: "preparing", Targets: targets}
	raw, _ := json.Marshal(j)
	admin.Exec(ctx, `INSERT INTO username_jobs(id,subject,state,payload) VALUES($1,$2,$3,$4)`, j.ID, j.Subject, j.Stage, raw)
	for i, a := range s.Adapters {
		if e = a.Reserve(ctx, j, targets[i]); e != nil {
			t.Fatal(e)
		}
	}
	// Competing ordinary writer cannot steal a reserved name, even with case changes.
	cfg, _ := pgxpool.ParseConfig(dsn)
	cfg.ConnConfig.Database = "identity_adapter_test_0"
	ordinary, _ := pgxpool.NewWithConfig(ctx, cfg)
	defer ordinary.Close()
	if _, e = ordinary.Exec(ctx, `UPDATE users SET username='AFTER_RESTART' WHERE id=2`); e == nil {
		t.Fatal("reservation bypassed")
	}
	if _, e = ordinary.Exec(ctx, `UPDATE users SET username='diverged' WHERE id=1`); e == nil {
		t.Fatal("managed username changed locally")
	}
	if _, e = ordinary.Exec(ctx, `DELETE FROM identity_links WHERE subject='subject-own'`); e == nil {
		t.Fatal("unlink raced with rename")
	}
	j.Stage = "applying"
	s.save(ctx, j)
	fake.Rename(ctx, j.Subject, j.Username)
	s.Adapters[0].Apply(ctx, j, targets[0])
	restarted := *s
	restarted.recover(ctx)
	done, e := s.latest(ctx, j.Subject)
	if e != nil || done.Stage != "complete" {
		t.Fatal(done, e)
	}
	for _, a := range s.Adapters {
		v, _ := a.Lookup(ctx, j.Subject)
		if v.Username != j.Username {
			t.Fatal("partial rename")
		}
	}
	// Unlink restores standalone local management after a completed operation.
	if _, e = ordinary.Exec(ctx, `DELETE FROM identity_links WHERE subject='subject-own'`); e != nil {
		t.Fatal(e)
	}
	if _, e = ordinary.Exec(ctx, `UPDATE users SET username='standalone' WHERE id=1`); e != nil {
		t.Fatal(e)
	}
	// Unrelated accounts remain untouched.
	for _, a := range s.Adapters {
		var count int
		a.DB.QueryRow(ctx, `SELECT count(*) FROM users WHERE username='occupied_app'`).Scan(&count)
		if count != 1 {
			t.Fatal("unrelated account changed")
		}
	}
	t.Log("PASS: three databases, stable IDs, conflicts, idempotency, least privilege, restart recovery, reservation and unlink races, standalone mode")
	_ = time.Second
	_ = http.MethodGet
}
