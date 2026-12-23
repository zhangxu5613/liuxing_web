package main

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"github.com/gorilla/websocket"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Snapshot of https://nodes.tox.chat/json. Resolve hostnames outside the
// tox_iterate loop. No node is contacted until a room is opened.
//
//go:embed nodes.json
var catalogue []byte
var loopback = flag.Bool("local", false, "isolate Tox bootstrap on this computer")
var site = flag.String("site", "", "exact HTTPS origin for an isolated, reverse-proxied bridge")
var port = flag.Int("port", 5197, "loopback HTTP port")
var game = flag.String("game", "", "path to the standalone HTML")
var slots = make(chan struct{}, 8)
var once sync.Once
var ready = make(chan struct{})
var seeds []node

func prepare() {
	if *loopback {
		// A small isolated DHT for hosted rooms or tests, no external bootstrap.
		var peers []*peer
		for i := 0; i < 4; i++ {
			p, err := newPeer("", true)
			if err != nil {
				log.Fatal(err)
			}
			peers = append(peers, p)
			seeds = append(seeds, p.localNode())
		}
		for i, p := range peers {
			for j, n := range seeds {
				if i != j {
					p.bootstrap(n)
				}
			}
		}
		close(ready)
		ticker := time.NewTicker(12 * time.Millisecond)
		for range ticker.C {
			for _, p := range peers {
				p.poll()
			}
		}
		return
	}
	var entries []struct {
		Host, Key string
		Port      uint16
		TCP       []uint16
	}
	if err := json.Unmarshal(catalogue, &entries); err != nil {
		log.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	for _, e := range entries {
		key, err := hex.DecodeString(e.Key)
		if err != nil || len(key) != 32 {
			continue
		}
		ips, err := net.DefaultResolver.LookupIP(ctx, "ip4", e.Host)
		if err != nil || len(ips) == 0 {
			continue
		}
		ip := ips[0]
		if !ip.IsGlobalUnicast() || ip.IsPrivate() {
			continue
		}
		n := node{Host: ip.String(), Port: e.Port, TCP: e.TCP}
		copy(n.Key[:], key)
		seeds = append(seeds, n)
	}
	close(ready)
}

func room(w http.ResponseWriter, req *http.Request) {
	upgrade := websocket.Upgrader{CheckOrigin: func(r *http.Request) bool {
		if *site != "" {
			return r.Header.Get("Origin") == *site
		}
		return r.Header.Get("Origin") == "http://"+r.Host
	}}
	ws, err := upgrade.Upgrade(w, req, nil)
	if err != nil {
		return
	}
	defer ws.Close()
	ws.SetReadLimit(1100)
	write := func(kind int, msg []byte) bool {
		ws.SetWriteDeadline(time.Now().Add(2 * time.Second))
		return ws.WriteMessage(kind, msg) == nil
	}
	inform := func(event, value string) bool {
		msg, _ := json.Marshal(map[string]string{"event": event, "value": value})
		return write(websocket.TextMessage, msg)
	}
	select {
	case slots <- struct{}{}:
		defer func() { <-slots }()
	default:
		inform("error", "联机人数已满，请稍后再试")
		return
	}
	ws.SetReadDeadline(time.Now().Add(5 * time.Second))
	var start struct {
		Room *string `json:"room"`
	}
	if ws.ReadJSON(&start) != nil || start.Room == nil {
		return
	}
	ws.SetReadDeadline(time.Time{})
	if *site != "" {
		// Bound idle or abandoned browser sessions even if a client ignores
		// the lobby timeout. The longest match lasts five minutes.
		ws.SetReadDeadline(time.Now().Add(20 * time.Minute))
	}
	id := strings.TrimSpace(*start.Room)
	p, err := newPeer(id, *loopback)
	if err != nil {
		inform("error", err.Error())
		return
	}
	defer p.close()
	if id == "" {
		if !inform("room", p.code) {
			return
		}
	} else if !inform("joining", "") {
		return
	}
	once.Do(func() { go prepare() })
	incoming := make(chan []byte, 128)
	done := make(chan struct{})
	defer close(done)
	go func() {
		defer close(incoming)
		for {
			typ, body, err := ws.ReadMessage()
			if err != nil || typ != websocket.BinaryMessage || len(body) == 0 {
				return
			}
			select {
			case incoming <- body:
			case <-done:
				return
			}
		}
	}()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	var connected, online bool
	var lastBootstrap time.Time
	var lost, claim time.Time
	opened := time.Now()
	for {
		select {
		case body, ok := <-incoming:
			if !ok {
				if connected {
					p.send([]byte(`["bye"]`))
					for i := 0; i < 10; i++ {
						p.poll()
						time.Sleep(10 * time.Millisecond)
					}
				}
				return
			}
			if !connected || !p.send(body) {
				inform("error", "联机发送失败，请重新建房")
				return
			}
		case now := <-ticker.C:
			if *site != "" && !connected && (now.Sub(opened) > 10*time.Minute || (id != "" && now.Sub(opened) > 95*time.Second)) {
				inform("error", "房间等待超时，请重新创建或加入")
				return
			}
			if !online && now.Sub(lastBootstrap) > 20*time.Second {
				select {
				case <-ready:
					for _, n := range seeds {
						p.bootstrap(n)
					}
					lastBootstrap = now
				default:
				}
			}
			state, packets := p.poll()
			if state < 0 {
				inform("error", "对方发送数据过快")
				return
			}
			if up := p.network(); up != online {
				online = up
				if !connected {
					if online {
						inform("network", "就绪")
					} else {
						inform("network", "重连中")
					}
				}
			}
			if state > 0 {
				lost = time.Time{}
				if !connected {
					link := "TCP"
					if state == 2 {
						link = "UDP"
					}
					if !inform("connected", link) {
						return
					}
					connected = true
				}
			} else if connected {
				if lost.IsZero() {
					lost = now
				} else if now.Sub(lost) > 4*time.Second {
					inform("error", "对手已断线")
					return
				}
			} else if id == "" && p.claimed() {
				if claim.IsZero() {
					claim = now
					inform("pairing", "")
				} else if now.Sub(claim) > 60*time.Second {
					inform("error", "对手未完成连接，请重新创建房间")
					return
				}
			}
			for _, data := range packets {
				if !connected || !write(websocket.BinaryMessage, data) {
					return
				}
			}
		}
	}
}

func main() {
	flag.Parse()
	if *site != "" {
		if !strings.HasPrefix(*site, "https://") || strings.ContainsAny(strings.TrimPrefix(*site, "https://"), "/?#") {
			log.Fatal("-site requires an HTTPS origin without a path")
		}
		*loopback = true
		slots = make(chan struct{}, 32)
	}
	if *game == "" {
		exe, err := os.Executable()
		if err != nil {
			log.Fatal(err)
		}
		*game = filepath.Join(filepath.Dir(exe), "流星蝴蝶剑.html")
	}
	if _, err := os.Stat(*game); err != nil {
		log.Fatal(err)
	}
	addr := fmt.Sprintf("127.0.0.1:%d", *port)
	serve := func(w http.ResponseWriter, r *http.Request) {
		if r.Host != addr || r.Method != "GET" {
			http.Error(w, "local only", 403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		switch r.URL.Path {
		case "/", "/流星蝴蝶剑.html":
			page, err := os.ReadFile(*game)
			if err != nil {
				http.Error(w, "game missing", 500)
				return
			}
			page = bytes.Replace(page, []byte("<head>"), []byte(`<head><meta name="meteor-tox" content="1">`), 1)
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(page)
		case "/bridge":
			room(w, r)
		case "/ready":
			fmt.Fprint(w, "meteor-tox-1")
		default:
			http.NotFound(w, r)
		}
	}
	log.Printf("流星蝴蝶剑 · Tox   http://%s/?online=1", addr)
	srv := http.Server{Addr: addr, Handler: http.HandlerFunc(serve), ReadHeaderTimeout: 4 * time.Second, IdleTimeout: 30 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
