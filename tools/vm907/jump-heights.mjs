// Physical keyboard and mouse input at the requested host timings.
// Fixture columns: weapon, planned distance, Space duration, click delay
// from release (negative = while held), VM pose, first air height, peak.
// Each VM series continued through landing. Replay starts a fresh duel at
// nominal spacing, so this does not assert identical collisions or HP.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '../game-client.mjs'
import { edition, skies, weapons } from '../harness.mjs'

assert.equal(edition, '9.07')
const tests = JSON.parse(readFileSync(new URL('jump-heights.json', import.meta.url)))
const output = process.argv.find((s) => s.startsWith('--output='))?.slice(9)
const rows = []
let now = 0
for (const [w, weapon] of weapons.entries()) {
  const client = await createClient(0, w, 'localhost', false, new Map(), undefined, { now: () => now })
  const { g, el, press, key, window } = client
  el('train').onclick()
  const trials = tests.filter((x) => x[0] === w)
  assert.equal(trials.length, 43)
  for (const [, gap, hold, delay, native, height, top] of trials) {
    press('KeyT')
    const { a, b } = g
    a.reset(395.65, 380.6, -Math.PI / 2)
    b.reset(395.65 - gap, 380.6, Math.PI / 2)
    g.alignCamera()
    if (!g.isLocked) press('KeyQ')
    const start = now + 450
    const click = (type) => window.dispatchEvent(Object.assign(new window.Event(type), { button: 0 }))
    const events = [
      [0, () => key('Space', true)],
      [hold, () => key('Space', false)],
      [hold + delay, () => click('mousedown')],
      [hold + delay + 72, () => click('mouseup')],
    ].sort(([x], [y]) => x - y)
    let action, peak = 0
    for (let tick = 0; tick <= 185; tick++) {
      const time = tick * 1000 / 60
      while (events.length && events[0][0] <= time + 1e-5) {
        const [offset, send] = events.shift()
        now = start + offset
        send()
      }
      now = start + time
      g.tick()
      if (a.state === 'attack') action ??= [a.id, a.jump]
      peak = Math.max(peak, a.jump)
      if (!events.length && !a.jumps && a.free) break
    }
    const detail = [weapon.name, gap, hold, delay].join('/')
    assert.ok(action && Number.isFinite(peak), detail)
    if ((hold === 64 && (delay === 0 || delay === 8)) || (hold === 166 && delay === 0)) {
      assert.equal(native, skies[w][0][1], detail)
      assert.equal(action[0], native, detail)
      assert.ok(height != null && Math.abs(height) <= 0.01, detail)
      assert.equal(action[1], 0, detail)
    }
    if (hold === 64 && delay === 600) assert.equal(action[0], weapon.light[0], detail)
    rows.push({ w, gap, hold, delay, native, height, top, pose: action[0], start: action[1], peak })
  }
  const result = rows.filter((r) => r.w === w)
  console.log(weapon.name, result.filter((r) => r.native === r.pose).length, '/', result.length)
}
const matches = rows.filter((r) => r.native === r.pose)
const mae = rows.reduce((sum, r) => sum + Math.abs(r.peak - r.top), 0) / rows.length
console.log('Start poses', matches.length, '/', rows.length, 'peak MAE', mae.toFixed(2))
assert.ok(matches.length >= 381 && mae < 3.6)
if (output) writeFileSync(output, JSON.stringify(rows))
