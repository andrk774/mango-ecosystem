package main

import (
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5/pgxpool"
	"log"
	"net/http"
	"os"
	"time"
)

type Config struct {
	Listen, Origin, Issuer, KeycloakBase, Realm, Client, ClientSecret, JournalDSN string
	Services                                                                      []struct{ Name, DSN string }
}

func main() {
	path := os.Getenv("MANGO_IDENTITY_CONFIG")
	if path == "" {
		path = "/run/secrets/identity.json"
	}
	raw, e := os.ReadFile(path)
	if e != nil {
		log.Fatal("configuration unavailable")
	}
	var cfg Config
	if json.Unmarshal(raw, &cfg) != nil {
		log.Fatal("invalid configuration")
	}
	if cfg.Origin == "" || cfg.Issuer == "" || cfg.ClientSecret == "" || len(cfg.Services) == 0 {
		log.Fatal("incomplete configuration")
	}
	db, e := pgxpool.New(context.Background(), cfg.JournalDSN)
	if e != nil {
		log.Fatal("journal configuration invalid")
	}
	defer db.Close()
	idp := &Keycloak{Base: cfg.KeycloakBase, Realm: cfg.Realm, Client: cfg.Client, Secret: cfg.ClientSecret, HTTP: &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	svc := &Service{DB: db, IDP: idp, Origin: cfg.Origin, Slots: make(chan struct{}, 8)}
	seen := map[string]bool{}
	for _, c := range cfg.Services {
		table, col, e := adapterSpec(c.Name)
		if e != nil || seen[c.Name] {
			log.Fatal("invalid adapter")
		}
		seen[c.Name] = true
		p, e := pgxpool.New(context.Background(), c.DSN)
		if e != nil {
			log.Fatal("invalid adapter configuration")
		}
		defer p.Close()
		svc.Adapters = append(svc.Adapters, &Adapter{Name: c.Name, Issuer: cfg.Issuer, Table: table, Column: col, DB: p})
	}
	go func() {
		for {
			ctx, c := context.WithTimeout(context.Background(), 50*time.Second)
			svc.recover(ctx)
			c()
			time.Sleep(10 * time.Second)
		}
	}()
	if cfg.Listen == "" {
		cfg.Listen = ":8093"
	}
	server := &http.Server{Addr: cfg.Listen, Handler: svc, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 35 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32768}
	log.Print("Mango identity username coordinator ready")
	log.Fatal(server.ListenAndServe())
}
