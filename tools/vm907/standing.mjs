// Independent 9.07.16 controls with the reactive guard script switched off.
// Replay every accepted take, including recorded knockdown recovery inputs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cases } from './spec.mjs'
import { dual, replay } from './compare.mjs'

const takes = JSON.parse(readFileSync(new URL('standing.json', import.meta.url)))
assert.equal(takes.length, 100)
assert.equal(new Set(takes.map(t => t.run + '/' + t.k)).size, takes.length)
const counts = { exact: 0, missing: 0, extra: 0 }
for (const t of takes) {
  const c = cases.get(t.k)
  const tag = t.run + '/' + t.k
  assert.deepEqual(t.commands.map(u => u[0]), [...c.row.route, c.row.next].map(p => p.id), tag)
  const r = replay({ ...c, guard: false }, t)
  assert.ok(!r.error, tag + ' ' + r.error)
  const amounts = (v) => [v.first, v.second]
  for (const v of [t, r]) {
    assert.deepEqual(amounts(v), [0, 1].map(i =>
      v.events.reduce((sum, e) => sum + (e[1] === i ? e[4] : 0), 0)), tag)
  }
  if (r.first === t.first && r.second === t.second) counts.exact++
  if (dual(t) && !dual(r)) counts.missing++
  if (!dual(t) && dual(r)) counts.extra++
  if (tag === 'idle2/273-561-1' || t.k === '307-295-1') {
    assert.deepEqual(amounts(r), amounts(t), tag)
    assert.deepEqual(r.events.filter(e => e[4]).map(e => e[4]), t.events.filter(e => e[4]).map(e => e[4]), tag)
  }
}
console.log('9.07 standing targets', counts)
assert.ok(counts.exact >= 63 && counts.missing <= 6 && counts.extra <= 19)
