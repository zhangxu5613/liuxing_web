import assert from 'node:assert/strict'
import { createClient } from './game-client.mjs'

// Unthrottled delivery to one client, ordered bursts to the other. Use
// the same real fighter, collision, pose, codec and verification code as
// the browser. Only the transport and renderer are test doubles.
const hosted = process.argv.includes('--hosted')
const invite = hosted ? 'MW1-' + 'a'.repeat(32) : 'MJ1-' + 'A'.repeat(67)
const clients = []
let sockets = []
class Pipe {
  readyState = 1
  bufferedAmount = 0
  queue = []
  sent = 0
  constructor() {
    sockets.push(this)
  }
  close() {
    this.readyState = 3
  }
  send(data) {
    if (typeof data === 'string') return
    const other = sockets[1 - sockets.indexOf(this)]
    other.queue.push(data)
    if (JSON.parse(new TextDecoder().decode(data))[0] === 'input') this.sent++
  }
  flush() {
    for (const data of this.queue.splice(0)) this.onmessage({ data })
  }
  event(event) {
    this.onmessage({ data: JSON.stringify({ event, value: 'UDP' }) })
  }
}
for (let i = 0; i < 2; i++)
  clients.push(await createClient(i, 2, 'localhost', hosted, new Map(), Pipe))
const [a, b] = clients
const input = (i, n, feign, gear, flight) => {
  const f = n - 120
  const keys = [0, 0, 0, 0, 1, '', '']
  if (f < 0) return keys
  if (flight) {
    if (f === 2) keys[6] = 'jump'
    if (f >= 2 && f < 14) keys[4] |= 4
    for (let j = 0; j < 5; j++) {
      const at = f - 30 - j * 60
      if (i) {
        if (at === 0) keys[6] = 'jump'
        continue
      }
      const dash = j % 2 ? '!DD' : '!AA'
      if (at >= (j ? -3 : 0) && at < 41) keys[4] |= 4
      if (j && at === -3) keys[6] = 'jump'
      if (!at) keys[6] = j ? dash : 'jump' + dash
    }
    return keys
  }
  if (gear) {
    if (f === 4) keys[6] = 'drop'
    if (f === 90) keys[6] = i ? '!AA' : '!DD'
    if (f === 102) keys[6] = '!'
    return keys
  }
  if (feign) {
    if (f === 2) keys[6] = 'feign'
    if (f === 87) keys[1] = i ? -10000 : 10000
    return keys
  }
  if (f < 25) keys[1] = 10000
  if (i === 0) {
    if (f === 34) keys[6] = 'ult'
    if (f === 229) keys[6] = 'jump'
    if (f >= 229 && f < 239) keys[4] |= 4
    if (f === 245 || f === 340 || f === 380) keys[6] = '!'
    if (f === 412) keys[6] = 'switch'
    if (f === 170) keys[6] = 'jump!'
  } else {
    if (f >= 36 && f < 64) keys[4] |= 2
    if (f === 71 || f === 146 || f === 215 || f === 300) keys[6] = '!'
    if (f === 103) keys[5] = 'A'
    if (f === 224) keys[6] = '!AD'
  }
  if (f >= 140 && f < 170) keys[0] = i ? 10000 : -10000
  if (f >= 260 && f < 300) keys[1] = 10000
  if (f >= 362 && f < 380) keys[4] |= 2
  return keys
}
let total = 0,
  replays = 0,
  packets = 0
