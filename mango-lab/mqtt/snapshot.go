package main

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	db "go.etcd.io/bbolt"
	"io"
	"os"
	"path/filepath"
	"time"
)

// Copies are taken after clean stop or with the service offline. TLS keys stay outside.
func digest(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err = io.Copy(h, f); err != nil {
		return "", err
	}
	return fmt.Sprintf("%x", h.Sum(nil)), nil
}
func snapshot(config, dest string, restoring bool) error {
	base := filepath.Dir(config)
	data, err := os.ReadFile(config)
	if err != nil {
		return err
	}
	var cfg Config
	if json.Unmarshal(data, &cfg) != nil || cfg.validate() != nil {
		return errors.New("invalid backup config")
	}
	expected := map[string]string{}
	if restoring {
		raw, err := os.ReadFile(filepath.Join(base, "checks.json"))
		if err != nil || json.Unmarshal(raw, &expected) != nil {
			return errors.New("backup manifest unavailable")
		}
		for _, file := range []string{"mango.json", "mango.db"} {
			actual, err := digest(filepath.Join(base, file))
			if err != nil || expected[file] != actual {
				return errors.New("backup checksum mismatch")
			}
		}
	}
	store, err := db.Open(filepath.Join(base, "mango.db"), 0600, &db.Options{Timeout: time.Second, ReadOnly: true})
	if err != nil {
		return err
	}
	defer store.Close()
	if err = os.Mkdir(dest, 0700); err != nil {
		return err
	}
	if err = os.WriteFile(filepath.Join(dest, "mango.json"), data, 0600); err != nil {
		return err
	}
	if err = store.View(func(tx *db.Tx) error {
		var fail error
		for e := range tx.Check() {
			fail = e
		}
		if fail != nil {
			return fail
		}
		return tx.CopyFile(filepath.Join(dest, "mango.db"), 0600)
	}); err != nil {
		return err
	}
	checks := map[string]string{}
	for _, name := range []string{"mango.json", "mango.db"} {
		h, err := digest(filepath.Join(dest, name))
		if err != nil {
			return err
		}
		checks[name] = h
	}
	manifest, err := json.Marshal(checks)
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dest, "checks.json"), manifest, 0600)
}
func automatic(path, dir string) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	return snapshot(path, filepath.Join(dir, time.Now().UTC().Format("20060102T150405.000000000Z")), false)
}
