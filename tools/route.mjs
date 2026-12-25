import assert from 'node:assert/strict'
import { build } from 'esbuild'

const bundle = await build({
  entryPoints: ['src/route.ts'],
  bundle: true,
  format: 'esm',
  write: false,
})
const { DuelRoute } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
// Advance the same clock for both probes and timeouts.
let now = 0
globalThis.performance = { now: () => now }
const peers = []
globalThis.RTCPeerConnection = class {
  constructor(config) {
    this.config = config
    peers.push(this)
  }
  createDataChannel(_, options) {
    assert.ok(options.ordered && options.negotiated)
    return (this.ch = {
      readyState: 'open',
      bufferedAmount: 0,
      queue: [],
      send(raw) {
        this.queue.push(JSON.parse(raw))
      },
      close() {
        this.readyState = 'closed'
      },
    })
  }
  createOffer() {
    return new Promise(() => {})
  }
  close() {}
}
function pair(upgrade) {
  const links = [0, 1].map(() => ({ ws: [], got: [] }))
  for (const [i, c] of links.entries()) {
    const start = peers.length
    c.route = new DuelRoute(
      upgrade,
      (m) => c.ws.push(m),
      (m) => c.got.push(m),
      () => assert.fail('transport error'),
    )
    c.route.start(i === 0)
    c.ch = peers[start]?.ch
    c.flush = (direct) => {
      const peer = links[1 - i]
      if (direct)
        for (const m of c.ch.queue.splice(0)) peer.ch.onmessage({ data: JSON.stringify(m) })
      else for (const m of c.ws.splice(0)) peer.route.receive(m)
    }
  }
  for (let i = 0; i < 2; i++) for (const c of links) c.flush(false)
  return links
}
const warm = (peers) => {
  for (const c of peers) c.ch.onopen()
  for (let i = 0; i < 2; i++) for (const c of peers) c.flush(true)
  // The previous relay probe may have expired during a retry. Deliver
  // only echoes here so the reordered game packets stay outstanding.
  for (let i = 0; i < 2; i++) for (const [side, c] of peers.entries()) {
    for (const m of c.ws.slice()) if (m[0] === 'ping' || m[0] === 'pong') {
      c.ws.splice(c.ws.indexOf(m), 1)
      peers[1-side].route.receive(m)
    }
  }
  for (const c of peers)
    assert.ok(c.route.direct && Number.isFinite(c.route.rtt) && Number.isFinite(c.route.relayRtt))
}
{
  const [a, b] = pair(false)
  assert.equal(peers.length, 0)
  a.route.send(['input', 0])
  a.flush(false)
  assert.deepEqual(b.got, [['input', 0]])
}
{
  const [a, b] = pair(true)
  // Start on WSS. Deliver the WebRTC replay before a delayed WSS packet.
  const left = ['input', 0, 'left'],
    hit = ['input', 1, 'attack'],
    check = ['check', 60, 'state']
  a.route.send(left)
  warm([a, b])
  a.route.send(hit)
  a.ch.queue.reverse()
  a.flush(true)
  a.flush(false)
  assert.deepEqual(b.got, [left, hit])
  b.route.send(['input', 0, 'guard'])
  b.flush(true)
  a.route.send(check)
  b.route.send(['input', 1, 'jump'])
  // Disconnect one end with data outstanding in both directions.
  const old = a.ch.queue.shift()
  a.ch.onclose()
  a.flush(false)
  b.flush(false)
  b.ch.onmessage({ data: JSON.stringify(old) })
  assert.deepEqual(b.got, [left, hit, check])
  assert.deepEqual(a.got, [
    ['input', 0, 'guard'],
    ['input', 1, 'jump'],
  ])
  assert.ok(!a.route.direct && !b.route.direct)
  a.route.send(['input', 2])
  a.flush(false)
  assert.equal(b.got.length, 4)
  assert.throws(() => a.route.receive(['game', 9999, 0, []]))
  assert.throws(() => a.route.receive(['game', 2, 9999, []]))
}
for (const fault of ['timeout', 'silent', 'buffered']) {
  const [a, b] = pair(true)
  if (fault === 'timeout') a.route.pulse((now += 16000))
  else {
    warm([a, b])
    if (fault === 'buffered') a.ch.bufferedAmount = 65536
    a.route.send(['input', 0])
    if (fault === 'silent') a.route.pulse((now += 1600))
  }
  a.flush(false)
  b.flush(false)
  assert.ok(!a.route.direct && !b.route.direct)
  a.route.send(['input', 1])
  a.flush(false)
  assert.deepEqual(
    b.got,
    fault === 'timeout'
      ? [['input', 1]]
      : [
          ['input', 0],
          ['input', 1],
        ],
  )
}
{
  const [a, b] = pair(true)
  const previous = peers.length
  a.route.send(['input', 0])
  a.route.pulse((now += 15000))
  a.flush(false)
  b.flush(false)
  assert.match(a.route.status, /将重试/)
  a.route.pulse((now += 5000))
  a.flush(false)
  b.flush(false)
  assert.equal(peers.length, previous + 2)
  assert.notDeepEqual(peers[previous].config, peers[previous - 2].config)
  a.ch = peers[previous].ch
  b.ch = peers[previous + 1].ch
  warm([a, b])
  a.route.receive(['relay', 0])
  b.route.receive(['signal', 0, ['sdp', 'outdated', true]])
  assert.ok(a.route.direct && b.route.direct)
  a.route.send(['input', 1])
  a.flush(true)
  assert.deepEqual(b.got, [
    ['input', 0],
    ['input', 1],
  ])
}
{
  const [a,b] = pair(true)
  warm([a,b])
  // Three slow direct replies at startup used to kill a healthy path.
  // Compare five co-timed samples and switch only on a sustained penalty.
  for (const [i, penalty] of [80,80,80,0,0,0,80,80,80,80].entries()) {
    now += 500
    a.route.pulse(now)
    a.flush(false)
    a.flush(true)
    now += 100
    b.flush(false)
    now += penalty
    b.flush(true)
    assert.equal(a.route.direct, i < 9)
  }
  assert.match(a.route.status, /中转延迟更低/)
  b.ch.onclose()
  a.flush(false)
  assert.equal(b.route.status, a.route.status)
}
globalThis.RTCPeerConnection = class {
  constructor() {
    throw Error('unavailable')
  }
}
const [a, b] = pair(true)
a.route.send(['input', 0])
a.flush(false)
assert.deepEqual(b.got, [['input', 0]])
console.log(
  'Route negotiation, out-of-order handover, resends, deduplication, timeouts, ICE retries and relay-only mode passed',
)
