import assert from 'node:assert/strict'
import { createClient } from './game-client.mjs'
import { duel, data, selectEdition, V, idle } from './harness.mjs'

for (const edition of ['9.07', '1.07']) {
  selectEdition(edition)
  for (let actor = 0; actor < data.people.length; actor++) {
    const { a, step, end } = duel(actor, 4, 54)
    step('feign', idle, false)
    assert.equal(a.id, 117)
    assert.equal(a.clip.frames.length, (a.length + 1) * 140)
    assert.equal(a.clip.left.length, (a.length + 1) * 14)
    for (let t = 0; t < 228; t++) step('', idle, false)
    assert.equal(a.prone, true)
    assert.equal(a.f, a.length)
    step('feign', idle, false)
    assert.equal(a.id, 117)
    step('light', idle, false)
    assert.equal(a.id, 35)
    assert.equal(a.clip.frames.length, (a.length + 1) * 140)
    for (let t = 0; t < 32; t++) step('', idle, false)
    assert.equal(a.free, true)
    assert.equal(a.strikes, 0)
    end()
  }
}
selectEdition('9.07')
for (const [x, y, pose] of [
  [0, 1, 176],
  [1, 0, 177],
  [-1, 0, 178],
  [0, -1, 179],
]) {
  const { a, b, step, end } = duel(0, 4, 24)
  step('feign', idle, false)
  for (let i = 0; i < 85; i++) step('', idle, false)
  assert.ok(b.p.y > 24, 'the falling body displaces the target')
  const heading = a.face
  a.tick({ move: new V(x, y, 0), aim: heading }, b)
  assert.equal(a.id, pose)
  for (let i = 0; i < 52; i++) step('', idle, false)
  if (pose === 176) assert.ok(a.p.y > b.p.y + 20 && Math.abs(b.p.x - a.p.x) > 10)
  if (pose === 179) assert.ok(a.p.y < b.p.y - 60)
  if (x) assert.ok(a.p.x * x > 45)
  assert.ok(a.free && !a.feignRoll)
  end()
}
// The real command parser, lock state and Alt modifier on the browser side.
const { g, press, key, el, window } = await createClient(0, 4)
el('train').onclick()
function spawn(distance) {
  press('KeyT')
  g.a.reset(0, 0, 0)
  g.b.reset(0, distance, Math.PI)
  if (!g.isLocked) press('KeyQ')
  assert.equal(g.isLocked, true)
}
const tick = (n) => {
  for (let i = 0; i < n; i++) g.tick()
}
const alt = (code) => {
  const e = new window.Event('keydown', { cancelable: true })
  Object.assign(e, { code, altKey: true })
  window.dispatchEvent(e)
  assert.ok(e.defaultPrevented)
}
spawn(24)
alt('AltRight')
tick(86)
assert.equal(g.a.id, 117)
alt('KeyW')
tick(1)
key('KeyW', false)
key('AltRight', false)
assert.equal(g.a.id, 176)
tick(52)
assert.ok(g.a.p.y > g.b.p.y)
// Native 9.07 forward rolls at the actual sampled input and observation
// frames. Holding forward for 400 ms can include a step on recovery.
for (const [distance, start, at, crossed] of [
  [24, 15, 62, false],
  [24, 30, 80, true],
  [24, 46, 89, true],
  [24, 61, 108, true],
  [24, 87, 128, true],
  [24, 116, 153, true],
  [36, 46, 94, true],
  [36, 62, 111, true],
  [36, 88, 132, true],
  [54, 46, 114, false],
  [54, 62, 111, false],
  [54, 87, 126, true],
]) {
  spawn(distance)
  press('AltLeft')
  tick(start)
  assert.equal(g.a.id, 117)
  key('KeyW')
  tick(1)
  assert.equal(g.a.id, 176)
  tick(23)
  key('KeyW', false)
  tick(at - start - 24)
  assert.equal(g.a.p.y > g.b.p.y, crossed, [distance, start, at].join('/'))
}
for (const distance of [24, 36, 54, 100]) {
  spawn(distance)
  key('KeyD')
  tick(5)
  press('KeyJ')
  key('KeyD', false)
  tick(1)
  assert.equal(g.a.id, 255)
  tick(110)
  if (distance <= 36) assert.ok(g.a.strikes >= 1 && g.a.strikes <= 2)
  if (distance === 100) assert.equal(g.a.strikes, 0)
  if (distance === 24) assert.ok(g.a.p.y > 30 && g.a.p.y < 44)
  console.log('D+A', distance, g.a.strikes, g.a.p.y.toFixed(1), g.a.p.x.toFixed(1))
}
console.log('Feign, recovery and locked D+A passed')
