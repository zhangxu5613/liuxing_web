import assert from 'node:assert/strict'
import { duel, idle, V, scene, separate, floor, data, effects } from './harness.mjs'
import { press } from './inputs.mjs'

const near = (actual, expected, eps = 0.01) =>
  assert.ok(Math.abs(actual - expected) < eps, actual + ' differs from ' + expected)
const forward = { move: new V(0, 1, 0), aim: 0, moveYaw: 0 }
const backward = { move: new V(0, -1, 0), aim: Math.PI, moveYaw: Math.PI }
function moveBoth(a, b, first, second) {
  a.tick(first, b)
  b.tick(second, a)
  separate(a, b)
  a.sync()
  b.sync()
  a.check(b)
  b.check(a)
  effects(1 / 60)
}

// MRC starts at the visible pose. Retain its independent motion checks.
// The full contacts below start at HP loss in Windows instead.
for (const [pose, seconds, tolerance] of [[95, 0.697, 0.04], [96, 0.656, 0.03]]) {
  const {a, b, end} = duel(0, 2, 36)
  b.start('down', pose)
  let steps = 0
  while (!b.prone && steps++ < 90) b.tick(idle, a)
  assert.equal(b.id, 113)
  near(steps / 60, seconds, tolerance)
  end()
}

// Use the real spawn point. Read the rendered rig and the combat coordinate
// separately, so an unupdated group or a moving shadow alone cannot pass.
function melee(actor, target, wi, distance, sequence, guard = false, heading = 0) {
  const { a, b, step, end } = duel(actor, 2, distance, target, wi)
  const [x, y] = data.waypoints[12]
  const dir = new V(Math.sin(heading), Math.cos(heading), 0)
  a.reset(x - (dir.x * distance) / 2, y - (dir.y * distance) / 2, heading)
  b.reset(x + (dir.x * distance) / 2, y + (dir.y * distance) / 2, heading + Math.PI)
  const origin = b.p.clone(),
    start = a.p.clone()
  const disp = () => b.p.clone().sub(origin).dot(dir)
  const hits = []
  const displayed = []
  let frame = 0,
    downAt = 0
  a.emit = (event, e) => {
    if (event !== 'hit') return
    hits.push({
      frame,
      pose: a.id,
      prev: e.previousPose,
      react: b.id,
      travel: disp(),
      loss: e.amount,
      blocked: e.blocked,
    })
  }
  for (; frame < 195; frame++) {
    const link = sequence === '' && a.linkWindow && !a.link && [295, 296].includes(a.id)
    const cmd = !frame ? press(2, sequence) : link ? press(2, '', a.id) : ''
    step(cmd, { ...b.ai(a, 0), guard }, false, heading)
    displayed.push(b.id)
    near(b.rig.group.matrixWorld.elements[12], b.p.x)
    near(b.rig.group.matrixWorld.elements[13], b.p.y)
    if (b.prone && !downAt) downAt = frame
  }
  if (guard) {
    assert.ok(hits.length >= 1 && hits.every((h) => h.blocked && !h.loss))
    assert.equal(b.hp, 200)
    assert.equal(b.state, 'guard')
    // Inspect the first collision only. Later attacks are allowed to push
    // again after a real separation and re-entry.
    assert.ok(hits[0].travel >= -0.01 && hits[0].travel <= 15.01)
  } else if (sequence === 'SW') {
    // Keep the two out-of-range samples. Never add damage or reach just
    // to make all character meshes connect at the longest test distance.
    if (distance === 54 && ((actor === 0 && target === 19) || (actor === 6 && target === 13))) {
      assert.deepEqual(hits, [])
      assert.equal(b.hp, 200)
      near(disp(), 0)
      end()
      return
    }
    assert.deepEqual(
      hits.map((h) => [h.pose, h.react, h.loss]),
      [[305, 95, 8.3]],
    )
    assert.equal(b.id, 113)
    near(disp(), 72.73, 0.02)
    near(a.p.clone().sub(start).dot(dir), -18.46, 0.02)
    near((downAt - hits[0].frame) / 60, 0.831, 1 / 60)
  } else {
    assert.deepEqual([...new Set(hits.map((h) => h.pose))], [295, 296, 297])
    assert.deepEqual(
      hits.slice(0, 3).map((h) => [h.pose, h.react, h.loss]),
      [
        [295, 90, 4.4],
        [296, 91, 5.7],
        [297, 96, 7.6],
      ],
    )
    // Both ticks are applied before collision. At exactly 550 ms the
    // incoming hit may replace idle on that same tick. No visible gap.
    assert.ok(displayed.slice(hits[0].frame, hits[1].frame).every((id) => id === 90))
    near((hits[1].frame - hits[0].frame) / 60, 0.504, 0.06)
    assert.equal(b.id, 113)
    const values = [hits[1].travel, hits[2].travel, disp()]
    assert.ok(values[0] >= 19.99 && values[1] - values[0] >= 24.99 && values[2] - values[1] >= 34.27)
    if (distance === 36 && !actor) {
      assert.equal(hits.length, 3)
      near(values[0], 20)
      near(values[1], 45)
      near(values[2], 79.29, 0.02)
      near((downAt - hits[2].frame) / 60, 0.800, 1 / 60)
    }
  }
  end()
}
for (let i = 0; i < 20; i++)
  for (const d of [7, 19, 36, 54]) {
    for (const seq of ['', 'SW']) melee(i, 19 - i, i % 3, d, seq, false, (i * Math.PI) / 10)
  }
