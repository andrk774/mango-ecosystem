package main

import (
	mqtt "github.com/mochi-mqtt/server/v2"
	"github.com/mochi-mqtt/server/v2/packets"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestStats(t *testing.T) {
	start := time.Now()
	r := row{ID: "lamp"}
	r.request("ping", start)
	r.answer("telemetry", `{"reply":"bad"}`, start)
	if !r.Pending {
		t.Fatal("bad pong accepted")
	}
	r.answer("telemetry", `{"reply":"pong"}`, start.Add(7*time.Millisecond))
	if r.Pending || r.DelayMS != 7 || !r.Confirmed {
		t.Fatal("missing response")
	}
	r.request("off", start)
	r.answer("state", "on", start)
	r.expire(start.Add(6 * time.Second))
	if r.Pending || r.Missed != 1 || r.Confirmed {
		t.Fatal("expired command")
	}
	r.request("on", time.Now())
	d := dashboard{loading: true, rows: map[string]row{"lamp": r}}
	packet := packets.Packet{TopicName: "mango/lamp/state", Payload: []byte("on")}
	packet.FixedHeader.Retain = true
	d.receive(nil, packets.Subscription{}, packet)
	if !d.rows["lamp"].Pending || !d.rows["lamp"].StateUsage.Cached {
		t.Fatal("restored state confirmed a command")
	}
	d.loading = false
	d.receive(nil, packets.Subscription{}, packet)
	if !d.rows["lamp"].Confirmed || d.rows["lamp"].StateUsage.Cached || d.rows["lamp"].StateUsage.Bytes != 2 {
		t.Fatal("live retained publish misclassified")
	}
}
func TestReplay(t *testing.T) {
	path := t.TempDir() + "/samples.json"
	var output strings.Builder
	if e := os.WriteFile(path, []byte(`[{"ms":5,"sensor":2,"values":[36.4]}]`), 0600); e != nil {
		t.Fatal(e)
	}
	if e := replay(path, &output); e != nil || !strings.Contains(output.String(), "replay/2/telemetry") || !strings.Contains(output.String(), "36.4") {
		t.Fatal(e, output.String())
	}
}

func TestHealthAndExactTopics(t *testing.T) {
	const panel = "127.0.0.1:8787"
	const studio = "http://127.0.0.1:8790"
	const opaque = "generated-for-test"
	d := dashboard{cfg: Config{Panel: panel, AdminPassword: opaque}, broker: mqtt.New(nil), expiry: time.Now().Add(time.Hour), rows: map[string]row{
		"lamp": {ID: "lamp", State: "on", Telemetry: "secret telemetry"},
		"desk": {ID: "desk", State: "off"},
	}}
	get := func(path, origin string, auth bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "http://"+panel+path, nil)
		req.Header.Set("Origin", origin)
		if auth {
			req.SetBasicAuth("admin", opaque)
		}
		rec := httptest.NewRecorder()
		d.ServeHTTP(rec, req)
		return rec
	}
	health := get("/health", studio, false)
	if health.Code != 204 || health.Header().Get("Access-Control-Allow-Origin") != studio || health.Body.Len() != 0 {
		t.Fatal("unexpected health response")
	}
	if get("/health", "null", false).Code != 401 || get("/api", studio, false).Code != 401 {
		t.Fatal("admin required")
	}
	r := get("/api?topic=mango/lamp/state", "", true)
	if r.Code != 200 || strings.Contains(r.Body.String(), "desk") || strings.Contains(r.Body.String(), "secret telemetry") || !strings.Contains(r.Body.String(), `"State":"on"`) || r.Header().Get("X-Cert-Expires") == "" {
		t.Fatal(r.Body.String())
	}
}
