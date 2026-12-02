package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"io"
	"log"
	"net/http"
	"regexp"
	"strings"
	"time"
)

type Job struct {
	ID       string   `json:"id"`
	Subject  string   `json:"subject"`
	Before   string   `json:"before"`
	Username string   `json:"username"`
	Stage    string   `json:"stage"`
	Message  string   `json:"message"`
	Targets  []Target `json:"targets"`
}
type Service struct {
	DB       *pgxpool.Pool
	IDP      IdentityProvider
	Adapters []*Adapter
	Origin   string
	Slots    chan struct{}
}

var usernameRE = regexp.MustCompile(`^[a-z0-9_]{3,32}$`)
var uuidRE = regexp.MustCompile(`^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$`)

func normalized(s string) (string, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	if !usernameRE.MatchString(s) {
		return "", errors.New("Используйте от 3 до 32 латинских букв, цифр или знаков подчёркивания.")
	}
	return s, nil
}
func (s *Service) lock(ctx context.Context) (func(), error) {
	c, e := s.DB.Acquire(ctx)
	if e != nil {
		return nil, e
	}
	var ok bool
	e = c.QueryRow(ctx, `SELECT pg_try_advisory_lock(72813,1)`).Scan(&ok)
	if e != nil || !ok {
		c.Release()
		return nil, errors.New("busy")
	}
	return func() { c.Exec(context.Background(), `SELECT pg_advisory_unlock(72813,1)`); c.Release() }, nil
}
func (s *Service) save(ctx context.Context, j *Job) error {
	b, e := json.Marshal(j)
	if e != nil {
		return e
	}
	_, e = s.DB.Exec(ctx, `UPDATE username_jobs SET state=$2,payload=$3::jsonb,updated_at=now() WHERE id=$1::uuid`, j.ID, j.Stage, b)
	return e
}
func (s *Service) latest(ctx context.Context, subject string) (*Job, error) {
	var raw []byte
	e := s.DB.QueryRow(ctx, `SELECT payload FROM username_jobs WHERE subject=$1 ORDER BY created_at DESC LIMIT 1`, subject).Scan(&raw)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, nil
	}
	if e != nil {
		return nil, e
	}
	var j Job
	e = json.Unmarshal(raw, &j)
	return &j, e
}
func terminal(j *Job) bool { return j.Stage == "complete" || j.Stage == "failed" }
func (s *Service) check(ctx context.Context, a Account, name string) ([]Target, error) {
	if e := s.IDP.Available(ctx, name, a.ID); e != nil {
		if errors.Is(e, errConflict) {
			return nil, errors.New("Mango ID: имя уже занято.")
		}
		return nil, errors.New("Mango ID недоступен. Изменения не начаты.")
	}
	var targets []Target
	for _, adapter := range s.Adapters {
		t, e := adapter.Lookup(ctx, a.ID)
		if e != nil {
			return nil, fmt.Errorf("%s недоступен. Изменения не начаты.", adapter.Name)
		}
		if e = adapter.Check(ctx, name, t.ID); e != nil {
			if errors.Is(e, errConflict) {
				return nil, fmt.Errorf("%s: имя уже занято.", adapter.Name)
			}
			return nil, fmt.Errorf("%s недоступен. Изменения не начаты.", adapter.Name)
		}
		targets = append(targets, t)
	}
	return targets, nil
}

