import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { duel, idle, scene, data } from './harness.mjs'
import { press } from './inputs.mjs'
import { records, run } from './combo-lab.mjs'

const replay = JSON.parse(readFileSync(new URL('replay_chains.json', import.meta.url)))
const guard = { ...idle, guard: true, aim: Math.PI }
const sources = [253, 285, 289, 316, 417, 471]
for (const source of sources) {
  const [count, track] = replay.lift[source]
  assert.ok(count >= 40)
  const { a, b, end } = duel(0, 1, 200)
  b.start('hurt', 100, 30, 0, 0, source)
  const heights = []
  for (let i = 0; i <= 48; i++) {
    if (i % 3 === 0) heights.push(b.jump)
    b.tick(guard, a)
  }
  const peak = Math.max(...heights)
  assert.ok(Math.abs(peak - Math.max(...track)) < 1)
  const error = Math.max(...heights.map((h, i) => Math.abs(h - track[i])))
  assert.ok(error < peak * 0.21, source + ' height error ' + error)
  assert.equal(b.jump, 0)
  assert.notEqual(b.state, 'guard')
  console.log(source, count, 'tracks, peak', peak, 'maximum position difference', error.toFixed(1))
  end()
}
// The original 446 has no valid transition key inside the pose.
assert.deepEqual(data.moves[446].exits, [])
for (const row of records.filter((r) => r.id === 446)) {
  const [timings] = replay.pairs['446-' + row.next.id] ?? []
  const sample = timings?.find(([intro]) => intro === 0)
  if (!sample) continue
  const test = run(row, 24, 0, true)
  const ms = ((test.changeFrame - test.sourceFrame) * 1000) / 60
  assert.ok(Math.abs(ms - sample[2]) < 50, 'late 446 → ' + row.next.id)
}
let tests = 0
for (const [wi, key, launch, cut] of [
  [4, 'WW', 253, 245],
  [8, 'SW', 471, 479],
]) {
  const [n, track] = replay.swings[launch + '-' + cut]
  assert.ok(n > 700)
  for (let actor = 0; actor < 20; actor++) {
    for (const d of [24, 36]) {
      const { a, b, step, end } = duel(actor, wi, d)
      let time = 0,
        linked = false,
        first,
        second,
        change
      a.emit = (kind, e) => {
        if (kind !== 'hit') return
        if (e.attackPose === launch) first = time
        if (e.attackPose === cut && second == null) {
          assert.ok(!e.blocked && e.amount > 0 && first != null)
          assert.ok(a.jump > 0 && b.jump > 0, 'airborne contact')
          second = time
        }
      }
      for (; time < 175; time++) {
        let cmd = time === 0 ? press(wi, key) : ''
        if (!linked && a.linkWindow) {
          cmd = press(wi, '', launch)
          linked = true
        }
        step(cmd, first == null ? idle : guard, false, Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y))
        if (a.id === cut) {
          change ??= time
          const delta = time - change
          if (delta % 3 === 0 && delta <= 24) {
            const error = Math.abs(a.jump - track[delta / 3])
            assert.ok(error < (wi === 4 ? 4 : 6), launch + ' swing error ' + error)
          }
        }
      }
      assert.ok(second != null, launch + ' → ' + cut + ' actor ' + actor + ' distance ' + d)
      assert.equal(a.jump, 0)
      assert.equal(b.jump, 0)
      end()
      tests++
    }
  }
}
assert.equal(scene.children.length, 0)
console.log(tests, 'air launch and turn-to-guard trials')

// These five input windows outlast the first exit Blend. Compare complete
// routes on either side of that boundary with the two original POS keys.
for (const [id, next, phase, first, second] of [
  [258, 253, 0.9, 1167, 3250],
  [322, 315, 0.4, 1533, 2367],
  [323, 315, 0.4, 1500, 2333],
  [415, 411, 0.4, 267, 700],
  [472, 463, 0.6, 1000, 1500],
]) {
  const row = records.find((r) => r.id === id && r.next.id === next)
  const prior = id === 258 ? records.find((r) => r.id === 558 && r.next.id === 258) : null
  const route = prior ? [...prior.route, prior.next] : row.route
  for (const [p, ms] of [
    [0, first],
    [phase, second],
  ]) {
    const result = run({ ...row, route }, 24, p, false)
    assert.equal(
      Math.round(((result.changeFrame - result.sourceFrame) * 1000) / 60),
      ms,
      id + ' phase ' + p,
    )
  }
}
assert.equal(scene.children.length, 0)
