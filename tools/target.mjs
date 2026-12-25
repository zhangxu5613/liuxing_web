import assert from 'node:assert/strict'
import { createClient } from './game-client.mjs'

const { g, key, el, press, canvas, window, pointer } = await createClient(0, 2)
canvas.requestPointerLock = () => pointer(canvas)
el('train').onclick()
const run = (n) => {
  for (let i = 0; i < n; i++) {
    g.tick()
    g.view(1 / 60)
  }
}
const spawn = (d, angle = 0) => {
  press('KeyT')
  g.b.reset(g.a.p.x + Math.sin(angle) * d, g.a.p.y + Math.cos(angle) * d, Math.PI + angle)
  g.view(0, true)
}
const mouse = () =>
  canvas.dispatchEvent(
    Object.assign(new window.Event('mousemove', { bubbles: true }), {
      movementX: 70,
      movementY: 70,
    }),
  )
const gap = () => Math.hypot(g.b.p.x - g.a.p.x, g.b.p.y - g.a.p.y)
const bearing = () => Math.atan2(g.b.p.x - g.a.p.x, g.b.p.y - g.a.p.y)
const screen = (f) => {
  const p = f.p.clone()
  p.z += 20 + f.jump
  return p.project(g.eye)
}
// Q on a single opponent, checked on both sides of each measured bound.
for (const [d, degrees, ok] of [
  [188, 0, true],
  [206, 0, false],
  [65, 85, true],
  [57, 97, false],
]) {
  spawn(d, (degrees * Math.PI) / 180)
  press('KeyQ')
  assert.equal(g.isLocked, ok)
}
spawn(43)
const x = g.a.p.x
key('KeyD')
run(30)
key('KeyD', false)
assert.ok(g.a.p.x - x > 12 && Math.abs(g.a.face) < 0.01)
press('KeyQ')
run(80)
const prior = g.camera
const distance = gap()
mouse()
g.view(0)
assert.deepEqual(g.camera, prior)
key('KeyA')
run(45)
key('KeyA', false)
assert.ok(Math.abs(gap() - distance) < 2)
assert.ok(Math.abs(g.control().moveYaw - bearing()) < 1e-4)
press('KeyQ')
assert.ok(Math.abs(g.control().aim - bearing()) < 1e-4)
mouse()
assert.ok(Math.abs(g.control().aim - bearing()) > 0.05)
spawn(54)
press('KeyJ')
run(5)
assert.equal(g.isLocked, true, 'acquire on a frontal swing before damage')
assert.equal(g.b.hp, g.b.maxHp)
spawn(65, Math.PI)
press('KeyJ')
run(96)
assert.equal(g.isLocked, false, 'miss facing away')
spawn(188)
press('KeyQ')
g.b.reset(g.a.p.x, g.a.p.y + 232, Math.PI)
run(1)
assert.equal(g.isLocked, true)
g.b.reset(g.a.p.x, g.a.p.y + 250, Math.PI)
run(1)
assert.equal(g.isLocked, false)
for (const d of [24, 43, 65, 96, 160, 188]) {
  spawn(d)
  press('KeyQ')
  run(90)
  const a = screen(g.a),
    b = screen(g.b)
  assert.ok([a, b].every((p) => Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.9 && p.z < 1))
  assert.ok(a.x > b.x + 0.15, 'both bodies in view ' + d)
  if (d === 24) {
    press('Space')
    run(19)
    assert.ok(screen(g.a).y > screen(g.b).y)
    assert.ok(g.isLocked)
  }
}
console.log(
  '9.07 target acquisition, direction, release, two-body framing, sidestep and jump passed',
)
// With the camera behind the near rim, keep both characters in view
// by raising the shot. On return to open ground undo the tilt.
spawn(36)
press('KeyQ')
run(45)
const center = g.camera[1]
const px = g.a.p.x,
  py = g.a.p.y
let near = false
for (let d = 300; d < 600; d += 8) {
  g.a.reset(px - d, py, 0)
  g.b.reset(px - d, py + 36, Math.PI)
  if (!Number.isFinite(g.a.p.z) || !Number.isFinite(g.b.p.z)) break
  g.view(0, true)
  if (g.camera[1] > 1) {
    near = true
    for (const f of [g.a, g.b]) {
      const p = screen(f)
      assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1)
    }
    break
  }
}
assert.ok(near)
g.a.reset(px, py, 0)
g.b.reset(px, py + 36, Math.PI)
run(48)
assert.ok(Math.abs(center - g.camera[1]) < 0.001)
console.log('Camera clears the rim and returns to the normal pitch')
// Start in free view and under lock. In the VM a 279 hit by the NPC
// left the selection unchanged. 291 knocked the locked player down,
// then the player stood up facing the same target.
el('flash').animate = () => {}
for (const [id, locked] of [
  [279, false],
  [279, true],
  [291, true],
]) {
  spawn(36)
  if (locked) press('KeyQ')
  const think = g.b.ai.bind(g.b)
  let sent = false,
    down = false,
    hit = false
  g.b.ai = (...args) => {
    const result = think(...args)
    if (!sent) {
      result.command = '@' + id
      sent = true
    }
    return result
  }
  const initial = g.a.hp
  for (let f = 0; f < 280; f++) {
    run(1)
    if (g.a.hp < initial) hit = true
    if (g.a.prone && !down) down = f
    if (down && f === down + 26) key('KeyW')
    if (down && f === down + 33) key('KeyW', false)
    assert.equal(g.isLocked, locked, 'target selection on hit ' + id)
    if (hit && g.a.free) break
  }
  assert.ok(hit && g.a.free, 'hit and recovered ' + id)
  if (id === 291) assert.ok(down)
}
console.log('Free and locked hit reactions, knockdown and recovery passed')

// Release offset decays in seconds. The cursor delta itself is never
// filtered, even if Chrome coalesces several mouse events into one.
const turnMouse = (movementX) =>
  canvas.dispatchEvent(
    Object.assign(new window.Event('mousemove', { bubbles: true }), { movementX, movementY: 0 }),
  )
function releaseAt(hz, pieces) {
  spawn(36)
  press('KeyQ')
  run(90)
  const before = g.camera[0]
  press('KeyQ')
  const aim = g.control().aim
  for (let i = 0; i < pieces; i++) turnMouse(144 / pieces)
  g.view(0)
  const motion = g.control().aim - aim
  assert.ok(Math.abs(motion) > 0.1)
  assert.ok(Math.abs(g.camera[0] - before - motion) < 0.001)
  for (let i = 0; i < hz * 0.3; i++) g.view(1 / hz)
  assert.ok(Math.abs(g.camera[0] - g.control().aim) < 0.012)
  key('KeyW')
  run(8)
  key('KeyW', false)
  assert.ok(Math.abs(screen(g.a).x) < 0.003)
  return motion
}
const single = releaseAt(30, 1)
for (const hz of [60, 120]) assert.ok(Math.abs(releaseAt(hz, 6) - single) < 1e-6)
console.log('Free camera follows coalesced mouse input during unlock at 30, 60 and 120 Hz')
