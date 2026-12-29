// Two routes share pose 232, but only the jab chain carries the short step.
// The captures include different windups. Check the modal first damage
// and the common follow-up result without editing the target mid-chain.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { records, run } from '../combo-lab.mjs'

const trials = JSON.parse(readFileSync(new URL('jab-entries.json', import.meta.url)))
for (const [from, to, n] of [[355, 232, 10], [232, 557, 5]]) {
  const ref = trials.filter(r => r.commands.at(-2)[0] === from && r.commands.at(-1)[0] === to)
  assert.equal(ref.length, n)
  const row = records.find(r => r.id === from && r.next.id === to)
  assert.ok(row)
  for (const v of ref)
    assert.deepEqual(v.commands.map(c => c[0]), [...row.route, row.next].map(m => m.id))
  for (const guard of [false, true]) {
    const batch = ref.filter(r => !!r.guard === guard)
    assert.ok(batch.length)
    const { first, second } = run(row, 24, 0, guard)
    assert.ok(batch.filter(v => v.first === first).length > batch.length / 2)
    assert.ok(batch.every(v => v.second === second), from + ' -> ' + to)
  }
}
console.log('Twin spikes: two paths, two guard conditions, 15 reference runs')
