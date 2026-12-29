import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createClient } from './game-client.mjs'

// Two DOM clients communicate through the specified match service.
const spear = process.argv.includes('--spear')
const added = process.argv.includes('--added')
const costumes = process.argv.includes('--costumes')
const frameCount = spear ? 525 : 430
const port = process.env.TEST_TOX_PORT || '15297'
const hosted = process.argv.includes('--hosted')
const rootSite = process.argv.includes('--root-site')
const host = hosted ? (rootSite ? 'lxmeng.top' : 'sbtool.cn') : '127.0.0.1:' + port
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
    assert.deepEqual(Object.keys(r).sort(), ['id', 'name', 'player', 'seconds', 'version'])
  return data.rooms
}
let a, b
try {
  if (hosted) {
    assert.equal((await fetch(origin + (rootSite ? '/' : '/liuxing'), { method: 'HEAD' })).status, 200)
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
  a = await createClient(costumes ? 21 : 0, spear ? 1 : 2, host, hosted)
  b = await createClient(costumes ? 20 : spear ? 17 : 1, added ? 8 : 1, host, hosted)
  // The guest's first async request needs an explicit user gesture.
  const capture = b.canvas.requestPointerLock
  b.canvas.requestPointerLock = () => Promise.reject(new Error('no user activation'))
  const seconds = spear ? 3600 : 1800
  function identify(c, name) {
    c.el('config').onclick()
    c.el('playerName').value = name
    if (c === a) {
      c.el('tab1').onclick()
      c.el('bindKeyW').onclick()
      c.press('KeyX')
      c.el('bindKeyJ').onclick()
      c.press('KeyC')
    }
    c.el('btn0').onclick()
  }
  identify(a, '长风')
  identify(b, '邀月<剑>')
  async function practice() {
    await wait(() => a.g.mode === 'play' && !a.g.net.playing, 15000)
    assert.ok(!a.el('roomBanner').hidden && a.el('foe').hidden)
    assert.equal(a.g.a.rage, 100)
    const pos = a.g.a.p.clone()
    a.key('KeyX')
    for (let i = 0; i < 30; i++) a.turn()
    a.key('KeyX', false)
    assert.ok(pos.distanceTo(a.g.a.p) > 5)
    a.press('KeyC')
    a.turn()
    assert.equal(a.g.a.state, 'attack')
    assert.equal(a.el('clock').textContent, '∞修炼')
    assert.equal(a.g.time, seconds)
    a.press('KeyV')
    assert.ok(!a.el('foe').hidden)
    a.press('KeyV')
    assert.ok(a.el('foe').hidden)
    a.g.a.hpUnits = 700
  }
  a.el('online').onclick()
  b.el('online').onclick()
  const name = hosted ? '四方阵测试 ' + Date.now().toString().slice(-6) : '竹影 <img src=x> ' + port
  let publicId
  if (manual) {
    a.el('privateRoom').onclick()
    b.el('privateRoom').onclick()
    b.el('roomInput').value = 'bad'
    b.el('btn1').onclick()
    assert.ok(!b.g.net && b.el('roomHint').textContent.includes(hosted ? 'MW1-' : 'MJ1-'))
    a.el('seconds').oninput({ target: { value: seconds } })
    a.el('btn0').onclick()
    await practice()
    a.press('Escape')
    assert.ok(a.el('roomCode')?.value)
    const code = a.el('roomCode').value
    assert.match(code, hosted ? /^MW1-[a-f0-9]{32}$/ : /^MJ1-[a-zA-Z0-9_-]{67}$/)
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
      await wait(() => a.g.mode === 'play')
      a.pointer(null)
      a.el('btn1').onclick()
      await wait(async () => (await list()).length === 0)
    }
    a.el('btn0').onclick()
    a.el('roomName').value = name
    a.el('seconds').oninput({ target: { value: seconds } })
    a.el('btn0').onclick()
    assert.ok(!a.el('roomCode'))
    assert.equal(a.el('currentRoom').textContent, name)
    await wait(async () => (await list()).some((r) => r.name === name), 15000)
    const entry = (await list()).find((r) => r.name === name)
    assert.equal(entry.seconds, seconds)
    assert.equal(entry.player, '长风')
    await practice()
    const old = process.env.METEOR_EDITION === '1.07'
    assert.equal(entry.version, old ? '107-duel-33' : '907-duel-36')
    if (!hosted) {
      const other = await createClient(0, 2, host, hosted)
      other.el(old ? 'edition907' : 'edition107').onclick()
      other.el('online').onclick()
      other.el('btn1').onclick()
      await wait(() => other.document.querySelector('.room-entry'))
      const incompatible = other.document.querySelector('.room-entry')
      assert.ok(incompatible.disabled && incompatible.textContent.includes('版本不同'))
      other.press('Escape')
    }
    publicId = entry.id
    b.el('btn1').onclick()
    const row = () =>
      Array.from(b.document.querySelectorAll('.room-entry')).find(
        (el) => el.querySelector('strong').textContent === name,
      )
    await wait(() => row(), 10000)
    assert.ok(!row().disabled && !row().querySelector('img'))
    assert.ok(!b.el('roomList').textContent.includes(hosted ? 'MW1-' : 'MJ1-'))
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
  assert.equal(a.el('clock').textContent.slice(0, 5), spear ? '60:00' : '30:00')
  assert.equal(a.g.time, seconds)
  assert.equal(b.g.time, seconds)
  assert.equal(a.g.a.rage, 0)
  assert.equal(a.g.a.hp, 200)
  assert.ok(a.el('roomBanner').hidden && !a.el('foe').hidden)
  assert.equal(a.el('notice').textContent, '邀月<剑> 加入了房间')
  assert.equal(b.el('notice').textContent, '已加入 长风 的房间')
  assert.equal(a.el('foe').querySelector('b').textContent, '邀月<剑>')
  assert.equal(b.el('foe').querySelector('b').textContent, '长风')
  assert.equal(a.g.a.wi, b.g.b.wi)
  assert.equal(a.g.a.spare, b.g.b.spare)
  assert.equal(b.g.a.spare, a.g.b.spare)
  const reserve = b.g.a.spare
  assert.equal(a.g.b.wi, b.g.a.wi)
  assert.equal(a.g.a.actor, b.g.b.actor)
  assert.equal(a.g.b.actor, b.g.a.actor)
  if (costumes) {
    assert.equal(b.g.b.actor, 21)
    assert.equal(a.g.b.actor, 20)
    assert.equal(b.g.b.rig.costume.geometry.groups.length, 4)
    assert.equal(a.g.b.rig.costume.geometry.groups.length, 0)
  }
  assert.ok(b.g.a.p.y > a.g.a.p.y)
  // The spear fixture starts with a full host meter on both clients.
  // All subsequent inputs go through the actual network transport.
  if (spear) a.g.a.rage = b.g.b.rage = 100
  const phases = new Set()
  const kickPath = []
  const snapshots = [new Map(), new Map()]
  // Sample exactly once per new frame, compare only confirmed results.
  let checks = 0,
    didHit = false
  for (const [i, c] of [a, b].entries()) {
    const net = c.g.net
    const commit = net.commit.bind(net)
    net.commit = (n, result) => {
      const state = Array.from(result.state, (row) => Array.from(row))
      const [first, second] = state
      if (!i && first[0] === 338 && first[6] > 0) kickPath.push(first.slice(4, 7))
      if (spear && [293, 294].includes(first[0])) {
        phases.add(first[0])
        assert.equal(first[3], 0)
      }
      if (first[0] === 305 && second[2] < 2000) didHit = true
      const other = snapshots[1 - i].get(n)
      if (other) {
        assert.deepEqual(state, other, 'confirmed frame ' + n)
        checks++
      }
      snapshots[i].set(n, state)
      commit(n, result)
    }
    const next = net.next.bind(net)
    net.next = (sample) =>
      next(() => {
        const n = net.frame
        if (!i && n === 136) c.key('KeyX')
        if (!i && n === 163) c.key('KeyX', false)
        if (!i && n === 167) c.press('KeyS')
        if (!i && n === 170) c.press('KeyX')
        if (spear) {
          if (!i && n === 173) c.press('KeyX')
          if (!i && n === 176) c.press('KeyC')
        } else {
          if (!i && n === 172) c.press('KeyC')
          if (i && n === 310) c.press('KeyJ')
          if (i && n === 370) c.press('KeyE')
          if (!i && n === 387) c.key('KeyD')
          if (!i && n === 393) c.press('Space')
          if (!i && n === 402) {
            c.key('KeyD', false)
            c.press('KeyC')
          }
        }

        return sample()
      })
  }
  const started = Date.now()
  const until = started + (hosted ? 65000 : 31000)
  while (Math.min(a.g.net?.confirmed || 0, b.g.net?.confirmed || 0) < frameCount) {
    if (!a.g.net || !b.g.net || Date.now() > until)
      throw Error(
        'match interrupted ' +
          [a, b].map(({ g, el }) => [g.net?.frame, g.panel, el('reason')?.textContent]),
      )
    a.turn()
    b.turn()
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
    assert.equal(b.g.a.wi, reserve)
    assert.ok(
      kickPath.length > 10 && Math.hypot(...kickPath[0].map((v, i) => v - kickPath[10][i])) > 5,
      'moving air kick',
    )
  }
  console.log(
    [a, b].map((c) => [
      c.g.net.frame,
      c.g.net.confirmed,
      c.g.net.corrections,
      c.g.net.timeline.replayed,
    ]),
  )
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
