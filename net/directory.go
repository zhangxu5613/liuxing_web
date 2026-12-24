package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/gorilla/websocket"
)

// Local tests use an isolated DHT. Native launchers use a separate
// directory over WSS and exchange gameplay exclusively through Tox.
var directoryURL = flag.String("directory", "", "native room directory WSS URL")
var localRooms = newDirectory(16)
var nativeRooms = newDirectory(128)
var versionPattern = regexp.MustCompile("^[A-Za-z0-9._-]{1,32}$")
var errGone = errors.New("房间已满或已解散，请刷新列表。")
var errOffline = errors.New("暂时无法连接房间服务，请稍后重试。")

const waitLimit = time.Hour
const joinLimit = 95 * time.Second

// This is the only room data exposed to the browser.
type listing struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Version string `json:"version"`
	Seconds int    `json:"seconds"`
	Player  string `json:"player,omitempty"`
}

// ToxID and Ticket travel only between the native bridge and directory.
// The first 38 bytes in an MJ1 invitation are the temporary Tox address.
type credentials struct {
	ToxID  string `json:"toxId,omitempty"`
	Ticket string `json:"ticket,omitempty"`
}

func splitInvite(code string) credentials {
	data, err := base64.RawURLEncoding.Strict().DecodeString(strings.TrimPrefix(code, "MJ1-"))
	if err != nil || len(data) != 50 || !strings.HasPrefix(code, "MJ1-") {
		return credentials{}
	}
	return credentials{hex.EncodeToString(data[:38]), hex.EncodeToString(data[38:])}
}
func (s credentials) invite() string {
	if len(s.ToxID) != 76 || len(s.Ticket) != 24 {
		return ""
	}
	raw, err := hex.DecodeString(s.ToxID + s.Ticket)
	if err != nil {
		return ""
	}
	return "MJ1-" + base64.RawURLEncoding.EncodeToString(raw)
}

type directoryRequest struct {
	Action string `json:"action"`
	listing
	credentials
}
type directoryResponse struct {
	Rooms []listing `json:"rooms,omitempty"`
	Error string    `json:"error,omitempty"`
	credentials
}
type entry struct {
	listing
	secret   credentials
	opened   time.Time
	reserved bool
}
type directory struct {
	sync.Mutex
	rooms map[string]*entry
	limit int
}

func newDirectory(limit int) *directory {
	return &directory{rooms: make(map[string]*entry), limit: limit}
}

func validDuration(seconds int) bool {
	switch seconds {
	case 60, 120, 300, 600, 900, 1800, 3600:
		return true
	}
	return false
}

func validName(name string) bool {
	return name != "" && utf8.RuneCountInString(name) <= 24 && !strings.ContainsFunc(name, func(r rune) bool {
		return unicode.IsControl(r) || unicode.In(r, unicode.Bidi_Control, unicode.Zl, unicode.Zp) || r == utf8.RuneError
	}) && strings.ContainsFunc(name, func(r rune) bool { return !unicode.IsSpace(r) && !unicode.Is(unicode.Cf, r) })
}

func normalizeListing(r *listing) error {
	r.Name = strings.TrimSpace(r.Name)
	if !validName(r.Name) || !validDuration(r.Seconds) {
		return errors.New("请使用 1 至 24 个字符的房间名和有效的对战时限。")
	}
	r.Player = strings.TrimSpace(r.Player)
	if r.Player != "" && (!validName(r.Player) || utf8.RuneCountInString(r.Player) > 16) {
		return errors.New("请检查玩家名字。")
	}
	return nil
}

// A connection owns one listing or one reservation. Releasing an abandoned
// join makes the same host selectable again unless it has already left.
type lease struct {
	release func()
	lost    <-chan struct{}
}

func (d *directory) apply(req directoryRequest) (directoryResponse, lease, error) {
	var reply directoryResponse
	var l lease
	d.Lock()
	defer d.Unlock()
	now := time.Now()
	for k, r := range d.rooms {
		if now.Sub(r.opened) >= waitLimit {
			delete(d.rooms, k)
		}
	}
	if req.Action == "list" {
		for _, r := range d.rooms {
			if !r.reserved {
				reply.Rooms = append(reply.Rooms, r.listing)
			}
		}
		sort.Slice(reply.Rooms, func(i, j int) bool {
			return d.rooms[reply.Rooms[i].ID].opened.After(d.rooms[reply.Rooms[j].ID].opened)
		})
		return reply, l, nil
	}
	if !versionPattern.MatchString(req.Version) {
		return reply, l, errors.New("游戏版本无效，请刷新游戏。")
	}
	switch req.Action {
	case "create":
		if err := normalizeListing(&req.listing); err != nil {
			return reply, l, err
		}
		if req.credentials.invite() == "" {
			return reply, l, errors.New("无效的联机凭据。")
		}
		if len(d.rooms) >= d.limit {
			return reply, l, errors.New("大厅房间已满，请稍后再试。")
		}
		for _, r := range d.rooms {
			if strings.EqualFold(r.Name, req.Name) && req.Version == r.Version {
				return reply, l, errors.New("已有同名房间，请换个房间名。")
			}
		}
		var key [16]byte
		if _, err := rand.Read(key[:]); err != nil {
			return reply, l, errOffline
		}
		req.ID = hex.EncodeToString(key[:])
		r := &entry{listing: req.listing, secret: req.credentials, opened: now}
		d.rooms[r.ID] = r
		l.release = func() {
			d.Lock()
			defer d.Unlock()
			if d.rooms[r.ID] == r {
				delete(d.rooms, r.ID)
			}
		}
	case "join":
		r := d.rooms[req.ID]
		if r == nil || r.reserved {
			return reply, l, errGone
		}
		if r.Version != req.Version {
			return reply, l, errors.New("房间版本不同，请与房主更新到同一版本。")
		}
		r.reserved = true
		reply.credentials = r.secret
		l.release = func() {
			d.Lock()
			defer d.Unlock()
			r.reserved = false
		}
	default:
		return reply, l, errors.New("无效的房间请求。")
	}
	return reply, l, nil
}

