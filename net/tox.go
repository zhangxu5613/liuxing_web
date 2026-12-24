//go:build !website

package main

/*
#cgo pkg-config: toxcore
#include <tox/tox.h>
#include <stdlib.h>
#include <string.h>

enum { body_limit=1100, channel=164, request_size=20 };
typedef struct {
    Tox *t;
    uint32_t friend;
    uint8_t invite[request_size];
    int host, count, overflow;
    uint16_t size[128];
    uint8_t data[128][body_limit];
} Room;

// The first valid request claims the only guest slot. Never deserialize
// application packets as control messages on the browser/bridge connection.
static void request(Tox *t, const uint8_t *pk, const uint8_t *msg, size_t size, void *ctx) {
    Room *r = ctx;
    if (!r->host || r->friend != UINT32_MAX || size != request_size ||
        memcmp(msg, r->invite, size) != 0) return;
    Tox_Err_Friend_Add err;
    uint32_t peer=tox_friend_add_norequest(t,pk,&err);
    if (err==TOX_ERR_FRIEND_ADD_OK) r->friend=peer;
}
static void packet(Tox *t, uint32_t peer, const uint8_t *p, size_t size, void *ctx) {
    Room *r = ctx;
    if (peer != r->friend || size<2 || size>body_limit+1 || *p!=channel) return;
    if (r->count>=128) { r->overflow=1; return; }
    r->size[r->count] = size-1;
    memcpy(r->data[r->count++], p+1, size-1);
}
static Room *openRoom(int host, int local, int relay_only, uint8_t *code) {
    Room *r=calloc(1,sizeof(Room));
    if (!r) return NULL;
    Tox_Options *options=tox_options_new(NULL);
    if (!options) { free(r); return NULL; }
    tox_options_set_ipv6_enabled(options, false);
    tox_options_set_local_discovery_enabled(options, !local && !relay_only);
    tox_options_set_udp_enabled(options, !relay_only);
    r->t=tox_new(options,NULL);
    tox_options_free(options);
    if (!r->t) { free(r); return NULL; }
    r->host=host;
    r->friend=UINT32_MAX;
    memcpy(r->invite,"MW907v1/",8);
    memcpy(r->invite+8,code+TOX_ADDRESS_SIZE,request_size-8);
    tox_callback_friend_request(r->t,request);
    tox_callback_friend_lossless_packet(r->t,packet);
    if (host) tox_self_get_address(r->t,code);
    else {
        Tox_Err_Friend_Add err;
        r->friend=tox_friend_add(r->t,code,r->invite,request_size,&err);
        if (err!=TOX_ERR_FRIEND_ADD_OK) { tox_kill(r->t); free(r); return NULL; }
    }
    return r;
}
static int transmit(Room *r, uint8_t *body, int n) {
    if (n<1 || n>body_limit || r->friend==UINT32_MAX) return 0;
    uint8_t packet[body_limit+1];
    packet[0]=channel;
    memcpy(packet+1,body,n);
    return tox_friend_send_lossless_packet(r->t,r->friend,packet,n+1,NULL);
}
static int pollRoom(Room *r) {
    r->count=0;
    tox_iterate(r->t,r);
    if (r->overflow) return -1;
    if (r->friend==UINT32_MAX) return 0;
    return tox_friend_get_connection_status(r->t,r->friend,NULL);
}
*/
import "C"
import (
	"crypto/rand"
	"encoding/base64"
	"errors"
	"strings"
	"unsafe"
)

type peer struct {
	r    *C.Room
	code string
}

type node struct {
	Host string
	Port uint16
	TCP  []uint16
	Key  [32]byte
}

func flagInt(v bool) C.int {
	if v {
		return 1
	}
	return 0
}

func newPeer(invite string, local, relayOnly bool) (*peer, error) {
	const size = int(C.TOX_ADDRESS_SIZE) + 12
	var raw [size]byte
	if invite == "" {
		if _, err := rand.Read(raw[C.TOX_ADDRESS_SIZE:]); err != nil {
			return nil, err
		}
	} else {
		b, err := base64.RawURLEncoding.Strict().DecodeString(strings.TrimPrefix(invite, "MJ1-"))
		if err != nil || len(b) != size || !strings.HasPrefix(invite, "MJ1-") {
			return nil, errors.New("房间 ID 格式不正确")
		}
		copy(raw[:], b)
	}
	r := C.openRoom(flagInt(invite == ""), flagInt(local), flagInt(relayOnly && !local), (*C.uint8_t)(&raw[0]))
	if r == nil {
		return nil, errors.New("Tox 初始化失败，请检查房间 ID 或本机网络")
	}
	return &peer{r, "MJ1-" + base64.RawURLEncoding.EncodeToString(raw[:])}, nil
}

func (p *peer) close() {
	C.tox_kill(p.r.t)
	C.free(unsafe.Pointer(p.r))
}
func (p *peer) localNode() node {
	var key [32]byte
	C.tox_self_get_dht_id(p.r.t, (*C.uint8_t)(&key[0]))
	return node{"127.0.0.1", uint16(C.tox_self_get_udp_port(p.r.t, nil)), nil, key}
}
func (p *peer) bootstrap(n node) {
	host := C.CString(n.Host)
	defer C.free(unsafe.Pointer(host))
	key := (*C.uint8_t)(&n.Key[0])
	C.tox_bootstrap(p.r.t, host, C.uint16_t(n.Port), key, nil)
	for _, port := range n.TCP {
		C.tox_add_tcp_relay(p.r.t, host, C.uint16_t(port), key, nil)
	}
}
func (p *peer) network() bool { return C.tox_self_get_connection_status(p.r.t) != 0 }
func (p *peer) send(data []byte) bool {
	return len(data) > 0 && len(data) <= C.body_limit && C.transmit(p.r, (*C.uint8_t)(&data[0]), C.int(len(data))) != 0
}
func (p *peer) poll() (int, [][]byte) {
	status := int(C.pollRoom(p.r))
	var packets [][]byte
	for i := 0; i < int(p.r.count); i++ {
		packets = append(packets, C.GoBytes(unsafe.Pointer(&p.r.data[i][0]), C.int(p.r.size[i])))
	}
	return status, packets
}
func (p *peer) claimed() bool { return uint32(p.r.friend) != ^uint32(0) }