for (let round = 0; round <= 12; round++) {
  // Add one delayed Alt / directional roll trial after the nine weapon trials.
  const feign = round === 9
  const gear = round === 10
  const flight = round === 11
  const escape = round === 12
  const wi = escape ? 1 : flight ? 8 : gear ? 7 : feign ? 4 : round
  sockets = []
  for (const [i, c] of clients.entries()) {
    c.el('online').onclick()
    c.el('roomWeapon').oninput({ target: { value: wi } })
    if (gear) c.el('roomSpare').oninput({ target: { value: i ? 2 : 4 } })
    c.el('privateRoom').onclick()
    if (i) c.el('roomInput').value = invite
    c.el('btn' + i).onclick()
  }
  for (const s of sockets) {
    s.onopen()
    s.event('connected')
  }
  for (const s of sockets) s.flush()
  const frames = [[], []],
    count = [0, 0]
  for (const [i, c] of clients.entries()) {
    const net = c.g.net
    assert.ok(net.playing)
    c.g.a.rage = c.g.b.rage = 100
    const commit = net.commit.bind(net)
    net.commit = (n, result) => {
      if (gear && n === 138) assert.equal(result.drops.split('/').length, 2)
      if (gear && n === 196) assert.equal(result.drops, '')
      frames[i].push(Array.from(result.state, (row) => Array.from(row)))
      commit(n, result)
      if (gear && n === 196) {
        const [own, other] = i ? ['匕首', '大刀'] : ['大刀', '匕首']
        assert.equal(c.el('notice').textContent, '拾取 · ' + own + '　对手拾取 · ' + other)
      }
    }
    const next = net.next.bind(net)
    net.next = () => next(() => {
      const n = count[i]++
      if (escape) {
        const keys = [0, 0, 0, 0, 1, '', '']
        if (n >= 120 && n < 146) keys[1] = 10000
        if (n === 151 && i === 0) keys[6] = 'ult'
        if (n === 154 && i === 1) keys[6] = 'burst'
        return keys
      }
      return input(i, n, feign, gear, flight)
    })
  }
  const delayed = wi % 2
  const quick = 1 - delayed
  let pauses = 0
  for (let tick = 0; tick < 630; tick++) {
    if (tick % 13 === 0 && (tick < 145 || tick > 181) && (tick < 390 || tick > 420))
      sockets[delayed].flush()
    if (!clients[delayed].g.net) throw Error(clients[delayed].el('reason').textContent)
    clients[delayed].g.tick()
    sockets[quick].flush()
    if (!clients[quick].g.net) throw Error(clients[quick].el('reason').textContent)
    clients[quick].g.tick()
    if (clients[delayed].g.net?.frame !== tick + 1) pauses++
  }
  assert.equal(pauses, 0)
  for (const s of sockets) {
    if (hosted) assert.equal(s.sent, 630, 'one input per new frame including held and idle frames')
    else assert.ok(s.sent >= 210 && s.sent < 630)
  }
  assert.equal(clients[quick].g.net.corrections, 0)
  const n = Math.min(...frames.map((x) => x.length))
  assert.ok(n >= 615)
  if (escape) {
    assert.ok(frames[0].some(([x]) => x[0] === 293))
    assert.ok(frames[0].some(([x, y]) => y[0] === 367 && x[0] >= 103 && x[0] <= 106))
    // The spear spin can drain rage before F. Measure from the last
    // confirmed pre-escape frame, not from the round's starting value.
    const at = frames[0].findIndex(([, y]) => y[0] === 367)
    const remaining = frames[0][at-1][1][3] - 60
    assert.equal(frames[0][at][1][3], remaining)
    assert.equal(b.g.a.rage, remaining)
    assert.equal(a.g.b.rage, remaining)
  }
  if (flight) {
    assert.ok(Math.max(...frames[0].map(([host]) => host[6])) > 240)
    assert.ok(Math.max(...frames[0].map(([, guest]) => guest[6])) < 72)
    assert.equal(frames[0].at(-1)[0][6], 0)
  }
  if (gear) {
    assert.ok(frames[0].some(([x, y]) => x[9] === 2 && y[9] === 4 && x[1] === 7 && y[1] === 7))
    assert.ok(frames[0].some(([x, y]) => x[0] === 413 && y[0] === 412 && x[1] === 2 && y[1] === 4))
    assert.ok(frames[0].some(([x, y]) => x[0] === 295 && y[0] === 248))
  }
  if (feign) {
    assert.ok(frames[0].some(([x, y]) => x[0] === 117 && y[0] === 117))
    assert.ok(frames[0].some(([x, y]) => x[0] === 176 && y[0] === 179))
  }
  for (let j = 0; j < n; j++)
    assert.deepEqual(frames[0][j], frames[1][j], 'weapon ' + wi + ' frame ' + (j + 1))
  const net = clients[delayed].g.net
  assert.ok(net.corrections > 0)
  total += n
  packets += sockets[0].sent + sockets[1].sent
  replays += net.timeline.replayed
  if (wi === 2) {
    // Losing a connection must stop speculation. Do not sample and queue
    // attacks indefinitely, and recover when the withheld batch arrives.
    for (let j = 0; j < 120; j++) clients[delayed].g.tick()
    assert.equal(net.frame - net.confirmed, 96)
    assert.equal(count[delayed], net.frame)
    if (hosted) assert.equal(sockets[delayed].sent, net.frame)
    const at = net.frame
    sockets[delayed].flush()
    clients[delayed].g.tick()
    assert.ok(net.frame > at)
  }
  for (const c of clients) {
    c.press('Escape')
    c.press('Escape')
    assert.equal(c.g.mode, 'home')
  }
}
console.log({ matched: total, replayed: replays, packets })
// The hidden browser receives no animation callbacks. Inbound messages
// keep the fight moving without generating input on the player's behalf.
sockets = []
for (const [i, c] of clients.entries()) {
  c.el('online').onclick()
  c.el('roomWeapon').oninput({ target: { value: 2 } })
  c.el('privateRoom').onclick()
  if (i) c.el('roomInput').value = invite
  c.el('btn' + i).onclick()
}
for (const s of sockets) {
  s.onopen()
  s.event('connected')
}
for (const s of sockets) s.flush()
a.g.b.hp = b.g.a.hp = 1
Object.defineProperty(a.document, 'hidden', { configurable: true, value: true })
a.document.dispatchEvent(new a.window.Event('visibilitychange'))
for (let i = 0; i < 24; i++) {
  b.g.tick()
  if (i % 3 === 0) await new Promise((r) => setTimeout(r, 55))
  sockets[0].flush()
  sockets[1].flush()
}
assert.ok(a.g.net.frame >= 21)
assert.equal(b.g.net.frame, 24)
Object.defineProperty(a.document, 'hidden', { configurable: true, value: false })
a.document.dispatchEvent(new a.window.Event('visibilitychange'))
while (a.g.net.frame < b.g.net.frame) a.g.tick()
for (let i = 24; i < 345; i++) {
  if (i === 130) a.key('KeyW')
  if (i === 156) a.key('KeyW', false)
  if (i === 161) a.press('KeyJ')
  if (a.g.mode === 'play') a.g.tick()
  if (i % 12 === 0) sockets[1].flush()
  if (b.g.mode === 'play') b.g.tick()
  sockets[0].flush()
  for (const c of clients) if (c.el('reason')) throw Error(c.el('reason').textContent)
}
for (const c of clients) {
  assert.equal(c.g.mode, 'play')
  assert.equal(c.g.panel, '')
  assert.ok(c.g.net.playing)
}
assert.equal(a.el('notice').textContent, '胜')
assert.equal(b.el('notice').textContent, '败')
assert.equal(b.g.a.hp, 200)
assert.ok(b.g.a.p.length() > 300)
assert.deepEqual([...a.g.b.p.toArray()], [...b.g.a.p.toArray()])
const old = b.g.a.p.clone()
for (let i = 0; i < 180; i++) {
  if (i === 1) b.press('KeyE')
  if (i === 45) b.press('KeyK')
  if (i === 65) b.press('KeyG')
  if (i === 87) b.press('KeyO')
  if (i === 113) a.press('KeyO')
  if (i === 145) a.press('KeyJ')
  a.g.tick()
  b.g.tick()
  if (i % 11 === 0) sockets[0].flush()
  sockets[1].flush()
  for (const c of clients) if (c.el('reason')) throw Error(c.el('reason').textContent)
}
assert.ok(b.g.a.p.distanceTo(old) > 200)
assert.equal(b.g.a.spare, -1)
assert.equal(a.g.b.spare, -1)
assert.equal(a.g.b.wi, b.g.a.wi)
assert.deepEqual([...a.g.b.p.toArray()], [...b.g.a.p.toArray()])
assert.equal(a.el('notice').textContent, '败')
assert.equal(b.el('notice').textContent, '胜')
console.log('Background socket, continuous KOs, weapon slots and respawns passed')
