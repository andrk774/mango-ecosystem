package main

import (
	"encoding/json"
	"errors"
	"fmt"
	mqtt "github.com/mochi-mqtt/server/v2"
	"github.com/mochi-mqtt/server/v2/packets"
	"io"
	"os"
)

// An isolated inline broker with no listeners, on-disk state or command topics.
// The replay clock is virtual. The dashboard exports numeric samples only.
func replay(path string, out io.Writer) error {
	f, e := os.Open(path)
	if e != nil {
		return e
	}
	defer f.Close()
	b, e := io.ReadAll(io.LimitReader(f, 1024*1024+1))
	if e != nil || len(b) > 1024*1024 {
		return errors.New("samples exceed 1 MiB")
	}
	var data []struct {
		MS     int64
		Sensor int
		Values []float64
	}
	if json.Unmarshal(b, &data) != nil || len(data) > 1000 || len(data) == 0 {
		return errors.New("invalid sample recording")
	}
	for i, r := range data {
		if r.Sensor < 0 || r.Sensor > 9999 || r.MS < 0 || (i > 0 && data[i-1].MS > r.MS) || len(r.Values) == 0 || len(r.Values) > 128 {
			return errors.New("invalid sample")
		}
	}
	broker := mqtt.New(&mqtt.Options{InlineClient: true})
	if e = broker.Serve(); e != nil {
		return e
	}
	defer broker.Close()
	total := 0
	e = broker.Subscribe("replay/+/telemetry", 1, func(_ *mqtt.Client, _ packets.Subscription, p packets.Packet) {
		fmt.Fprintf(out, "%s %s\n", p.TopicName, p.Payload)
		total++
	})
	if e != nil {
		return e
	}
	for _, r := range data {
		payload, err := json.Marshal(r)
		if err != nil {
			return err
		}
		if err = broker.Publish(fmt.Sprintf("replay/%d/telemetry", r.Sensor), payload, false, 0); err != nil {
			return err
		}
	}
	if total != len(data) {
		return errors.New("missing samples")
	}
	return nil
}
