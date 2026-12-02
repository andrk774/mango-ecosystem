package mangodocs

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"
)

func holdExternalDocumentLock(t *testing.T, db *sql.DB, fileID string) func() {
	t.Helper()
	conn, err := db.Conn(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = conn.ExecContext(context.Background(), `SELECT pg_advisory_lock(hashtextextended($1,19841))`, fileID); err != nil {
		conn.Close()
		t.Fatal(err)
	}
	return func() {
		if _, err := conn.ExecContext(context.Background(), `SELECT pg_advisory_unlock(hashtextextended($1,19841))`, fileID); err != nil {
			t.Error(err)
		}
		conn.Close()
	}
}

func editorOpenWithContext(f *docsSecurityFixture, ctx context.Context, userID int64, fileID string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/api/docs/editor/"+fileID, nil).WithContext(ctx)
	r.Header.Set("X-Test-User", strconv.FormatInt(userID, 10))
	w := httptest.NewRecorder()
	f.mux.ServeHTTP(w, r)
	return w
}

func TestConcurrentEditorOpenWaitsForShortDocumentLock(t *testing.T) {
	f := newDocsSecurityFixture(t)
	n := f.create()
	var fifth int64
	if err := f.db.QueryRow(`INSERT INTO users(username,password_hash) VALUES('fifth-editor','disabled-test-only') RETURNING id`).Scan(&fifth); err != nil {
		t.Fatal(err)
	}
	users := []int64{f.owner, f.editor, f.viewer, f.stranger, fifth}
	for _, userID := range users[1:] {
		f.grant(n.ID, userID, true)
	}
	unlock := holdExternalDocumentLock(t, f.db, n.ID)
	start := make(chan struct{})
	responses := make(chan *httptest.ResponseRecorder, len(users))
	for _, userID := range users {
		go func(id int64) { <-start; responses <- editorOpenWithContext(f, context.Background(), id, n.ID) }(userID)
	}
	close(start)
	time.Sleep(200 * time.Millisecond)
	unlock()
	keys, sessions := map[string]bool{}, map[string]bool{}
	for range users {
		select {
		case w := <-responses:
			if w.Code != http.StatusOK {
				t.Errorf("concurrent editor open: HTTP %d %s", w.Code, w.Body)
				continue
			}
			var session docsSecuritySession
			if err := json.Unmarshal(w.Body.Bytes(), &session); err != nil {
				t.Fatal(err)
			}
			if session.Session == "" || session.Config.Document.Key == "" || !session.Config.Document.Permissions.Edit {
				t.Fatalf("invalid writable session: %+v", session)
			}
			keys[session.Config.Document.Key] = true
			sessions[session.Session] = true
		case <-time.After(4 * time.Second):
			t.Fatal("concurrent opens exceeded bounded wait")
		}
	}
	if len(keys) != 1 || len(sessions) != 5 {
		t.Fatalf("want one generation/five unique sessions; got %d/%d", len(keys), len(sessions))
	}
	var generations, sessionCount int
	if err := f.db.QueryRow(`SELECT count(*) FROM docs_generations WHERE file_id=$1`, n.ID).Scan(&generations); err != nil {
		t.Fatal(err)
	}
	if err := f.db.QueryRow(`SELECT count(*) FROM docs_sessions s JOIN docs_generations g ON g.key=s.generation WHERE g.file_id=$1`, n.ID).Scan(&sessionCount); err != nil {
		t.Fatal(err)
	}
	if generations != 1 || sessionCount != 5 {
		t.Fatalf("duplicate/missing stored sessions: generations=%d sessions=%d", generations, sessionCount)
	}
	if version, count := f.current(n.ID); version != *n.VersionID || count != 1 {
		t.Fatal("opening editors modified file content")
	}
}

func TestEditorOpenDocumentLockWaitBounds(t *testing.T) {
	for _, mode := range []string{"cancelled", "server-deadline"} {
		t.Run(mode, func(t *testing.T) {
			f := newDocsSecurityFixture(t)
			n := f.create()
			unlock := holdExternalDocumentLock(t, f.db, n.ID)
			ctx := context.Background()
			cancel := func() {}
			if mode == "cancelled" {
				ctx, cancel = context.WithTimeout(ctx, 80*time.Millisecond)
			}
			started := time.Now()
			w := editorOpenWithContext(f, ctx, f.owner, n.ID)
			elapsed := time.Since(started)
			contextExpired := ctx.Err() != nil
			cancel()
			unlock()
			if w.Code != http.StatusServiceUnavailable {
				t.Fatalf("held lock: HTTP %d %s", w.Code, w.Body)
			}
			if mode == "cancelled" && (!contextExpired || elapsed > 700*time.Millisecond) {
				t.Fatalf("cancellation ignored for %s", elapsed)
			}
			if mode == "server-deadline" && (elapsed < 1500*time.Millisecond || elapsed > 3500*time.Millisecond) {
				t.Fatalf("server bounded wait took %s", elapsed)
			}
			// A timed-out or cancelled waiter must release its worker/connection.
			if retry := editorOpenWithContext(f, context.Background(), f.owner, n.ID); retry.Code != http.StatusOK {
				t.Fatalf("retry after unlock: HTTP %d %s", retry.Code, retry.Body)
			}
		})
	}
}
