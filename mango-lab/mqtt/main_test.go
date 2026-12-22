package main

import (
	mqtt "github.com/mochi-mqtt/server/v2"
	"github.com/mochi-mqtt/server/v2/packets"
	"testing"
)

func TestConfig(t *testing.T) {
	cfg := Config{Address: "127.0.0.1:1883", Panel: "127.0.0.1:8787", AdminPassword: secret(), Devices: map[string]string{"desk": secret()}}
	if cfg.validate() != nil {
		t.Fatal("local config")
	}
	cfg.Address = ":1883"
	if cfg.validate() == nil {
		t.Fatal("plaintext remote")
	}
	cfg.Address = "0.0.0.0:8883"
	cfg.Certificate = "pub"
	cfg.Key = "key"
	if cfg.validate() != nil {
		t.Fatal("TLS config")
	}
	cfg.Panel = "0.0.0.0:8787"
	if cfg.validate() == nil {
		t.Fatal("public panel")
	}
	cfg.Panel = "127.0.0.1:8787"
	cfg.Devices["desk"] = cfg.AdminPassword
	if cfg.validate() == nil {
		t.Fatal("password reuse")
	}
}
func TestTopics(t *testing.T) {
	a := &access{devices: map[string]string{"desk": secret()}}
	c := &mqtt.Client{ID: "desk"}
	for _, topic := range []string{"mango/+/state", "mango/#", "mango/other/command", "$SYS/broker", "mango/desk/command/extra"} {
		if a.OnACLCheck(c, topic, true) || a.OnACLCheck(c, topic, false) {
			t.Fatal(topic)
		}
	}
	if !a.OnACLCheck(c, "mango/desk/command", false) || a.OnACLCheck(c, "mango/desk/command", true) {
		t.Fatal("direction")
	}
	if a.OnACLCheck(c, "mango/desk/telemetry", false) || !a.OnACLCheck(c, "mango/desk/telemetry", true) {
		t.Fatal("telemetry")
	}
	p := packets.Packet{}
	p.Connect.Username = []byte("desk")
	p.Connect.Password = []byte(a.devices["desk"])
	if !a.OnConnectAuthenticate(c, p) {
		t.Fatal("login")
	}
	p.Connect.WillFlag = true
	p.Connect.WillTopic = "mango/other/state"
	if a.OnConnectAuthenticate(c, p) {
		t.Fatal("foreign last will")
	}
}
