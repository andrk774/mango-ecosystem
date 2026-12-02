package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type Account struct {
	ID       string `json:"id"`
	Username string `json:"username"`
}
type IdentityProvider interface {
	Authenticate(context.Context, string) (Account, error)
	Get(context.Context, string) (Account, error)
	Available(context.Context, string, string) error
	Rename(context.Context, string, string) error
}
type Keycloak struct {
	Base, Realm, Client, Secret string
	HTTP                        *http.Client
}

var errConflict = errors.New("conflict")

func (k *Keycloak) request(ctx context.Context, method, path, token string, body []byte, out any) error {
	req, err := http.NewRequestWithContext(ctx, method, k.Base+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	r, err := k.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer r.Body.Close()
	if r.StatusCode == 409 {
		return errConflict
	}
	if r.StatusCode < 200 || r.StatusCode >= 300 {
		return fmt.Errorf("identity HTTP %d", r.StatusCode)
	}
	if out != nil {
		return json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(out)
	}
	return nil
}
func (k *Keycloak) Authenticate(ctx context.Context, token string) (a Account, err error) {
	// Keycloak validates the token AND manage-account permission. Never trust a
	// browser-supplied subject or a JWT decoded without this server verification.
	err = k.request(ctx, "GET", "/realms/"+k.Realm+"/account/", token, nil, &a)
	if err != nil {
		return
	}
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return Account{}, errors.New("invalid token")
	}
	raw, e := base64.RawURLEncoding.DecodeString(parts[1])
	if e != nil {
		return Account{}, e
	}
	var claims struct {
		Subject string `json:"sub"`
		Client  string `json:"azp"`
		Expires int64  `json:"exp"`
	}
	if json.Unmarshal(raw, &claims) != nil || claims.Subject != a.ID || claims.Client != "account-console" || claims.Expires <= time.Now().Unix() || a.ID == "" {
		return Account{}, errors.New("account token required")
	}
	return
}
func (k *Keycloak) admin(ctx context.Context) (string, error) {
	form := url.Values{"grant_type": {"client_credentials"}, "client_id": {k.Client}, "client_secret": {k.Secret}}
	req, e := http.NewRequestWithContext(ctx, "POST", k.Base+"/realms/"+k.Realm+"/protocol/openid-connect/token", strings.NewReader(form.Encode()))
	if e != nil {
		return "", e
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	r, e := k.HTTP.Do(req)
	if e != nil {
		return "", e
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return "", fmt.Errorf("service authentication HTTP %d", r.StatusCode)
	}
	var v struct {
		Token string `json:"access_token"`
	}
	e = json.NewDecoder(io.LimitReader(r.Body, 65536)).Decode(&v)
	if e == nil && v.Token == "" {
		e = errors.New("empty service token")
	}
	return v.Token, e
}
func (k *Keycloak) Get(ctx context.Context, id string) (a Account, err error) {
	t, e := k.admin(ctx)
	if e != nil {
		return a, e
	}
	err = k.request(ctx, "GET", "/admin/realms/"+k.Realm+"/users/"+url.PathEscape(id), t, nil, &a)
	return
}
func (k *Keycloak) Available(ctx context.Context, name, id string) error {
	t, e := k.admin(ctx)
	if e != nil {
		return e
	}
	var accounts []Account
	e = k.request(ctx, "GET", "/admin/realms/"+k.Realm+"/users?exact=true&username="+url.QueryEscape(name), t, nil, &accounts)
	if e != nil {
		return e
	}
	for _, a := range accounts {
		if a.ID != id {
			return errConflict
		}
	}
	return nil
}
func (k *Keycloak) Rename(ctx context.Context, id, name string) error {
	t, e := k.admin(ctx)
	if e != nil {
		return e
	}
	body, _ := json.Marshal(map[string]string{"username": name})
	return k.request(ctx, "PUT", "/admin/realms/"+k.Realm+"/users/"+url.PathEscape(id), t, body, nil)
}
