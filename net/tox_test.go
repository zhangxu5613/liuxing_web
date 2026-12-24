//go:build !website

package main

import (
	"fmt"
	"testing"
	"time"
)

// Actual Tox requests, acceptance, encrypted transport and ordered packets.
// Keep all bootstrap traffic on the loopback adapter for this test.
func TestTox(t *testing.T) {
	start := time.Now()
	a, err := newPeer("", true, false)
	if err != nil {
		t.Fatal(err)
	}
	defer a.close()
	b, err := newPeer(a.code, true, false)
	if err != nil {
		t.Fatal(err)
	}
	defer b.close()
	bad, err := newPeer(a.code[:len(a.code)-3]+map[bool]string{true: "QAI", false: "QAE"}[a.code[len(a.code)-3:] != "QAI"], true, false)
	if err != nil {
		t.Fatal(err)
	}
	defer bad.close()
	peers := []*peer{a, b, bad}
	for i := 0; i < 3; i++ {
		extra, err := newPeer("", true, false)
		if err != nil {
			t.Fatal(err)
		}
		defer extra.close()
		peers = append(peers, extra)
	}
	for _, p := range peers {
		for _, other := range peers {
			if p != other {
				p.bootstrap(other.localNode())
			}
		}
	}
	var sends, got [2]int
	for time.Since(start) < 65*time.Second {
		for i, p := range peers {
			status, msgs := p.poll()
			if i == 2 && status != 0 {
				t.Fatal("invalid room secret admitted")
			}
			if i > 1 || status <= 0 {
				continue
			}
			if sends[i] == 0 {
				t.Log("connected", i, status, time.Since(start))
			}
			if sends[i] < 120 && p.send([]byte(fmt.Sprintf("%d/%d", i, sends[i]))) {
				sends[i]++
			}
			for _, v := range msgs {
				if string(v) != fmt.Sprintf("%d/%d", 1-i, got[i]) {
					t.Fatal("bad order", string(v))
				}
				got[i]++
			}
		}
		if got[0] == 120 && got[1] == 120 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("timeout", a.network(), b.network(), sends, got)
}
