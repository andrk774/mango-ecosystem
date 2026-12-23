// Mango MQTT: a small local telemetry broker and operator panel.
package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"

	mqtt "github.com/mochi-mqtt/server/v2"
	"github.com/mochi-mqtt/server/v2/hooks/storage/bolt"
	"github.com/mochi-mqtt/server/v2/listeners"
	"github.com/mochi-mqtt/server/v2/packets"
)

//go:embed panel.html
var panel []byte

type Config struct {
	Address       string
	Panel         string
	Certificate   string
	Key           string
	AdminPassword string
	Devices       map[string]string
}
type access struct {
	mqtt.HookBase
	devices map[string]string
}

func (h *access) ID() string { return "mango-device-acl" }
func (h *access) Provides(b byte) bool {
	return b == mqtt.OnConnectAuthenticate || b == mqtt.OnACLCheck
}
func equal(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }
func (h *access) OnConnectAuthenticate(c *mqtt.Client, p packets.Packet) bool {
	pw, ok := h.devices[c.ID]
	return ok && string(p.Connect.Username) == c.ID && equal(pw, string(p.Connect.Password)) &&
		(!p.Connect.WillFlag || p.Connect.WillTopic == "mango/"+c.ID+"/state")
}
func (h *access) OnACLCheck(c *mqtt.Client, topic string, write bool) bool {
	if _, ok := h.devices[c.ID]; !ok {
		return false
	}
	root := "mango/" + c.ID + "/"
	if write {
		return topic == root+"state" || topic == root+"telemetry" || topic == root+"ack"
	}
	return topic == root+"command"
}
func secret() string {
	b := make([]byte, 20)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}
func initFile(path string) error {
	cfg := Config{"127.0.0.1:1883", "127.0.0.1:8787", "", "", secret(), map[string]string{"desk": secret(), "lamp": secret()}}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	enc := json.NewEncoder(f)
	enc.SetIndent("", "  ")
	if err := enc.Encode(cfg); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}

var idPattern = regexp.MustCompile("^[a-z][a-z0-9_-]{0,30}$")

func loopback(addr string) bool {
	host, _, err := net.SplitHostPort(addr)
	return err == nil && net.ParseIP(host).IsLoopback()
}
func (cfg Config) validate() error {
	if !loopback(cfg.Panel) {
		return errors.New("panel must use a loopback IP")
	}
	if (cfg.Certificate == "") != (cfg.Key == "") || (!loopback(cfg.Address) && cfg.Key == "") {
		return errors.New("external MQTT requires both TLS Certificate and Key")
	}
	if len(cfg.AdminPassword) < 16 || len(cfg.Devices) == 0 {
		return errors.New("configure admin and devices")
	}
	seen := map[string]bool{cfg.AdminPassword: true}
	for id, pw := range cfg.Devices {
		if !idPattern.MatchString(id) || len(pw) < 16 || seen[pw] {
			return errors.New("invalid device ID, short or repeated password")
		}
		seen[pw] = true
	}
	return nil
}

type usage struct {
	Bytes, Count uint64
	Hz           float64
	Cached       bool
	first        time.Time
}

func (u *usage) record(now time.Time, size int, cached bool) {
	u.Cached = cached
	if cached {
		return
	}
	if u.Count == 0 {
		u.first = now
	}
	u.Bytes += uint64(size)
	u.Count++
}
func (u *usage) report(now time.Time) {
	if u.Count > 1 {
		u.Hz = float64(u.Count-1) / max(now.Sub(u.first).Seconds(), 0.001)
	}
}

type row struct {
	StateUsage, TelemetryUsage, CommandUsage usage
	Requested                                string
	CommandID, Result                        string
	Expires                                  int64
	Pending, Confirmed                       bool
	Missed, Inflight                         int
	DelayMS                                  int64
	sent                                     time.Time
	ID                                       string
	Online                                   bool
	State, Telemetry, Received, Sample       string
}

func (r *row) expire(now time.Time) {
	if r.Pending && ((r.Expires > 0 && now.Unix() >= r.Expires) || (r.Expires == 0 && now.Sub(r.sent) >= 5*time.Second)) {
		r.Result = "timeout"
		r.Pending = false
		r.Missed++
	}
}
func (r *row) request(v string, now time.Time) {
	if r.Pending {
		r.Missed++
	}
	r.CommandID, r.Result, r.Expires = "", "", 0
	r.Requested = v
	r.Pending = true
	r.Confirmed = false
	r.sent = now
	r.CommandUsage.record(now, len(v), false)
}
func (r *row) answer(topic, data string, now time.Time) {
	r.expire(now)
	if r.CommandID != "" {
		if topic != "ack" || !strings.HasPrefix(data, r.CommandID+" ") {
			return
		}
		result := strings.TrimPrefix(data, r.CommandID+" ")
		if result != r.Requested {
			if !slices.Contains([]string{"expired", "clock", "busy", "conflict"}, result) {
				return
			}
			if r.Pending {
				r.Missed++
			}
			if !r.Confirmed {
				r.Pending = false
				r.Result = result
			}
			log.Printf("device %s rejected command %s: %s", r.ID, r.CommandID, result)
			return
		}
		if !r.Pending {
			return
		}
		r.Result = result
	} else if !r.Pending {
		return
	} else if r.Requested == "ping" {
		var o struct{ Reply, Example string }
		if topic != "telemetry" || json.Unmarshal([]byte(data), &o) != nil || (o.Reply != "pong" && o.Example != "pong") {
			return
		}
	} else if topic != "state" || data != r.Requested {
		return
	}
	r.DelayMS = now.Sub(r.sent).Milliseconds()
	r.Pending = false
	r.Confirmed = true
}

