package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func exampleRoom() directoryRequest {
	return directoryRequest{
		Action:      "create",
		listing:     listing{Name: "  金陵 · 四方阵  ", Version: "907-duel-10", Seconds: 120},
		credentials: credentials{ToxID: strings.Repeat("ab", 38), Ticket: strings.Repeat("ef", 12)},
	}
}
func TestDirectory(t *testing.T) {
	d := newDirectory(2)
	req := exampleRoom()
	if splitInvite(req.invite()) != req.credentials {
		t.Fatal("lost address or ticket")
	}
	for _, bad := range []string{"", "   ", "\u200b", "x\n123", "x\u202eabc", strings.Repeat("侠", 25)} {
		r := req
		r.Name = bad
		if _, _, err := d.apply(r); err == nil {
			t.Fatal("admitted invalid room name", bad)
		}
	}
	for _, test := range []func(*directoryRequest){
		func(r *directoryRequest) { r.Seconds = 999 },
		func(r *directoryRequest) { r.Player = strings.Repeat("游", 17) },
		func(r *directoryRequest) { r.Player = "影\u202e子" },
		func(r *directoryRequest) { r.Version = "" },
		func(r *directoryRequest) { r.ToxID = "invalid" },
		func(r *directoryRequest) { r.Ticket = "" },
	} {
		r := req
		test(&r)
		if _, _, err := d.apply(r); err == nil {
			t.Fatal("admitted bad registration")
		}
	}
	_, host, err := d.apply(req)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err = d.apply(req); err == nil {
		t.Fatal("duplicate name admitted")
	}
	get := func() []listing { r, _, _ := d.apply(directoryRequest{Action: "list"}); return r.Rooms }
	rooms := get()
	if len(rooms) != 1 || rooms[0].Name != "金陵 · 四方阵" || rooms[0].Version != req.Version || rooms[0].Seconds != 120 {
		t.Fatal(rooms)
	}
	raw, _ := json.Marshal(rooms)
	for _, secret := range []string{"toxId", "ticket", req.ToxID, req.Ticket, "MJ1-"} {
		if strings.Contains(string(raw), secret) {
			t.Fatal("credentials exposed")
		}
	}
	join := directoryRequest{Action: "join", listing: listing{ID: rooms[0].ID, Version: "907-duel-8"}}
	if _, _, err = d.apply(join); err == nil {
		t.Fatal("accepted incompatible client")
	}
	join.Version = req.Version
	guests := make(chan lease, 12)
	var g sync.WaitGroup
	for i := 0; i < 12; i++ {
		g.Add(1)
		go func() {
			defer g.Done()
			r, l, err := d.apply(join)
			if err == nil {
				if r.credentials != req.credentials {
					t.Error("wrong invitation")
				}
				guests <- l
			} else if !errors.Is(err, errGone) {
				t.Error(err)
			}
		}()
	}
	g.Wait()
	if len(guests) != 1 || len(get()) != 0 {
		t.Fatal("reservation is not exclusive")
	}
	guest := <-guests
	guest.release()
	if len(get()) != 1 {
		t.Fatal("cancelled join kept reservation")
	}
	_, guest, err = d.apply(join)
	if err != nil {
		t.Fatal(err)
	}
	host.release()
	guest.release()
	if len(get()) != 0 {
		t.Fatal("disconnect resurrected a closed room")
	}
	if _, _, err = d.apply(join); !errors.Is(err, errGone) {
		t.Fatal("accepted stale selection")
	}
	_, host, err = d.apply(req)
	if err != nil {
		t.Fatal(err)
	}
	defer host.release()
	for _, room := range d.rooms {
		room.opened = time.Now().Add(-waitLimit)
	}
	if len(get()) != 0 {
		t.Fatal("expired room visible")
	}
}

// Simulate distinct launcher connections to an independent directory.
func TestNativeDirectory(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(nativeDirectory))
	defer srv.Close()
	old := *directoryURL
	defer func() { *directoryURL = old }()
	*directoryURL = "ws" + strings.TrimPrefix(srv.URL, "http")
	ctx := context.Background()
	req := exampleRoom()
	_, h, err := exchange(ctx, req)
	if err != nil {
		t.Fatal(err)
	}
	defer h.release()
	get := func() []listing {
		res, _, e := exchange(ctx, directoryRequest{Action: "list"})
		if e != nil || res.credentials != (credentials{}) {
			t.Fatal(e)
		}
		return res.Rooms
	}
	rooms := get()
	if len(rooms) != 1 {
		t.Fatal(rooms)
	}
	if l, _, _ := hostedRooms.apply(directoryRequest{Action: "list"}); len(l.Rooms) != 0 {
		t.Fatal("shared isolated DHT")
	}
	res, g, err := exchange(ctx, directoryRequest{Action: "join", listing: rooms[0]})
	if err != nil || res.credentials != req.credentials {
		t.Fatal("wrong native invite", err)
	}
	defer g.release()
	if len(get()) != 0 {
		t.Fatal("reserved room visible")
	}
	wait := func(n int) {
		for until := time.Now().Add(2 * time.Second); time.Now().Before(until); time.Sleep(10 * time.Millisecond) {
			if len(get()) == n {
				return
			}
		}
		t.Fatal("stale list after disconnect")
	}
	g.release()
	wait(1)
	h.release()
	wait(0)
	r := httptest.NewRequest("GET", "/directory", nil)
	r.Header.Set("Origin", "https://sbtool.cn")
	w := httptest.NewRecorder()
	nativeDirectory(w, r)
	if w.Code != http.StatusForbidden {
		t.Fatal("browser accessed launcher API")
	}
}

func TestRoomDurations(t *testing.T) {
	d := newDirectory(1)
	for _, v := range []int{60, 120, 300, 600, 900, 1800, 3600} {
		r := exampleRoom()
		r.Player = "月下客"
		r.Seconds = v
		_, l, e := d.apply(r)
		if e != nil {
			t.Fatal(e)
		}
		list, _, _ := d.apply(directoryRequest{Action: "list"})
		if len(list.Rooms) != 1 || list.Rooms[0].Seconds != v || list.Rooms[0].Player != r.Player {
			t.Fatal(list)
		}
		l.release()
	}
}
