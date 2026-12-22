// Mango MQTT: a small local telemetry broker and operator panel.
package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"crypto/tls"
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
		return topic == root+"state" || topic == root+"telemetry"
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

type row struct {
	ID                                 string
	Online                             bool
	State, Telemetry, Received, Sample string
}
type dashboard struct {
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
	if parts[2] == "state" {
		r.State = data
	} else {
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
		for _, item := range d.rows {
			list = append(list, item)
		}
		d.Unlock()
		for i := range list {
			list[i].Online = d.online(list[i].ID)
		}
		slices.SortFunc(list, func(a, b row) int { return strings.Compare(a.ID, b.ID) })
		w.Header().Set("Content-Type", "application/json")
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
		if err := d.broker.Publish("mango/"+req.ID+"/command", []byte(req.Value), false, 0); err != nil {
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
	listener := listeners.Config{ID: "devices", Address: cfg.Address}
	if cfg.Key != "" {
		pair, e := tls.LoadX509KeyPair(cfg.Certificate, cfg.Key)
		if e != nil {
			return e
		}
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
	d := &dashboard{broker: s, cfg: cfg, rows: map[string]row{}}
	for id := range cfg.Devices {
		d.rows[id] = row{ID: id}
	}
	if err = s.Serve(); err != nil {
		return err
	}
	defer s.Close()
	for i, key := range []string{"state", "telemetry"} {
		if err = s.Subscribe("mango/+/"+key, i+1, d.receive); err != nil {
			return err
		}
	}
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
	flag.Parse()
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
