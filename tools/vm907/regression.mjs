import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { waitForObservedRise } from './defense.mjs'
import { replay } from './compare.mjs'
import { books, scene, duel, endingDuration, tickEnding } from '../harness.mjs'
import { cases, web } from './spec.mjs'

for (const [id, key] of [
  [322, 'AD'],
  [323, 'DA'],
  [560, 'AD'],
  [561, 'DA'],
]) {
  assert.equal(books.flat().find((row) => row[1] === id)?.[0], key)
}
const test = (from, to, d = 24) => web(cases.get([from, to, 0].join('-')), d)
// Repeated front-facing trials at the original spawn. The blade and
// forearm share one crossing on 301. Both sword cuts can hit again.
for (const [id, next, damage] of [
  [301, 296, [147]],
  [560, 271, [127, 127]],
  [561, 269, [51, 51, 51, 51]],
]) {
  const caseRow = cases.get([id, next, 0].join('-'))
  const result = web(caseRow, 24, null, 27, {
    spawn: [395.651, 380.604, 371.651, 380.604, 90],
    commands: [],
    recovery: [],
  })
  assert.deepEqual(
    result.events.filter((e) => e[1] === 0).map((e) => e[4]),
    damage,
    String(id),
  )
}
// One continuous trial from the opener. No @pose shortcuts, resets,
// or positioning the victim in front of the follow-up.
for (const [from, to, first, second] of [
  [230, 238, 24, 58],
  [280, 284, 49, 66],
  [280, 286, 49, 37],
  [408, 417, 38, 59],
  [276, 269, 145, 57],
  [565, 309, 228, 76],
  [472, 470, 50, 50],
  [556, 234, 186, 62],
  [300, 306, 50, 96],
  [353, 240, 19, 53],
  [355, 240, 19, 53],
]) {
  const result = test(from, to)
  assert.deepEqual([result.first, result.second], [first, second], from + ' to ' + to)
}
assert.deepEqual(
  test(276, 269)
    .events.slice(0, 5)
    .map((h) => h[3]),
  [93, 92, 93, 92, 91],
)
assert.ok(test(322, 566).second > 0)
const kicks = test(274, 369)
assert.deepEqual(
  kicks.events.filter((h) => !h[1]).map((h) => h[4]),
  [40, 40],
)
assert.ok(kicks.delta[1] >= 60 && kicks.delta[1] < 70)
assert.ok(kicks.second > 0)
assert.equal(test(230, 238, 36).second, 0)
assert.equal(test(565, 309, 36).first, 304)
for (const [d, fall] of [
  [24, 99],
  [36, 99],
  [54, 95],
]) {
  const result = test(306, 307, d)
  assert.deepEqual(
    result.events.map((h) => [h[3], h[4]]),
    [
      [110, 96],
      [fall, 115],
    ],
  )
}
// Reuse measured opener coordinates, clicks, jumps and recovery inputs.
// The reference amounts and displacements come from the original HP and XY traces.
const measured = JSON.parse(readFileSync(new URL('measured.json', import.meta.url)))
assert.equal(measured.length, 22)
for (const take of measured) {
  const result = replay(cases.get(take.k), take)
  assert.deepEqual([result.first, result.second], [take.first, take.second], take.k)
  // The near 309 opener passes through. Its linked variant after 299
  // and the close pushing motion of 300 must still connect.
  if (take.k === '309-300-0') assert.ok(result.delta[0] > 90 && result.delta[1] < 6)
  if (take.k === '566-315-0') {
    const hits = result.events.filter((e) => !e[1])
    assert.deepEqual(
      hits.map((e) => e[4]),
      [41, 41],
    )
    assert.ok(Math.abs(hits[1][0] - hits[0][0] - 268) < 20)
    assert.equal(hits[1][3], 109)
  }
  if (take.k === '373-325-0') assert.ok(result.delta[1] > 25)
  if (take.k === '467-474-0') {
    // A single pull ends near its starting side. A second hit used to
    // send the target more than 50 units away.
    assert.ok(Math.abs(result.delta[0] - take.delta[0]) < 5)
    assert.ok(result.delta[1] < 3)
  }
  if (
    [
      '300-306-0',
      '237-233-0',
      '255-371-0',
      '298-297-0',
      '299-309-0',
      '565-309-0',
      '408-417-0',
      '276-269-0',
    ].includes(take.k)
  ) {
    for (const side of [0, 1])
      assert.ok(Math.abs(result.delta[side] - take.delta[side]) < 4, take.k)
  }
}
for (const id of [245, 252, 256, 559]) {
  const launch = test(253, id)
  assert.equal(launch.first, 30)
  assert.ok(launch.second > 0)
}
for (const id of [357, 358]) {
  const result = test(id, 230)
  assert.equal(result.height, 0)
  assert.ok(result.first > 0 && result.second > 0)
}
// The spear can catch an observed roll. The blade's follow-up now
// connects during the measured 96 -> 113 -> 120 recovery itself.
const defense = JSON.parse(readFileSync(new URL('defense.json', import.meta.url)))
assert.equal(defense.length, 2)
for (const take of defense) {
  const match = replay(cases.get(take.k), take)
  if (take.k === '297-309-1') {
    assert.deepEqual([match.first, match.second, match.blocked], [take.first, take.second, false])
    const impact = match.events.find((e) => e[1] === 1)[0]
    assert.equal(match.reactions.findLast(([t]) => t < impact)[1], 120)
    continue
  }
  assert.equal(take.k, '290-288-1')
  assert.ok(match.blocked && match.first === take.first && match.second === 0)
  const control = waitForObservedRise({ key: take.k, guard: 1, take, match })
  assert.equal(control.result.second, take.second)
  assert.ok(control.performedAt != null)
}
const ending = duel(0, 3, 24)
ending.a.rage = 100
ending.step('@244')
assert.equal(ending.a.id, 244)
ending.b.hp = 0
const duration = endingDuration(ending.a, ending.b)
assert.ok(duration > 10 && duration < 740 / 60)
const stages = new Set()
for (let left = duration; left > 0; left -= 1 / 60) {
  stages.add(ending.a.id)
  tickEnding(ending.a, ending.b)
}
for (let id = 350; id <= 364; id++) assert.ok(stages.has(id), 'ending interrupted at ' + id)
assert.equal(ending.a.state, 'idle')
ending.end()
assert.equal(scene.children.length, 0)
console.log('9.07 VM regression checks passed')
