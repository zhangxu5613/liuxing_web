import { duel, idle, V, scene } from './harness.mjs'
import assert from 'node:assert/strict'
// Independent keyboard runs: no preloaded attack or hit poses, no mid-fight
// relocation. Camera angles and jump timing are controlled test conditions.
import { press, owner, keysFor } from './inputs.mjs'
function runCase(src, d, tilt, axis, pre = 26) {
  const w = owner(src),
    { a, b, step, end } = duel(0, w, d)
  const jump = src === 283,
    tgt = jump ? 290 : 309
  a.rage = 100
  const h = []
  let n = 0,
    linked = 0
  a.locked = false
  b.face = (tilt * Math.PI) / 180
  b.sync(true)
  a.emit = (kind, e) => {
    if (kind === 'hit')
      h.push([a.id, e.previousPose, b.id, Math.round(e.amount * 10), n, Math.round(a.p.distanceTo(b.p))])
  }
  const tick = (cmd) => {
    const aim = a.locked ? Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y) : (axis * Math.PI) / 180
    step(cmd, b.prone ? { ...idle, command: 'light' } : idle, false, aim)
    if (a.id === tgt && !linked) linked = n
  }
  if (jump) {
    tick('jump')
    for (let i = 0; i < pre; i++) tick('')
  }
  tick(press(w, keysFor(w, src), 0, jump))
  for (n = 1; n < 230 && a.state === 'attack'; n++) {
    const dest = a.id === 282 ? 283 : tgt
    if (a.id === src && a.linkWindow) a.locked = true
    const cmd =
      a.id !== tgt && a.linkWindow && !a.link ? press(w, keysFor(w, dest), a.id, !!a.jumps) : ''
    tick(cmd)
    if (linked && n - linked > 80) break
  }
  end()
  return h
}

function play(d, go, jump) {
  const { a, b, step, end } = duel(0, 1, d)
  a.rage = 100
  let t = 0,
    tf = 0
  const h = []
  a.emit = (kind, e) => {
    if (kind === 'hit')
      h.push([
        a.id,
        e.previousPose,
        b.id,
        Math.round(e.amount * 10),
        t,
        Math.round(a.p.distanceTo(b.p)),
        Math.round(b.jump),
      ])
  }
  for (; t < 164; t++) {
    const cmd = !t
      ? 'light'
      : !a.link && a.linkWindow && a.id === 279
        ? press(1, 'WWW', 279)
        : !a.link && a.linkWindow && a.id === 571 && a.time > 0.91
          ? press(1, 'W', 571)
          : ''
    const enemy =
      t >= go && !h.length
        ? { command: t === jump ? 'jump' : '', move: new V(0, -1, 0), aim: Math.PI }
        : b.prone && t >= 105
          ? { ...idle, command: 'light' }
          : idle
    step(cmd, enemy, false, Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y))
    if (a.id === 285 && !tf) tf = t
    if (t > 30 && h.length && h[0][0] !== 571) break
    if (tf && t - tf > 37) break
  }
  end()
  return h
}

// 301 has TargetValue 1.0. The old 120 degree example only hit
// because the victim had already stood up. Keep that negative control.
// rec107-001 at 511.511 uses a -45 degree relative bearing (field.mjs).
const stillDown = runCase(301, 36, 120, -5)
assert.deepEqual(
  stillDown.map((h) => h[0]),
  [301],
)
const results = [runCase(301, 36, 135, -5), runCase(283, 19, 165, -100), play(130, 40, 52)]
console.log(JSON.stringify(results))
assert.deepEqual(
  results.map((row) => row.map(([id, , response, amount]) => [id, response, amount])),
  [
    [
      [301, 106, 147],
      [309, 99, 76],
    ],
    [
      [283, 97, 83],
      [290, 97, 89],
    ],
    [
      [571, 103, 272],
      [285, 100, 60],
    ],
  ],
)
assert.equal(results[0][1][1], 113)
assert.equal(results[2][0][1], 151)
assert.ok(results[2][0][6] > 0)
assert.equal(scene.children.length, 0)
