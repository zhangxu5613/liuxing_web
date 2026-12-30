// Contact regressions. Leave both fighters free to move for the entire route.
import assert from 'node:assert/strict'
import { records, run } from './combo-lab.mjs'
import { scene } from './harness.mjs'

function expectHits(from, to, phase, damage, distance = 24) {
  const row = records.find((r) => r.id === from && r.next.id === to)
  assert.ok(row && !row.limited)
  const result = run(row, distance, phase, false)
  assert.deepEqual([result.first, result.second], damage, [from, to, distance, phase].join('/'))
  return result
}

expectHits(295, 296, { tick: 24 }, [44, 57])
expectHits(295, 296, { tick: 41 }, [44, 57])
// Independent 9.07 practice matches, without repositioning on the second click.
expectHits(303, 304, { tick: 38 }, [89, 109])
expectHits(303, 304, { tick: 39 }, [89, 109], 36)
expectHits(305, 297, { tick: 38 }, [83, 0])
expectHits(299, 309, { tick: 37 }, [102, 76])
expectHits(248, 249, { tick: 10 }, [35, 44])
// The short recovery step after a close jab or draw must not narrow
// travelling strikes or a different entry to the same follow-up.
for (const distance of [36, 54]) expectHits(231, 232, 0, [32, 41], distance)
expectHits(275, 271, 0, [62, 29], 54)
expectHits(232, 239, 0, [41, 28], 36)
expectHits(409, 411, 0, [46, 72], 54)
expectHits(420, 413, 0, [100, 20])
expectHits(447, 438, 0, [25, 25], 54)
// Preserve the immediate draw through 438. Applying the planted recoil
// to the first possible input also shortens every pursuit after 434.
for (const [id, damage] of [[430, 25], [431, 25], [432, 30], [439, 47], [568, 181]]) {
  expectHits(434, id, 0, [41, damage])
  expectHits(434, id, 0.8, [41, damage], 54)
}
// These two distances demonstrate the web result. Tournament replays
// confirm this follow-up can hit. The VM also showed misses after running in.
expectHits(299, 297, 0, [102, 76])
expectHits(299, 297, 0, [102, 0], 36)
expectHits(470, 471, 0, [50, 0])
expectHits(470, 471, 0.8, [50, 40])
// When linked, 540 skips the opening Blend translation. The defender
// is already moving away during these three frames. Check both paths,
// including the zero-damage contact on 541 and both crossings of 543.
expectHits(470, 540, { tick: 26 }, [50, 0])
const short = expectHits(470, 540, 0.8, [50, 25])
const late = expectHits(470, 540, { tick: 65 }, [50, 75])
const sequence = (result) => result.hits.map(([, pose, , damage]) => [pose, damage])
assert.deepEqual(sequence(short), [[470, 50], [541, 0], [543, 25]])
assert.deepEqual(sequence(late), [[470, 50], [540, 25], [541, 0], [543, 25], [543, 25]])

const blast = expectHits(466, 473, 0, [50, 120])
const pulses = blast.hits.filter(([, id]) => id === 473)
assert.deepEqual(
  pulses.map(([frame, , , lost]) => [frame - pulses[0][0], lost]),
  [
    [0, 40],
    [12, 40],
    [24, 40],
  ],
)
expectHits(466, 473, 0, [0, 0], 400)
expectHits(473, 535, 0, [120, 15])
// A hit on the transition tick belongs to the newly started attack.
expectHits(522, 456, 0, [47, 248])
expectHits(522, 523, 0, [47, 53])
assert.equal(scene.children.length, 0)
console.log('9.07 blade, ninja and stance changes passed')