// Durable forward-recovery: never claim success while any participant is pending.
// A crash after Keycloak's response is reconciled by reading its immutable user ID.
func (s *Service) advance(ctx context.Context, j *Job) error {
	if terminal(j) {
		return nil
	}
	if len(j.Targets) != len(s.Adapters) {
		return errors.New("adapter set changed during operation")
	}
	for i, a := range s.Adapters {
		if j.Targets[i].Service != a.Name {
			return errors.New("adapter order changed during operation")
		}
	}
	if j.Stage == "preparing" {
		for i, a := range s.Adapters {
			if e := a.Reserve(ctx, j, j.Targets[i]); e != nil {
				j.Stage = "aborting"
				j.Message = a.Name + ": имя занято или профиль изменился. Повторите после завершения отмены."
				if e = s.save(ctx, j); e != nil {
					return e
				}
				break
			}
		}
		if j.Stage == "preparing" {
			j.Stage = "applying"
			if e := s.save(ctx, j); e != nil {
				return e
			}
		}
	}
	if j.Stage == "applying" {
		current, e := s.IDP.Get(ctx, j.Subject)
		if e != nil {
			return e
		}
		if current.Username == j.Before && current.Username != j.Username {
			e = s.IDP.Rename(ctx, j.Subject, j.Username)
			if errors.Is(e, errConflict) {
				j.Stage = "aborting"
				j.Message = "Mango ID: имя занято. Изменения отменены."
				if e = s.save(ctx, j); e != nil {
					return e
				}
				return s.advance(ctx, j)
			}
			if e != nil {
				return e
			} // Includes uncertain timeout: retain reservations and retry.
			current, e = s.IDP.Get(ctx, j.Subject)
			if e != nil {
				return e
			}
		}
		if current.Username != j.Username {
			return errors.New("identity username changed outside coordinator")
		}
		for i, a := range s.Adapters {
			if e := a.Apply(ctx, j, j.Targets[i]); e != nil {
				return e
			}
		}
		j.Stage = "finalizing"
		if e := s.save(ctx, j); e != nil {
			return e
		}
	}
	if j.Stage == "finalizing" || j.Stage == "aborting" {
		for _, a := range s.Adapters {
			if e := a.Release(ctx, j.ID); e != nil {
				return e
			}
		}
		if j.Stage == "finalizing" {
			j.Stage = "complete"
			j.Message = "Логин изменён в Mango ID и во всех связанных профилях."
		} else {
			j.Stage = "failed"
		}
		return s.save(ctx, j)
	}
	return nil
}
func (s *Service) recover(ctx context.Context) {
	unlock, e := s.lock(ctx)
	if e != nil {
		return
	}
	defer unlock()
	rows, e := s.DB.Query(ctx, `SELECT payload FROM username_jobs WHERE state NOT IN ('complete','failed') ORDER BY created_at LIMIT 20`)
	if e != nil {
		return
	}
	var jobs []*Job
	for rows.Next() {
		var raw []byte
		var j Job
		if rows.Scan(&raw) == nil && json.Unmarshal(raw, &j) == nil {
			jobs = append(jobs, &j)
		}
	}
	rows.Close()
	for _, j := range jobs {
		if e = s.advance(ctx, j); e != nil {
			log.Printf("username operation %s remains %s; retry scheduled", j.ID, j.Stage)
		}
	}
}
func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}
func failure(w http.ResponseWriter, code int, message string) {
	writeJSON(w, code, map[string]string{"error": message})
}
func publicJob(j *Job) any {
	if j == nil {
		return nil
	}
	return map[string]any{"id": j.ID, "username": j.Username, "stage": j.Stage, "message": j.Message, "pending": !terminal(j)}
}
func (s *Service) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/health" {
		if r.Method != "GET" {
			w.WriteHeader(405)
			return
		}
		ctx, c := context.WithTimeout(r.Context(), 2*time.Second)
		defer c()
		if s.DB.Ping(ctx) != nil {
			w.WriteHeader(503)
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	if r.URL.Path != "/api/identity/username" {
		http.NotFound(w, r)
		return
	}
	if r.Method != "GET" && r.Method != "POST" {
		w.Header().Set("Allow", "GET, POST")
		w.WriteHeader(405)
		return
	}
	if (r.Method == "POST" && r.Header.Get("Origin") != s.Origin) || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != s.Origin) {
		failure(w, 403, "Недопустимый источник запроса.")
		return
	}
	if r.Method == "POST" && !strings.HasPrefix(strings.ToLower(r.Header.Get("Content-Type")), "application/json") {
		failure(w, 415, "Ожидается JSON.")
		return
	}
	select {
	case s.Slots <- struct{}{}:
		defer func() { <-s.Slots }()
	default:
		failure(w, 503, "Сервис занят. Повторите позже.")
		return
	}
	token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if token == "" || len(token) > 16384 || token == r.Header.Get("Authorization") {
		failure(w, 401, "Войдите в Mango ID.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 25*time.Second)
	defer cancel()
	account, e := s.IDP.Authenticate(ctx, token)
	if e != nil {
		failure(w, 401, "Войдите в Mango ID снова.")
		return
	}
	if r.Method == "GET" {
		j, e := s.latest(ctx, account.ID)
		if e != nil {
			failure(w, 503, "Не удалось получить состояние синхронизации.")
			return
		}
		result := []map[string]any{}
		for _, a := range s.Adapters {
			t, e := a.Lookup(ctx, account.ID)
			result = append(result, map[string]any{"service": a.Name, "linked": t.Linked, "username": t.Username, "available": e == nil})
		}
		writeJSON(w, 200, map[string]any{"username": account.Username, "services": result, "operation": publicJob(j)})
		return
	}
	var input struct {
		Username string `json:"username"`
		Expected string `json:"expected"`
		ID       string `json:"request_id"`
		Check    bool   `json:"check_only"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048))
	dec.DisallowUnknownFields()
	if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF {
		failure(w, 400, "Некорректный запрос.")
		return
	}
	name, e := normalized(input.Username)
	if e != nil {
		failure(w, 400, e.Error())
		return
	}
	if !input.Check && !uuidRE.MatchString(input.ID) {
		failure(w, 400, "Некорректный идентификатор операции.")
		return
	}
	unlock, e := s.lock(ctx)
	if e != nil {
		failure(w, 503, "Сервис занят. Повторите позже.")
		return
	}
	defer unlock()
	last, e := s.latest(ctx, account.ID)
	if e != nil {
		failure(w, 503, "Синхронизация временно недоступна.")
		return
	}
	if !input.Check {
		var raw []byte
		err := s.DB.QueryRow(ctx, `SELECT payload FROM username_jobs WHERE id=$1::uuid AND subject=$2`, input.ID, account.ID).Scan(&raw)
		if err == nil {
			var prior Job
			if json.Unmarshal(raw, &prior) != nil {
				failure(w, 503, "Не удалось прочитать операцию.")
				return
			}
			if prior.Username != name {
				failure(w, 409, "Идентификатор уже использован для другого логина.")
				return
			}
			writeJSON(w, 200, map[string]any{"operation": publicJob(&prior)})
			return
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			failure(w, 503, "Синхронизация временно недоступна.")
			return
		}
	}
	if last != nil && (!terminal(last) || last.ID == input.ID) {
		if last.ID == input.ID && last.Username != name {
			failure(w, 409, "Идентификатор уже использован для другого логина.")
			return
		}
		writeJSON(w, 200, map[string]any{"operation": publicJob(last)})
		return
	}
	if account.Username != input.Expected {
		failure(w, 409, "Логин уже изменился. Обновите страницу.")
		return
	}
	var count int
	e = s.DB.QueryRow(ctx, `SELECT count(*) FROM username_jobs WHERE subject=$1 AND created_at>now()-interval '1 hour'`, account.ID).Scan(&count)
	if e != nil || count >= 5 {
		failure(w, 429, "Можно выполнить не более пяти смен логина в час.")
		return
	}
	targets, e := s.check(ctx, account, name)
	if e != nil {
		failure(w, 409, e.Error())
		return
	}
	if input.Check {
		writeJSON(w, 200, map[string]any{"available": true, "username": name})
		return
	}
	j := &Job{ID: input.ID, Subject: account.ID, Before: account.Username, Username: name, Stage: "preparing", Message: "Синхронизация логина. Данные аккаунтов сохраняются.", Targets: targets}
	raw, _ := json.Marshal(j)
	_, e = s.DB.Exec(ctx, `INSERT INTO username_jobs(id,subject,state,payload) VALUES($1::uuid,$2,$3,$4::jsonb)`, j.ID, j.Subject, j.Stage, raw)
	if e != nil {
		failure(w, 503, "Не удалось начать операцию. Обновите состояние перед повтором.")
		return
	}
	// From here a disconnect must not erase the accepted job. The worker resumes it.
	if e = s.advance(ctx, j); e != nil {
		log.Printf("username operation %s queued for retry", j.ID)
	}
	// Re-read durable state, not a possibly uncommitted in-memory transition.
	persisted, e := s.latest(ctx, account.ID)
	if e != nil {
		failure(w, 503, "Операция принята. Обновите состояние перед повтором.")
		return
	}
	code := 200
	if !terminal(persisted) {
		code = 202
	}
	writeJSON(w, code, map[string]any{"operation": publicJob(persisted)})
}
