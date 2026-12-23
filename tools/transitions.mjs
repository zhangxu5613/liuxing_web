import assert from 'node:assert/strict'
import { data, duel, idle, V, scene } from './harness.mjs'
import { press } from './inputs.mjs'
const snapshot = (a) =>
  [a.rig.tip, a.rig.bones[25], a.rig.bones[17], a.rig.bones[11]].map((x) =>
    x.getWorldPosition(new V()).sub(a.p),
  )
let max = [0, 0, 0, 0],
  trials = 0
for (let actor = 0; actor < 20; actor++)
  for (const late of [false, true]) {
    const { a, b, step, end } = duel(actor, 2, 36)
    const contacts = []
    a.emit = (kind, e) => {
      if (kind === 'hit') contacts.push([a.id, e.amount])
    }
    const tick = (cmd) => step(cmd, idle, false, Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y))
    tick(press(2, 'SW'))
    assert.equal(a.id, 305)
    let sent = false,
      last
    for (let n = 0; a.id === 305 && n < 140; n++) {
      const fire = a.linkWindow && !sent && (!late || a.f + a.clip.start >= a.linkWindow[1])
      last = snapshot(a)
      tick(fire ? press(2, '', 305) : '')
      if (fire) sent = true
    }
    assert.equal(a.id, 297)
    assert.equal(a.time, 0)
    const start = a.p.clone()
    for (let frame = 0; frame <= 21; frame++) {
      assert.equal(a.id, 297)
      assert.ok(a.p.distanceTo(start) < 1e-5)
      const now = snapshot(a)
      for (let j = 0; j < now.length; j++) {
        const gap = now[j].distanceTo(last[j])
        if (!frame) assert.ok(gap < 1e-5, 'jump at link')
        max[j] = Math.max(max[j], gap)
      }
      last = now
      if (frame < 21) tick('')
    }
    assert.ok(Math.abs(a.f - 25) < 1e-6)
    const joint = a.rig.bones.map((node) => node.quaternion.clone())
    a.rig.pose(297, 25, 1 / 60, true)
    assert.ok(joint.every((q, j) => q.angleTo(a.rig.bones[j].quaternion) < 1e-6))
    for (let n = 0; a.state === 'attack' && n < 220; n++) tick('')
    assert.deepEqual(contacts[0], [305, 8.3])
    end()
    trials++
  }
assert.ok(max[0] < 8 && max[1] < 4.5 && max[2] < 4.5 && max[3] < 2)
{
  const { a, b, step, end } = duel(0, 2, 36)
  step(press(2, 'SW'))
  for (let n = 0; n < 120 && a.id === 305; n++) step(a.linkWindow ? 'light' : '')
  assert.equal(a.id, 297)
  step('')
  a.start('hurt', 91)
  a.sync()
  assert.equal(a.rig.last, 91)
  assert.equal(a.link, undefined)
  a.reset(0, 0, 0)
  a.locked = false
  step('light', idle, false, 0.7)
  assert.ok(Math.abs(a.face - 0.7) < 1e-6)
  end()
}
assert.equal(scene.children.length, 0)
console.log(
  trials,
  'SW→neutral transitions, max tip/R/L/torso movement per tick',
  max.map((x) => x.toFixed(2)),
)
