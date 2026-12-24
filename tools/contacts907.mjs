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
// These two distances demonstrate the web result. Tournament replays
// confirm this follow-up can hit. The VM also showed misses after running in.
expectHits(299, 297, 0, [102, 76])
expectHits(299, 297, 0, [102, 0], 36)
expectHits(470, 471, 0, [50, 0])
expectHits(470, 471, 0.8, [50, 40])
expectHits(470, 540, 0.8, [50, 75])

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
