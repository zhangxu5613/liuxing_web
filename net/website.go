//go:build website

package main

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// Text frames belong to the matchmaker. Binary frames go only to the
// paired socket, first for negotiation and then as a fallback transport.
type browserRequest struct {
	Protocol int    `json:"protocol"`
	Action   string `json:"action"`
	Room     string `json:"room"`
	listing
}
type browser struct {
	found   chan *browser
	packets chan []byte
	done    chan struct{}
}
type waitingRoom struct {
	listing
	private bool
	opened  time.Time
	host    *browser
}
type lobby struct {
	sync.Mutex
	waiting map[string]*waitingRoom
	slots   chan struct{}
	origin  string
}

func newLobby(origin string) *lobby {
	return &lobby{waiting: make(map[string]*waitingRoom), slots: make(chan struct{}, 32), origin: origin}
}
func (l *lobby) list(w http.ResponseWriter, r *http.Request) {
	l.Lock()
	rooms := []listing{}
	for _, room := range l.waiting {
		if !room.private && time.Since(room.opened) < waitLimit {
			rooms = append(rooms, room.listing)
		}
	}
	sort.Slice(rooms, func(i, j int) bool { return l.waiting[rooms[i].ID].opened.After(l.waiting[rooms[j].ID].opened) })
	l.Unlock()
	writeRooms(w, rooms)
}

// A private code is an opaque capability, never a public room ID.
// Claiming a slot and removing it from the list is one locked operation.
func (l *lobby) pair(s browserRequest, me *browser) (*waitingRoom, *browser, error) {
	if s.Protocol != 1 || !versionPattern.MatchString(s.Version) {
		return nil, nil, errors.New("请刷新游戏后使用新版联机大厅。")
	}
	private := s.Action == "private"
	l.Lock()
	defer l.Unlock()
	if s.Action == "create" || private && s.Room == "" {
		if len(l.waiting) >= cap(l.slots)/2 {
			return nil, nil, errors.New("大厅房间已满，请稍后再试。")
		}
		if !private {
			if err := normalizeListing(&s.listing); err != nil {
				return nil, nil, err
			}
			for _, room := range l.waiting {
				if !room.private && room.Version == s.Version && strings.EqualFold(s.Name, room.Name) {
					return nil, nil, errors.New("已有同名房间，请换个房间名。")
				}
			}
		}
		var key [16]byte
		if _, err := rand.Read(key[:]); err != nil {
			return nil, nil, errOffline
		}
		s.ID = hex.EncodeToString(key[:])
		if private {
			s.ID = "MW1-" + s.ID
		}
		room := &waitingRoom{s.listing, private, time.Now(), me}
		l.waiting[s.ID] = room
		return room, nil, nil
	}
	if private {
		s.ID = s.Room
	} else if s.Action != "join" {
		return nil, nil, errGone
	}
	room := l.waiting[s.ID]
	if room == nil || room.private != private || time.Since(room.opened) >= waitLimit {
		return nil, nil, errGone
	}
	if room.Version != s.Version {
		return nil, nil, errors.New("房间版本不同，请与房主更新到同一版本。")
	}
	delete(l.waiting, s.ID)
	room.host.found <- me
	return nil, room.host, nil
}