for (const wi of [0, 1, 2]) {
  for (const seq of ['', 'SW']) {
    melee(0, 1, wi, 36, seq)
    melee(0, 1, wi, 36, seq, true)
  }
  for (const swap of [false, true]) {
    const { a, b, end } = duel(0, wi, 36, 1, wi)
    const mover = swap ? b : a,
      guard = swap ? a : b,
      sign = swap ? -1 : 1
    const input = { ...idle, guard: true, aim: swap ? 0 : Math.PI }
    const advance = () => moveBoth(a, b, swap ? input : forward, swap ? backward : input)
    for (let i = 0; i < 10; i++) advance()
    near(guard.p.y, swap ? 0 : 36)
    for (let i = 0; i < 25; i++) advance()
    const y = guard.p.y
    assert.equal(guard.state, 'guard')
    for (let i = 0; i < 60; i++) {
      advance()
      assert.ok(b.p.y - a.p.y >= 7 - 1e-6 && b.p.y - a.p.y < 30)
      assert.ok(sign * (guard.p.y - guard.previousPosition.y) > 0)
    }
    near(sign * (guard.p.y - y), 22.84, 0.3)
    const stop = guard.p.y
    for (let i = 0; i < 30; i++) moveBoth(a, b, swap ? input : idle, swap ? idle : input)
    near(guard.p.y, stop)
    assert.equal(guard.rage + guard.damage + mover.damage + mover.rage, 0)
    assert.equal(guard.hp, 200)
    assert.equal(mover.hp, 200)
    end()
  }
}
// Head-on pressure cancels. At a ledge the pushing actor has to yield.
for (const edge of [false, true]) {
  const { a, b, end } = duel(0, 2, 36)
  if (edge) {
    let y = 0
    while (y < 900 && Number.isFinite(floor(0, y + 0.25))) y += 0.25
    assert.ok(y < 900)
    a.reset(0, y - 20, 0)
    b.reset(0, y, Math.PI)
  }
  const sum = a.p.y + b.p.y
  for (let i = 0; i < 90; i++) {
    moveBoth(a, b, forward, edge ? { ...idle, guard: true } : backward)
    assert.ok(b.p.y - a.p.y > 6.9999)
    assert.ok(Number.isFinite(floor(a.p.x, a.p.y) + floor(b.p.x, b.p.y)))
  }
  if (!edge) near(a.p.y + b.p.y, sum)
  assert.ok(b.p.y - a.p.y >= 7 - 1e-6 && b.p.y - a.p.y < 30)
  end()
}
assert.equal(scene.children.length, 0)
console.log(
  '160 moving blade cases, 12 spawn cases, 6 mirrored run/guard cases, opposing pressure and ledge passed',
)
