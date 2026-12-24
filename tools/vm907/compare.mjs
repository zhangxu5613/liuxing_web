import { cases, web } from './spec.mjs'
import { weapons, scene } from '../harness.mjs'
import { fmtSeq, label } from '../combo-lab.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

export const dual = (v) => v?.first > 0 && v?.second > 0
export function replay(c, take, input = take.input, bounds = null) {
  // The native timer samples pose changes, not physical key release.
  // Bound the airborne delay by the short-jump interval for this test.
  const jump = take.jump ? Math.max(1, Math.min(35, Math.round(take.jump * 0.06))) : 27
  try {
    return web(c, take.d, input, jump, take, bounds)
  } catch (error) {
    if (!error.message.startsWith(c.row.w + '/')) throw error
    return { error: error.message }
  }
}
export function compare(trials, baseline, ids) {
  const byKey = new Map()
  for (const t of trials) {
    assert.ok(cases.has(t.k), t.k)
    if (!byKey.has(t.k)) byKey.set(t.k, [])
    byKey.get(t.k).push(t)
  }
  const result = []
  for (const [key, c] of cases) {
    if (ids && !ids.has(key)) continue
    const { row, guard } = c
    const entries = byKey.get(key) ?? []
    const usable = entries.filter((t) => !t.error && t.d === 24).sort((a, b) => a.try - b.try)
    const v = usable[0]
    if (v && !v.limited) {
      assert.deepEqual(v.path, [...row.route.map((a) => a.id), row.next.id])
      assert.ok(v.events.every(([t, s]) => s === Number(t >= v.change)))
    }
    const sim = web(c)
    const match = v && !v.limited ? replay(c, v) : null
    // Distinguish a failure at the observed timing from an unreachable
    // link. Only change the click in the POS window, never the setup.
    let alternative, npc, sweep
    if (match && !match.error && dual(v) && !dual(match)) {
      const [lo, hi] = match.window.map((t) => Math.round(t * 0.06))
      // Sweep every legal simulation tick. Adjacent clicks can reach the
      // same exit. Count input frames, not distinct motion trajectories.
      const successes = []
      let errors = 0
      for (let tick = lo; tick <= hi; tick++) {
        if (tick === Math.round(match.input * 0.06)) continue
        const rival = replay(c, v, Math.round((tick * 1000) / 60), match.window)
        if (rival.error) {
          errors++
          continue
        }
        if (dual(rival)) {
          successes.push(rival.input)
          if (
            !alternative ||
            Math.abs(rival.input - v.input) < Math.abs(alternative.input - v.input)
          )
            alternative = rival
        }
      }
      sweep = { count: hi - lo + 1, successes, errors }
      // In the optional NPC check start holding guard only when the native
      // stance was first observed. No forced guard, hit or recovery state.
      const stance = v.states.find(([time, id]) => id === 17 && time > 0)
      if (guard && stance && v.guard != null) {
        npc = replay(
          c,
          { ...v, observeGuard: true, guardTick: Math.round(stance[0] * 0.06) },
          v.input,
          match.window,
        )
      }
    }
    const old = baseline.get(key)
    const commands = [...row.route, row.next].map(fmtSeq).join(' → ')
    result.push({
      key,
      w: weapons[row.w].name,
      route: row.route.map((r) => r.id),
      commands,
      name: label(row.id) + ' → ' + label(row.next.id),
      guard,
      limited: row.limited,
      old,
      sim,
      match,
      attempted: entries.length,
      verified: usable.length,
      take: v,
      alternative,
      sweep,
      npc,
      error: v ? undefined : entries.at(-1)?.error,
    })
  }
  assert.equal(scene.children.length, 0)
  return result
}
if (
  process.argv[1] === new URL(import.meta.url).pathname ||
  process.argv[1]?.endsWith('/vm907/compare.mjs')
) {
  const [native, prior, dest, ...filter] = process.argv.slice(2)
  const baseline = new Map(readFileSync(prior, 'utf8').trim().split('\n').map(JSON.parse))
  const result = compare(
    JSON.parse(readFileSync(native)),
    baseline,
    filter.length ? new Set(filter) : null,
  )
  writeFileSync(dest, JSON.stringify(result))
  for (const guard of [0, 1]) {
    const done = result.filter((c) => c.guard === guard && !c.limited && c.take)
    const missing = done.filter((c) => dual(c.take) && !dual(c.match))
    console.log({
      guard,
      n: done.length,
      nativeDual: done.filter((c) => dual(c.take)).length,
      matched: done.filter((c) => dual(c.take) && dual(c.match)).length,
      unmatched: missing.map((c) => c.key).slice(0, 18),
      errors: done.filter((c) => c.match.error).length,
    })
  }
}
