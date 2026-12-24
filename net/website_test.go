//go:build website

package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestBrowserMatch(t *testing.T) {
	l := newLobby("https://duel.example")
	srv := httptest.NewServer(http.HandlerFunc(l.bridge))
	defer srv.Close()
	url := "ws" + strings.TrimPrefix(srv.URL, "http")
	if s, res, err := websocket.DefaultDialer.Dial(url, nil); err == nil || res == nil || res.StatusCode != 403 {
		if s != nil {
			s.Close()
		}
		t.Fatal("accepted wrong origin")
	} else {
		res.Body.Close()
	}
	open := func(req browserRequest) *websocket.Conn {
		c, _, err := websocket.DefaultDialer.Dial(url, http.Header{"Origin": []string{l.origin}})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.Close() })
		c.SetReadDeadline(time.Now().Add(5 * time.Second))
		if err = c.WriteJSON(req); err != nil {
			t.Fatal(err)
		}
		return c
	}
	event := func(c *websocket.Conn, name string) string {
		var reply struct{ Event, Value string }
		if err := c.ReadJSON(&reply); err != nil || reply.Event != name {
			t.Fatal("expected", name, "got", reply.Event, err)
		}
		return reply.Value
	}
	list := func() []listing {
		r := httptest.NewRecorder()
		l.list(r, httptest.NewRequest("GET", "/rooms", nil))
		raw := r.Body.String()
		for _, secret := range []string{"MW1-", "toxId", "ticket", "candidate"} {
			if strings.Contains(raw, secret) {
				t.Fatal("room data leaked")
			}
		}
		var res struct{ Rooms []listing }
		if json.Unmarshal([]byte(raw), &res) != nil || res.Rooms == nil {
			t.Fatal("invalid room list")
		}
		return res.Rooms
	}
	event(open(browserRequest{Action: "create", listing: exampleRoom().listing}), "error")
	create := browserRequest{Action: "create", Protocol: 1, listing: exampleRoom().listing}
	create.Player = "长风"
	host := open(create)
	event(host, "listed")
	event(open(create), "error")
	rooms := list()
	if len(rooms) != 1 || len(rooms[0].ID) != 32 || rooms[0].Player != create.Player {
		t.Fatal("incorrect listing")
	}
	join := browserRequest{Action: "join", Protocol: 1, listing: rooms[0]}
	wrong := join
	wrong.Version += "-other"
	event(open(wrong), "error")
	guest := open(join)
	event(guest, "connected")
	event(host, "connected")
	event(open(join), "error")
	if len(list()) != 0 {
		t.Fatal("paired room still listed")
	}
	for i, s := range []*websocket.Conn{guest, host} {
		receiver := []*websocket.Conn{host, guest}[i]
		for n := 0; n < 64; n++ {
			if err := s.WriteMessage(websocket.BinaryMessage, []byte{byte(i), byte(n)}); err != nil {
				t.Fatal(err)
			}
		}
		for n := 0; n < 64; n++ {
			kind, data, err := receiver.ReadMessage()
			if err != nil || kind != websocket.BinaryMessage || len(data) != 2 || data[0] != byte(i) || data[1] != byte(n) {
				t.Fatal("out of order", n, err)
			}
		}
	}
	guest.Close()
	if !strings.Contains(event(host, "error"), "离开") {
		t.Fatal("exit not propagated")
	}
	if _, _, err := host.ReadMessage(); !websocket.IsCloseError(err, websocket.CloseNormalClosure) {
		t.Fatal("unclean exit", err)
	}
	private := browserRequest{Protocol: 1, Action: "private", listing: listing{Version: create.Version}}
	host = open(private)
	private.Room = event(host, "room")
	if !strings.HasPrefix(private.Room, "MW1-") || len(private.Room) != 36 || len(list()) != 0 {
		t.Fatal("bad private invitation")
	}
	join.ID = private.Room
	event(open(join), "error")
	guest = open(private)
	event(host, "connected")
	event(guest, "connected")
	event(open(private), "error")
	// A peer cannot synthesize text control frames.
	guest.WriteMessage(websocket.TextMessage, []byte(`{"event":"listed"}`))
	event(host, "error")
	host = open(create)
	event(host, "listed")
	host.Close()
	for end := time.Now().Add(time.Second); time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
		if len(list()) == 0 {
			return
		}
	}
	t.Fatal("abandoned listing")
}