type dashboard struct {
	loading bool
	expiry  time.Time
	sync.Mutex
	rows   map[string]row
	broker *mqtt.Server
	cfg    Config
}

func (d *dashboard) receive(c *mqtt.Client, sub packets.Subscription, p packets.Packet) {
	parts := strings.Split(p.TopicName, "/")
	if len(parts) != 3 {
		return
	}
	d.Lock()
	defer d.Unlock()
	r, exists := d.rows[parts[1]]
	if !exists {
		return
	}
	data := string(p.Payload)
	if len(data) > 512 {
		data = data[:512] + "…"
	}
	now := time.Now().UTC()
	// Inline subscriptions deliver retained values synchronously during Subscribe.
	// Fresh publishes may themselves have RETAIN set.
	cached := d.loading && p.FixedHeader.Retain
	if !cached {
		r.answer(parts[2], data, now)
	}
	if parts[2] == "ack" {
		d.rows[r.ID] = r
		return
	}
	if parts[2] == "state" {
		r.StateUsage.record(now, len(p.Payload), cached)
		r.State = data
	} else {
		r.TelemetryUsage.record(now, len(p.Payload), cached)
		r.Telemetry = data
		r.Sample = time.Now().UTC().Format(time.RFC3339Nano)
	}
	r.Received = time.Now().UTC().Format(time.RFC3339)
	d.rows[r.ID] = r
}
func (d *dashboard) online(id string) bool {
	c, ok := d.broker.Clients.Get(id)
	return ok && !c.Closed()
}
func (d *dashboard) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if r.Host != d.cfg.Panel {
		http.Error(w, "local only", 403)
		return
	}
	const studio = "http://127.0.0.1:8790"
	if r.Method == "GET" && r.URL.Path == "/health" && r.Header.Get("Origin") == studio {
		// Only publish liveness to the local Studio. No credentials or device data.
		w.Header().Set("Access-Control-Allow-Origin", studio)
		w.WriteHeader(http.StatusNoContent)
		return
	}
	u, p, ok := r.BasicAuth()
	if !ok || u != "admin" || !equal(p, d.cfg.AdminPassword) {
		w.Header().Set("WWW-Authenticate", "Basic realm=\"Mango MQTT\"")
		http.Error(w, "auth required", 401)
		return
	}
	switch {
	case r.Method == "GET" && r.URL.Path == "/":
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write(panel)
	case r.Method == "GET" && r.URL.Path == "/api":
		d.Lock()
		list := make([]row, 0, len(d.rows))
		now := time.Now()
		topics := r.URL.Query()["topic"]
		for id, item := range d.rows {
			item.expire(now)
			d.rows[id] = item
			item.TelemetryUsage.report(now)
			item.StateUsage.report(now)
			item.CommandUsage.report(now)
			if len(topics) > 0 {
				base := "mango/" + id + "/"
				state, telemetry := slices.Contains(topics, base+"state"), slices.Contains(topics, base+"telemetry")
				if !state && !telemetry {
					continue
				}
				selected := row{ID: id}
				if state {
					selected.State = item.State
					selected.StateUsage = item.StateUsage
				}
				if telemetry {
					selected.Telemetry = item.Telemetry
					selected.TelemetryUsage = item.TelemetryUsage
					selected.Sample = item.Sample
				}
				item = selected
			}
			list = append(list, item)
		}
		d.Unlock()
		for i := range list {
			if c, ok := d.broker.Clients.Get(list[i].ID); ok {
				list[i].Online = !c.Closed()
				list[i].Inflight = c.State.Inflight.Len()
			}
		}
		slices.SortFunc(list, func(a, b row) int { return strings.Compare(a.ID, b.ID) })
		w.Header().Set("Content-Type", "application/json")
		if !d.expiry.IsZero() {
			w.Header().Set("X-Cert-Expires", d.expiry.UTC().Format(time.RFC3339))
		}
		json.NewEncoder(w).Encode(list)
	case r.Method == "POST" && r.URL.Path == "/command":
		if r.Header.Get("X-Mango") != "panel" || r.Header.Get("Origin") != "http://"+d.cfg.Panel {
			http.Error(w, "origin", 403)
			return
		}
		var req struct{ ID, Value string }
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 512))
		if err != nil || json.Unmarshal(data, &req) != nil || d.cfg.Devices[req.ID] == "" || !slices.Contains([]string{"on", "off", "ping"}, req.Value) {
			http.Error(w, "invalid command", 400)
			return
		}
		if !d.online(req.ID) {
			http.Error(w, "offline", 409)
			return
		}
		ttl := r.Header.Get("X-Mango-TTL")
		if ttl == "" && req.Value != "ping" {
			ttl = "5"
		}
		if !slices.Contains([]string{"", "2", "5", "15", "30"}, ttl) {
			http.Error(w, "invalid lifetime", 400)
			return
		}
		d.Lock()
		state := d.rows[req.ID]
		now := time.Now()
		state.request(req.Value, now)
		payload := req.Value
		if ttl != "" {
			lifetime, _ := time.ParseDuration(ttl + "s")
			state.CommandID = secret()[:24]
			state.Expires = now.Add(lifetime).Unix()
			payload = fmt.Sprintf("v1 %s %d %s", state.CommandID, state.Expires, req.Value)
			state.CommandUsage.Bytes += uint64(len(payload) - len(req.Value))
			w.Header().Set("X-Mango-Command", state.CommandID)
		}
		d.rows[req.ID] = state
		d.Unlock()
		if err := d.broker.Publish("mango/"+req.ID+"/command", []byte(payload), false, 0); err != nil {
			http.Error(w, "broker", 503)
			return
		}
		w.WriteHeader(202)
	default:
		http.NotFound(w, r)
	}
}
func run(path string) error {
	var cfg Config
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	if err = json.Unmarshal(b, &cfg); err != nil {
		return errors.New("invalid config JSON")
	}
	if err = cfg.validate(); err != nil {
		return err
	}
	var expiry time.Time
	listener := listeners.Config{ID: "devices", Address: cfg.Address}
	if cfg.Key != "" {
		pair, e := tls.LoadX509KeyPair(cfg.Certificate, cfg.Key)
		if e != nil {
			return e
		}
		cert, e := x509.ParseCertificate(pair.Certificate[0])
		if e != nil {
			return e
		}
		expiry = cert.NotAfter
		listener.TLSConfig = &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{pair}}
	}
	cap := mqtt.NewDefaultServerCapabilities()
	cap.MaximumClients = 128
	cap.MaximumPacketSize = 8192
	cap.MaximumSessionExpiryInterval = 86400
	cap.TopicAliasMaximum = 0
	cap.MaximumInflight = 64
	cap.SharedSubAvailable = 0
	s := mqtt.New(&mqtt.Options{InlineClient: true, Capabilities: cap})
	if err = s.AddHook(&access{devices: cfg.Devices}, nil); err != nil {
		return err
	}
	if err = s.AddHook(new(bolt.Hook), &bolt.Options{Path: filepath.Join(filepath.Dir(path), "mango.db")}); err != nil {
		return err
	}
	if err = s.AddListener(listeners.NewTCP(listener)); err != nil {
		return err
	}
	d := &dashboard{loading: true, expiry: expiry, broker: s, cfg: cfg, rows: map[string]row{}}
	for id := range cfg.Devices {
		d.rows[id] = row{ID: id}
	}
	if err = s.Serve(); err != nil {
		return err
	}
	defer s.Close()
	for i, key := range []string{"state", "telemetry", "ack"} {
		if err = s.Subscribe("mango/+/"+key, i+1, d.receive); err != nil {
			return err
		}
	}
	d.Lock()
	d.loading = false
	d.Unlock()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	srv := &http.Server{Addr: cfg.Panel, Handler: d, ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second}
	fmt.Println("Mango MQTT → http://" + cfg.Panel)
	go func() { <-ctx.Done(); srv.Close() }()
	err = srv.ListenAndServe()
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}
func main() {
	path := flag.String("config", "mango.json", "local JSON configuration")
	initConfig := flag.Bool("init", false, "create a new private configuration and exit")
	backup := flag.String("backup", "", "save offline snapshot to a new directory")
	restore := flag.String("restore", "", "restore offline snapshot to a new directory, use -config for source")
	auto := flag.String("snapshots", "", "snapshot directory on clean shutdown")
	recording := flag.String("replay", "", "replay numeric samples in an isolated broker")
	flag.Parse()
	if *recording != "" {
		if *initConfig || *backup != "" || *restore != "" || *auto != "" {
			log.Fatal("select one mode")
		}
		if err := replay(*recording, os.Stdout); err != nil {
			log.Fatal(err)
		}
		return
	}
	if *backup != "" || *restore != "" {
		if *initConfig || *auto != "" || (*backup != "" && *restore != "") {
			log.Fatal("select one snapshot mode")
		}
		dest := *backup
		if *restore != "" {
			dest = *restore
		}
		if err := snapshot(*path, dest, *restore != ""); err != nil {
			log.Fatal(err)
		}
		return
	}
	if *initConfig {
		if err := initFile(*path); err != nil {
			log.Fatal(err)
		}
		fmt.Println("Created", *path)
		return
	}
	if err := run(*path); err != nil {
		log.Fatal(err)
	}
	if *auto != "" {
		if err := automatic(*path, *auto); err != nil {
			log.Fatal(err)
		}
	}
}