// The public WSS endpoint accepts native programs, never browser JS.
// Browsers only access their own bridge and its redacted GET /rooms.
func nativeDirectory(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Origin") != "" {
		http.Error(w, "native only", http.StatusForbidden)
		return
	}
	upgrader := websocket.Upgrader{}
	ws, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer ws.Close()
	ws.SetReadLimit(1024)
	ws.SetReadDeadline(time.Now().Add(5 * time.Second))
	var req directoryRequest
	if ws.ReadJSON(&req) != nil {
		return
	}
	reply, l, err := nativeRooms.apply(req)
	if err != nil {
		reply = directoryResponse{Error: err.Error()}
	}
	if l.release != nil {
		defer l.release()
	}
	ws.SetWriteDeadline(time.Now().Add(3 * time.Second))
	if ws.WriteJSON(reply) != nil || l.release == nil {
		return
	}
	limit := waitLimit
	if req.Action == "join" {
		limit = joinLimit
	}
	// Expire a dead launcher even when the TCP connection never closes.
	deadline := time.Now().Add(limit)
	refresh := func(string) error {
		until := time.Now().Add(50 * time.Second)
		if until.After(deadline) {
			until = deadline
		}
		return ws.SetReadDeadline(until)
	}
	refresh("")
	ws.SetPongHandler(refresh)
	done := make(chan struct{})
	defer close(done)
	go func() {
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				if ws.WriteControl(websocket.PingMessage, nil, time.Now().Add(3*time.Second)) != nil {
					ws.Close()
					return
				}
			}
		}
	}()
	ws.ReadMessage() // closing the socket (or any further data) ends the lease
}

// No client can choose an outbound URL. The native launcher chooses its
// directory at process start. Tests can point to an isolated loopback WSS/WS.
func exchange(ctx context.Context, req directoryRequest) (directoryResponse, lease, error) {
	if *directoryURL == "" {
		return localRooms.apply(req)
	}
	var reply directoryResponse
	fail := func() (directoryResponse, lease, error) { return directoryResponse{}, lease{}, errOffline }
	ctx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	ws, resp, err := websocket.DefaultDialer.DialContext(ctx, *directoryURL, nil)
	if err != nil {
		if resp != nil {
			resp.Body.Close()
		}
		return fail()
	}
	ws.SetReadLimit(65536)
	until, _ := ctx.Deadline()
	ws.SetReadDeadline(until)
	ws.SetWriteDeadline(until)
	if ws.WriteJSON(req) != nil || ws.ReadJSON(&reply) != nil {
		ws.Close()
		return fail()
	}
	if reply.Error != "" {
		ws.Close()
		return directoryResponse{}, lease{}, errors.New(reply.Error)
	}
	if req.Action == "list" {
		ws.Close()
		return reply, lease{}, nil
	}
	lost := make(chan struct{})
	refresh := func(p string) error {
		ws.SetReadDeadline(time.Now().Add(50 * time.Second))
		return ws.WriteControl(websocket.PongMessage, []byte(p), time.Now().Add(3*time.Second))
	}
	ws.SetReadDeadline(time.Now().Add(50 * time.Second))
	ws.SetPingHandler(refresh)
	go func() { ws.ReadMessage(); ws.Close(); close(lost) }()
	return reply, lease{func() { ws.Close() }, lost}, nil
}

func listRooms(w http.ResponseWriter, r *http.Request) {
	reply, _, err := exchange(r.Context(), directoryRequest{Action: "list"})
	if err != nil {
		http.Error(w, "directory unavailable", http.StatusServiceUnavailable)
		return
	}
	writeRooms(w, reply.Rooms)
}

func writeRooms(w http.ResponseWriter, rooms []listing) {
	if rooms == nil {
		rooms = []listing{}
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	json.NewEncoder(w).Encode(struct {
		Rooms []listing `json:"rooms"`
	}{rooms})
}
