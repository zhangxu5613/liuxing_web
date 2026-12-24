import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { records, run } from '../combo-lab.mjs'

const targets = JSON.parse(readFileSync(new URL('targets.json', import.meta.url)))
export const cases = new Map()
let missed = 0,
  guarded = 0
for (const [id, next, mask] of targets) {
  const row = records.find((r) => !r.limited && r.id === id && r.next.id === next)
  assert.ok(row, 'unknown ACT pair ' + id + '-' + next)
  for (const guard of [0, 1]) {
    if (!(mask & (1 << guard))) continue
    const key = [id, next, guard].join('-')
    cases.set(key, { key, row, guard })
    if (guard) guarded++
    else missed++
  }
}
assert.deepEqual([targets.length, missed, guarded, cases.size], [943, 669, 313, 982])
for (const row of records) {
  for (const guard of row.limited ? [0] : [0, 1]) {
    const key = [row.id, row.next.id, guard].join('-')
    if (!cases.has(key)) cases.set(key, { key, row, guard })
  }
}
assert.equal(cases.size, 2822)
const ms = (n) => Math.round((n * 1000) / 60)
const round = (n) => Math.round(n * 10) / 10
function displacement(a, b) {
  return [0, 2].map((i) => round(Math.hypot(b[i] - a[i], b[i + 1] - a[i + 1])))
}
export function web({ row, guard }, d = 24, input = null, jump = 27, take = null, bounds = null) {
  const win = bounds
    ? { first: Math.round(bounds[0] * 0.06), last: Math.round(bounds[1] * 0.06) }
    : run(row, d, 'scan', false, jump, false, false, take)
  const tick =
    input == null ? win.first : Math.max(win.first, Math.min(win.last, Math.round(input * 0.06)))
  const r = run(row, d, { tick }, !!guard, jump, false, 'vm', take)
  const t = r.timeline
  const tail = t.at(-1).slice(3, 7)
  const actions = r.hits.map(([f, id, pose, amount, blocked], i) => [
    ms(f - r.sourceFrame),
    r.samples[i][0],
    id,
    pose,
    amount,
    Number(blocked),
  ])
  const last = actions.findLast((x) => x[1] === 0 && x[4] > 0)
  const first = actions.find((x) => x[1] === 1)
  const anchor = t[r.sourceFrame - 1].slice(3, 7)
  const end = t[r.changeFrame - 1].slice(3, 7)
  // A subsequent hit interrupts the reaction. Do not assign its recovery to the previous one.
  const free = last && t.find(([f, a, b]) => ms(f - r.sourceFrame) > last[0] && b < 20)
  const milestones = [r.sourceFrame, r.changeFrame, t.length].map((f) => t[f - 1])
  const degrees = (rad) => (((Math.round((rad * 18000) / Math.PI) % 36000) + 36000) % 36000) / 100
  const untilFree = free ? ms(free[0] - r.sourceFrame) : null
  return {
    window: [ms(win.first), ms(win.last)],
    input: ms(tick),
    change: ms(r.changeFrame - r.sourceFrame),
    delta: displacement(anchor, end),
    height: round(t[r.sourceFrame - 1][7]),
    events: actions,
    prefix: r.prefixTicks.map(ms),
    travel: take
      ? t
          .filter(
            ([f]) =>
              f >= r.sourceFrame &&
              ((f - r.sourceFrame) % 4 === 0 || f === r.changeFrame || f === t.length),
          )
          .map(([f, , , x, y, u, v]) => [
            ms(f - r.sourceFrame),
            ...displacement(anchor, [x, y, u, v]),
            round(Math.hypot(x - u, y - v)),
          ])
      : undefined,
    maxHeight: [7, 8].map((i) => round(Math.max(...t.slice(r.sourceFrame - 1).map((u) => u[i])))),
    rageAt: milestones.map((v) => v[10]),
    selfRage: milestones.map((v) => v[11]),
    facing: milestones.map((v) => degrees(v[12])),
    targetFacing: milestones.map((v) => degrees(v[13])),
    reactions: t
      .slice(r.sourceFrame - 1)
      .filter((v, i) => !i || v[2] !== t[v[0] - 2][2])
      .map((v) => [ms(v[0] - r.sourceFrame), v[2]]),
    guard: r.guardAt == null ? null : ms(r.guardAt),
    gap: [anchor, end, tail].map((u) => round(Math.hypot(u[0] - u[2], u[1] - u[3]))),
    toEnd: displacement(anchor, tail),
    states: r.responses,
    rage: r.rage,
    stun:
      last && untilFree != null && (!first || untilFree < first[0]) ? untilFree - last[0] : null,
    contact: first && last ? first[0] - last[0] : null,
    first: r.first,
    second: r.second,
    blocked: r.hitGuard,
  }
}