func (l *lobby) bridge(w http.ResponseWriter, r *http.Request) {
	upgrade := websocket.Upgrader{CheckOrigin: func(r *http.Request) bool { return r.Header.Get("Origin") == l.origin }}
	ws, err := upgrade.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer ws.Close()
	inform := func(event, value string) error {
		ws.SetWriteDeadline(time.Now().Add(3 * time.Second))
		return ws.WriteJSON(map[string]string{"event": event, "value": value})
	}
	select {
	case l.slots <- struct{}{}:
		defer func() { <-l.slots }()
	default:
		inform("error", "联机人数已满，请稍后再试。")
		return
	}
	ws.SetReadLimit(1100)
	ws.SetReadDeadline(time.Now().Add(5 * time.Second))
	var request browserRequest
	if ws.ReadJSON(&request) != nil {
		return
	}
	me := &browser{make(chan *browser, 1), make(chan []byte, 128), make(chan struct{})}
	defer close(me.done)
	room, other, err := l.pair(request, me)
	if err != nil {
		inform("error", err.Error())
		return
	}
	if room != nil {
		defer func() {
			l.Lock()
			if l.waiting[room.ID] == room {
				delete(l.waiting, room.ID)
			}
			l.Unlock()
		}()
		if room.private {
			err = inform("room", room.ID)
		} else {
			err = inform("listed", "")
		}
		if err != nil {
			return
		}
	}
	refresh := func(string) error { return ws.SetReadDeadline(time.Now().Add(50 * time.Second)) }
	refresh("")
	ws.SetPongHandler(refresh)
	disconnected := make(chan struct{})
	go func() {
		defer close(disconnected)
		// Bound a sender's queue and burst size even if its peer stops reading.
		var count int
		start := time.Now()
		for {
			typ, data, err := ws.ReadMessage()
			if err != nil || typ != websocket.BinaryMessage || len(data) == 0 {
				return
			}
			if time.Since(start) >= time.Second {
				start = time.Now()
				count = 0
			}
			count++
			if count > 256 {
				return
			}
			select {
			case me.packets <- data:
			default:
				return
			}
		}
	}()
	// When inputs are still arriving a bare TCP close can reset the socket
	// before the browser receives the exit notice. Complete the WS close
	// handshake, keeping the reader alive to drain in-flight frames.
	finish := func(message string) {
		if inform("error", message) != nil {
			return
		}
		until := time.Now().Add(2 * time.Second)
		if ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""), until) != nil {
			return
		}
		select {
		case <-disconnected:
		case <-time.After(time.Until(until)):
		}
	}
	ping := time.NewTicker(15 * time.Second)
	defer ping.Stop()
	timeout := time.NewTimer(waitLimit)
	defer timeout.Stop()
	var incoming <-chan []byte
	var left <-chan struct{}
	connect := func(b *browser) error {
		incoming, left = b.packets, b.done
		timeout.Reset(90 * time.Minute)
		return inform("connected", "WSS")
	}
	if other != nil && connect(other) != nil {
		return
	}
	for {
		select {
		case <-disconnected:
			return
		case b := <-me.found:
			if connect(b) != nil {
				return
			}
		case <-left:
			finish("对方已离开房间。")
			return
		case <-timeout.C:
			finish("房间已超时，请重新创建。")
			return
		case <-ping.C:
			if ws.WriteControl(websocket.PingMessage, nil, time.Now().Add(3*time.Second)) != nil {
				return
			}
		case data := <-incoming:
			ws.SetWriteDeadline(time.Now().Add(3 * time.Second))
			if ws.WriteMessage(websocket.BinaryMessage, data) != nil {
				return
			}
		}
	}
}

func main() {
	port := flag.Int("port", 15197, "loopback HTTP port")
	site := flag.String("site", "", "exact HTTPS origin")
	game := flag.String("game", "", "local test page")
	flag.Parse()
	addr := fmt.Sprintf("127.0.0.1:%d", *port)
	local := *site == "http://"+addr
	u, err := url.Parse(*site)
	if !local && (err != nil || u.Scheme != "https" || u.Host == "" || *site != "https://"+u.Host) {
		log.Fatal("exact HTTPS origin required")
	}
	l := newLobby(*site)
	mux := http.NewServeMux()
	mux.HandleFunc("/bridge", l.bridge)
	mux.HandleFunc("/rooms", l.list)
	mux.HandleFunc("/directory", nativeDirectory)
	mux.HandleFunc("/ready", func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "meteor-tox-1") })
	if local && *game != "" {
		html, err := os.ReadFile(*game)
		if err != nil {
			log.Fatal(err)
		}
		mux.HandleFunc("/{$}", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(html)
		})
	}
	serve := func(w http.ResponseWriter, r *http.Request) {
		if r.Host != addr || r.Method != "GET" {
			http.Error(w, "local only", 403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		mux.ServeHTTP(w, r)
	}
	log.Printf("Browser matchmaking on %s", addr)
	srv := http.Server{Addr: addr, Handler: http.HandlerFunc(serve), ReadHeaderTimeout: 4 * time.Second, IdleTimeout: 30 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
