import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createClient } from './game-client.mjs'

// Two DOM clients communicate through the native Tox DHT.
const spear = process.argv.includes('--spear')
const added = process.argv.includes('--added')
const frameCount = spear ? 525 : 430
const port = process.env.TEST_TOX_PORT || '15297'
const hosted = process.argv.includes('--hosted')
const host = hosted ? 'sbtool.cn' : '127.0.0.1:' + port
const origin = (hosted ? 'https://' : 'http://') + host
const binary = process.platform === 'win32' ? 'meteor-tox.exe' : 'meteor-tox'
const manual = process.argv.includes('--private')
const extra = process.argv.includes('--directory')
const directory = extra
  ? spawn(resolve(binary), ['-local', '-port', '15298'], { stdio: 'inherit' })
  : null
const server =
  hosted || process.env.TEST_TOX_PORT
    ? null
    : spawn(
        resolve(binary),
        [
          '-local',
          '-port',
          port,
          ...(extra ? ['-directory', 'ws://127.0.0.1:15298/directory'] : []),
        ],
        { stdio: 'inherit' },
      )
const wait = async (fn, ms = 5000) => {
  const until = Date.now() + ms
  while (!(await fn())) {
    if (Date.now() > until) throw Error('timeout: ' + String(fn))
    await sleep(25)
  }
}
const roomsURL = origin + (hosted ? '/liuxing/rooms' : '/rooms')
const list = async () => {
  const res = await fetch(roomsURL)
  assert.equal(res.status, 200)
  assert.ok(res.headers.get('cache-control').includes('no-store'))
  const data = await res.json()
  assert.ok(Array.isArray(data.rooms))
  for (const r of data.rooms)
    assert.deepEqual(Object.keys(r).sort(), ['id', 'name', 'seconds', 'version'])
  return data.rooms
}
let a, b
try {
  if (hosted) {
    assert.equal((await fetch(origin + '/liuxing', { method: 'HEAD' })).status, 200)
    assert.equal((await fetch(origin + '/liuxing/bridge')).status, 403)
  } else {
    await wait(async () => {
      try {
        return (await (await fetch(origin + '/ready')).text()) === 'meteor-tox-1'
      } catch {
        return false
      }
    })
    assert.equal((await fetch(origin + '/net/go.mod')).status, 404)
    assert.ok((await (await fetch(origin + '/')).text()).includes('name="meteor-tox"'))
  }
  a = await createClient(0, spear ? 1 : 2, host, hosted)
  b = await createClient(spear ? 17 : 1, added ? 8 : 1, host, hosted)
  // The guest's first async request needs an explicit user gesture.
  const capture = b.canvas.requestPointerLock
  b.canvas.requestPointerLock = () => Promise.reject(new Error('no user activation'))
  a.el('online').onclick()
  b.el('online').onclick()
  const name = hosted ? '四方阵测试 ' + Date.now().toString().slice(-6) : '竹影 <img src=x> ' + port
  let publicId
  if (manual) {
    a.el('privateRoom').onclick()
    b.el('privateRoom').onclick()
    b.el('roomInput').value = 'bad'
    b.el('btn1').onclick()
    assert.ok(!b.g.net && b.el('roomHint').textContent.includes('MJ1-'))
    a.el('seconds').oninput({ target: { value: 60 } })
    a.el('btn0').onclick()
    await wait(() => a.el('roomCode')?.value)
    const code = a.el('roomCode').value
    assert.match(code, /^MJ1-[a-zA-Z0-9_-]{67}$/)
    if (!hosted) assert.equal((await list()).length, 0)
    b.el('roomInput').value = code
    b.el('btn1').onclick()
  } else {
    if (!hosted) {
      b.el('btn1').onclick()
      await wait(() => b.el('roomHint')?.textContent.includes('暂无'))
      b.press('Escape')
      a.el('btn0').onclick()
      a.el('roomName').value = '  '
      a.el('btn0').onclick()
      assert.ok(!a.g.net && a.el('roomHint').textContent.includes('24'))
      a.el('roomName').value = '解散测试'
      a.el('btn0').onclick()
      await wait(async () => (await list()).length === 1)
      a.el('btn0').onclick()
      await wait(async () => (await list()).length === 0)
    }
    a.el('btn0').onclick()
    a.el('roomName').value = name
    a.el('seconds').oninput({ target: { value: 60 } })
    a.el('btn0').onclick()
    assert.ok(!a.el('roomCode'))
    assert.equal(a.el('currentRoom').textContent, name)
    await wait(async () => (await list()).some((r) => r.name === name), 15000)
    const entry = (await list()).find((r) => r.name === name)
    assert.equal(entry.seconds, 60)
    assert.match(entry.version, /^907-duel-/)
    publicId = entry.id
    b.el('btn1').onclick()
    const row = () =>
      Array.from(b.document.querySelectorAll('.room-entry')).find(
        (el) => el.querySelector('strong').textContent === name,
      )
    await wait(() => row(), 10000)
    assert.ok(!row().disabled && !row().querySelector('img'))
    assert.ok(!b.el('roomList').textContent.includes('MJ1-'))
    row().onclick()
  }
  await wait(() => {
    for (const c of [a, b]) if (c.el('reason')) throw Error(c.el('reason').textContent)
    return a.g.net?.playing && b.g.net?.playing
  }, 75000)
  if (publicId) assert.ok(!(await list()).some((r) => r.id === publicId))
  if (added) assert.equal(a.g.b.wi, 8)
  console.log('Both clients joined', a.g.net.link, b.g.net.link)
  assert.ok(a.document.pointerLockElement === a.canvas)
  b.g.hud()
  assert.match(b.el('help').textContent, /点击画面固定鼠标/)
  b.canvas.requestPointerLock = capture
  b.canvas.dispatchEvent(
    Object.assign(new b.window.Event('mousedown', { bubbles: true }), { button: 0 }),
  )
  assert.ok(b.document.pointerLockElement === b.canvas)
  assert.equal(a.g.time, 60)
  assert.equal(b.g.time, 60)
  assert.equal(a.g.a.wi, b.g.b.wi)
  assert.equal(a.g.b.wi, b.g.a.wi)
  assert.equal(a.g.a.actor, b.g.b.actor)
  assert.equal(a.g.b.actor, b.g.a.actor)
  assert.ok(b.g.a.p.y > a.g.a.p.y)
  // The spear fixture starts with a full host meter on both clients.
  // All subsequent inputs go through the two actual Tox peers.
  if (spear) a.g.a.rage = b.g.b.rage = 100
  const phases = new Set()
  const kickPath = []
  const snapshots = [new Map(), new Map()]
  // Sample keys against the input number. Simulation ticks may stall while
  // waiting for the peer, but the local input queue continues to fill.
  for (const [i, c] of [a, b].entries()) {
    const net = c.g.net
    const next = net.next.bind(net)
    net.next = (sample) =>
      next(() => {
        const n = net.frame + net.local.length
        if (!i && n === 136) c.key('KeyW')
        if (!i && n === 163) c.key('KeyW', false)
        if (!i && n === 167) c.press('KeyS')
        if (!i && n === 170) c.press('KeyW')
        if (spear) {
          if (!i && n === 173) c.press('KeyW')
          if (!i && n === 176) c.press('KeyJ')
        } else {
          if (!i && n === 172) c.press('KeyJ')
          if (i && n === 310) c.press('KeyJ')
          if (i && n === 370) c.press('KeyE')
          if (!i && n === 387) c.key('KeyD')
          if (!i && n === 393) c.press('Space')
          if (!i && n === 402) {
            c.key('KeyD', false)
            c.press('KeyJ')
          }
        }

        return sample()
      })
  }
  let checks = 0,
    didHit = false
  const started = Date.now()
  const until = started + (hosted ? 65000 : 31000)
  while (Math.min(a.g.net?.frame || 0, b.g.net?.frame || 0) < frameCount) {
    if (!a.g.net || !b.g.net || Date.now() > until)
      throw Error(
        'match interrupted ' +
          [a, b].map(({ g, el }) => [g.net?.frame, g.panel, el('reason')?.textContent]),
      )
    for (const [i, c] of [a, b].entries()) {
      const n = c.g.net.frame
      c.turn()
      if (!c.g.net || c.g.net.frame === n) continue
      const list = i ? [c.g.b, c.g.a] : [c.g.a, c.g.b]
      if (!i && list[0].id === 338 && list[0].jump > 0) kickPath.push(list[0].p.clone())
      if (spear && list[0].castingSpear) {
        phases.add(list[0].id)
        assert.equal(list[0].rage, 0)
      }
      if (list[0].id === 305 && list[1].hp < 200) didHit = true
      const state = list.map((f) => [f.id, f.wi, f.hpUnits, f.rage, f.p.x, f.p.y, f.jump, f.face])
      snapshots[i].set(n, state)
      const other = snapshots[1 - i].get(n)
      if (other) {
        assert.deepEqual(state, other)
        checks++
      }
    }
    await sleep(16)
  }
  if (hosted) console.log('Simulation time (ms)', Date.now() - started)
  assert.ok(checks >= frameCount)
  if (spear) {
    assert.deepEqual([...phases], [293, 294])
    assert.deepEqual([a.g.a.strikes, b.g.a.hpUnits, b.g.a.rage], [5, 1495, 64])
  } else {
    assert.ok(didHit, 'guest must take damage from SW')
    assert.ok(b.g.a.rage > 0)
    assert.equal(b.g.a.wi, added ? 0 : 2)
    assert.ok(kickPath.length > 10 && kickPath[0].distanceTo(kickPath[10]) > 5, 'moving air kick')
  }
  console.log(checks, 'matched frames, guest HP', b.g.a.hp, 'rage', b.g.a.rage)
  for (const client of [a, b]) assert.ok(client.document.pointerLockElement === client.canvas)
  if (spear) a.press('Escape')
  else a.pointer(null) // Browser consumed Escape before keydown.
  assert.ok(!a.document.pointerLockElement && a.g.net?.playing)
  assert.match(a.el('notice').textContent, /再按一次 Esc/)
  a.press('Escape')
  await wait(() => !b.g.net)
  assert.ok(b.el('reason').textContent.includes('离开'))
  assert.equal(a.g.mode, 'home')
  b.el('btn1').onclick()
  b.el('train').onclick()
  assert.equal(b.g.mode, 'play')
  assert.equal(b.g.a.hp, 200)
  console.log('Exit notification and return to training passed')
} finally {
  a?.g.leaveRoom()
  b?.g.leaveRoom()
  server?.kill()
  directory?.kill()
}
