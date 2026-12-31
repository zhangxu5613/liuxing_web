import assert from 'node:assert/strict'
import { records, run } from './combo-lab.mjs'
import { selectEdition } from './harness.mjs'

// These three captures are the stable 9.07 Windows runs used for the
// collision calibration. The recorded command timestamps are only used to
// reproduce the same handoff timing. The target is never moved by the test.
const captures = [
  {
    key: '249-259-1',
    path: [248, 249, 259],
    spawn: [395.65, 380.6, 371.65, 380.6, 89.5],
    commands: [
      [248, 2166, 2187, 3],
      [249, 2362, 2528, 4],
      [259, 2826, 2968, 5],
    ],
    first: 0,
    second: 795,
  },
  {
    key: '250-259-1',
    path: [250, 259],
    spawn: [395.65, 380.6, 371.65, 380.6, 90],
    commands: [
      [250, 2264, 2299, 4],
      [259, 2634, 2819, 5],
    ],
    first: 48,
    second: 795,
  },
  {
    key: '370-259-1',
    path: [370, 259],
    spawn: [395.65, 380.6, 371.65, 380.6, 90],
    commands: [
      [370, 2260, 2290, 4],
      [259, 2626, 2676, 5],
    ],
    first: 35,
    second: 795,
  },
]

selectEdition('9.07')
for (const capture of captures) {
  const [id, next] = capture.path.slice(-2)
  const row = records.find((r) => r.id === id && r.next.id === next)
  assert.ok(row, capture.key)
  const result = run(
    row,
    24,
    0,
    false,
    27,
    false,
    'vm',
    { spawn: capture.spawn, commands: capture.commands, recovery: [] },
  )
  assert.deepEqual(
    [result.first, result.second],
    [capture.first, capture.second],
    capture.key + ' damage',
  )
  const ultHits = result.hits.filter(([, pose]) => pose === 259)
  assert.equal(ultHits.length, 1, capture.key + ' hit count')
  assert.equal(ultHits[0][3], 795, capture.key + ' ult damage')
}
console.log('9.07 dagger ultimate collision range matches three Windows captures')
