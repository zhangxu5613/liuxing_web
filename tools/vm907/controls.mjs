import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { cases } from './spec.mjs'
import { dual, replay } from './compare.mjs'
import { waitForObservedRise } from './defense.mjs'

// One independent native run per condition. The primary result always
// uses the actual click (rounded into the POS window) and immediate guard.
// Controls vary one input at a time. Never choose the best run as primary.
const [file, output] = process.argv.slice(2)
const trials = JSON.parse(readFileSync(file, 'utf8'))
const rows = {}
for (const t of trials) {
  const key = t.k
  assert.ok(!rows[key] && !t.error && !t.limited && t.d === 24, key)
  const c = cases.get(key)
  assert.deepEqual(t.path, [...c.row.route.map((x) => x.id), c.row.next.id], key)
  const match = replay(c, t)
  assert.ok(!match.error, key + ' ' + match.error)
  const { window: bounds } = match
  const run = (take, when = t.input) => {
    const v = replay(c, take, when, bounds)
    assert.ok(!v.error, key + ' ' + v.error)
    return v
  }
  const controls = {}
  if (c.guard) {
    controls.npc = run({ ...t, practiceGuard: true })
    const stance = t.states.find(([time, id]) => id === 17 && time > 0)
    if (stance && t.guard != null)
      controls.observed = run({ ...t, observeGuard: true, guardTick: Math.round(stance[0] * 0.06) })
    const rise = waitForObservedRise({ key, guard: 1, take: t, match })
    if (rise) controls.rise = rise
  }
  // Test all eligible ticks when the reference and replay disagree,
  // retaining the full list instead of just a favourable example.
  const sweep = []
  if (dual(t) !== dual(match)) {
    const [lo, hi] = bounds.map((ms) => Math.round(ms * 0.06))
    for (let tick = lo; tick <= hi; tick++) {
      const v =
        tick === Math.round(match.input * 0.06)
          ? match
          : replay(c, t, Math.round(tick / 0.06), bounds)
      sweep.push(
        v.error
          ? { tick, error: v.error }
          : {
              tick,
              input: v.input,
              change: v.change,
              first: v.first,
              second: v.second,
              blocked: v.blocked,
            },
      )
    }
  }
  rows[key] = { match, controls, sweep }
}
writeFileSync(output, JSON.stringify(rows))
console.log(
  'controls',
  Object.keys(rows).length,
  'window ticks',
  Object.values(rows).reduce((n, r) => n + r.sweep.length, 0),
)
