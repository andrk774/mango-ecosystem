package main

import (
	"testing"
	"time"
)

func TestCommandReceipt(t *testing.T) {
	now := time.Unix(1800000000, 0)
	r := row{ID: "desk"}
	r.request("on", now)
	r.CommandID = "abcd"
	r.Expires = now.Unix() + 2
	for _, v := range []string{"on", "old on", "abcd off"} {
		r.answer("ack", v, now)
		if r.Confirmed || !r.Pending {
			t.Fatal(v)
		}
	}
	r.answer("state", "on", now)
	if r.Confirmed || !r.Pending {
		t.Fatal("state alone is not an ACK")
	}
	r.answer("ack", "abcd expired", now.Add(3*time.Second))
	if r.Confirmed || r.Pending || r.Missed != 1 || r.Result != "expired" {
		t.Fatal(r)
	}
	r.request("off", now)
	r.CommandID = "new"
	r.Expires = now.Unix() + 15
	r.answer("ack", "new off", now.Add(10*time.Second))
	if !r.Confirmed || r.DelayMS != 10000 || r.Pending {
		t.Fatal(r)
	}
}
