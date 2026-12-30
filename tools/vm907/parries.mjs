import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { duel, idle, scene } from '../harness.mjs'
import { cases, web } from './spec.mjs'

// Isolated movement check. Compare travel at 150, 300 and 450 ms with
// median 9.07 recovery tracks. The combo trials below always start at spawn.
for (const [pose, distances, endMs] of [
  [176, [7.3, 35.7, 59.5], 634],
  [177, [7.4, 38.5, 62.8], 688],
  [178, [8.3, 39.8, 64.6], 684],
  [179, [8.3, 40, 65.9], 689],
]) {
  const { a, step, end } = duel(0, 0, 150)
  const start = a.p.clone()
  a.start('roll', pose)
  let frames = 0
  while (a.state === 'roll' && frames < 60) {
    step('', idle, false)
    frames++
    if (frames % 9 === 0 && frames <= 27) {
      const travel = Math.hypot(a.p.x - start.x, a.p.y - start.y)
      assert.ok(Math.abs(travel - distances[frames / 9 - 1]) < 1.5, pose + ' at ' + frames)
    }
  }
  assert.ok(Math.abs(frames * 1000 / 60 - endMs) < 17, 'roll exit ' + pose)
  end()
}

// First valid 9.07.16 run for each of the 234 previously blocked links.
// Only inputs are replayed. A difference in outcome is never a reason to
// retry at another distance, advance the window or reset either fighter.
const includePrefix = process.argv.includes('--prefix-guard')
const prefixEdges = JSON.parse(readFileSync(new URL('guard-prefix.json', import.meta.url)))
const original = JSON.parse(readFileSync(new URL('parries.json', import.meta.url)))
const dual = (r) => r.first > 0 && r.second > 0
const clean = (r) => dual(r) && !r.blocked
assert.equal(new Set(original.map((v) => v.k)).size, 234)
assert.equal(original.length, 234)
assert.equal(original.filter(dual).length, 72)
assert.equal(original.filter(clean).length, 52)
// Keep the two independent passes separate. The late-input trials are
// controls, never replacements for a miss in either of the first two.
const repeat = process.argv.includes('--repeat')
const followups = process.argv.includes('--followups')
assert.ok(!followups || !repeat)
const groups = followups
  ? { first: 58, repeat: 58, paired: 13, idle: 16, early: 13, late: 13 }
  : repeat ? { first: 78, repeat: 78, later: 21 } : { original: 234 }
const trials = followups
  ? JSON.parse(readFileSync(new URL('guard-followups.json', import.meta.url)))
  : repeat
  ? JSON.parse(readFileSync(new URL('guard-repeats.json', import.meta.url)))
  : original
if (followups) {
  const ids = (run) => trials.filter(v => v.run === run).map(v => v.k).sort()
  assert.equal(trials.length, 171)
  assert.equal(new Set(trials.map(v => v.vm)).size, 4)
  for (const [run, size] of Object.entries(groups)) {
    assert.equal(ids(run).length, size)
    assert.equal(new Set(ids(run)).size, size)
    assert.ok(ids(run).every(k => ids('first').includes(k)))
  }
  assert.deepEqual(ids('first'), ids('repeat'))
  for (const run of ['early', 'late']) assert.deepEqual(ids(run), ids('paired'))
}
if (repeat) {
  const keys = (run) => trials.filter((v) => v.run === run).map((v) => v.k)
  const first = keys('first')
  assert.equal(first.length, 78)
  assert.equal(new Set(first).size, 78)
  assert.deepEqual(keys('repeat'), first)
  assert.equal(keys('later').length, 21)
  const native = original.filter((v) => first.includes(v.k))
  assert.equal(native.length, 78)
  assert.equal(native.filter(dual).length, 7)
}
const output = []
const scans = []
const releaseFile = process.argv.find((s) => s.startsWith('--release-test='))?.slice(15)
const releases = []
const scanFile = process.argv.find((s) => s.startsWith('--scan='))?.slice(7)
for (const v of trials) {
  const c = cases.get(v.k)
  assert.ok(c.guard)
  assert.deepEqual(v.commands.map((u) => u[0]), [...c.row.route, c.row.next].map((p) => p.id))
  const jump = v.jump ? Math.max(1, Math.min(35, Math.round(v.jump * 0.06))) : 27
  const source = v.commands.at(-2)[2] - v.commands[0][2]
  const last = v.events.findLast((e) => !e[1] && e[4] > 0)?.[0]
  const next = v.events.find((e) => e[1])?.[0]
  // After the opening hit, a held guard stands up as soon as possible.
  // Do not replace it with the NPC's later choice to roll.
  const held = { ...v, recovery: v.recovery.filter(([ms]) => last == null || ms - source < last) }
  // The stationary control has no guard script, even after losing HP.
  const testCase = followups && v.run === 'idle' ? { ...c, guard: false } : c
  const run = (take, bounds) => web(testCase, 24, v.input, jump, take, bounds)
  const strict = run(held)
  assert.ok(Math.abs(strict.input - v.input) <= 8.5, v.k + ' input clamped outside window')
  const training = { ...held, practiceGuard: true }
  const npc = run(training, strict.window)
  // Diagnostic control only. A visible idle interval without a guard
  // establishes that the NPC did not guard before the recorded contact.
  const waitForRise = v.recovery.findIndex(
    ([ms]) => last != null && ms - source > last && ms - source <= (next ?? Infinity),
  )
  const delayed = v.stun != null && v.guard == null && next != null
  const edge = v.guard != null ? last + v.guard : delayed ? next + 17 : 0
  const control = {
    ...v,
    waitForRise,
    practiceGuard: !edge,
    observeGuard: edge > 0,
    guardTick: Math.round(edge * 0.06),
  }
  // Keep the original benchmark unchanged. In this optional diagnostic
  // issue an ordinary guard command at the first observed stance (17)
  // when that stance predates the first contact of the measured pair.
  if (includePrefix && !repeat) {
    const ms = prefixEdges[(v.run ?? 'original') + '/' + v.k]
    if (ms != null && ms < (v.events[0]?.[0] ?? Infinity)) {
      control.prefixGuardTick = Math.round(ms * 0.06)
      control.observeGuard = false
    }
  }
  const observed = run(control, strict.window)
  if (releaseFile) {
    const released = run({ ...control, releaseAfterParry: true }, strict.window)
    // These two runs differ only in the input following a successful
    // parry. A release cannot alter the approach or the first parry.
    const first = observed.events.findIndex(e => e[5])
    if (first < 0) assert.deepEqual(released.events, observed.events, v.k)
    else assert.deepEqual(released.events.slice(0, first + 1), observed.events.slice(0, first + 1), v.k)
    releases.push({ k: v.k, observed, released })
  }
  if (scanFile && dual(v) && !dual(observed)) {
    const [lo, hi] = strict.window.map((ms) => Math.round(ms * 0.06))
    for (const [kind, take] of Object.entries({ held, training, record: control })) {
      const list = []
      for (let frame = lo; frame <= hi; frame++) {
        const r = web(testCase, 24, frame / 0.06, jump, take, strict.window)
        const { input, change, first, second, blocked: block, events, delta } = r
        list.push({ frame, input, change, first, second, block, events, delta })
      }
      scans.push({ k: v.k, kind, list })
    }
  }
  if (followups) {
    if (v.run === 'paired' && ['298-309-1', '432-433-1', '462-472-1', '563-292-1'].includes(v.k)) {
      assert.deepEqual([observed.first, observed.second], [v.first, v.second], v.k)
      if (v.k === '462-472-1') assert.ok(observed.blocked)
    }
    output.push({ ref: v, strict, npc, observed })
    continue
  }
  // 235 after an airborne 226 fell short in both fresh captures.
  // Do not require the same 226 pulse count across different takeoffs.
  if (!repeat && v.k === '226-235-1') {
    assert.ok(observed.first > 0)
    assert.equal(observed.second, 0)
  }
  // Regression for contacts across a guard transition or the first
  // idle tick after a rise. Check actual loss, not just a combo flag.
  if (!repeat && !includePrefix &&
      ['251-257-1', '266-560-1', '275-277-1', '408-420-1', '412-420-1', '242-239-1'].includes(v.k)) {
    assert.deepEqual([observed.first, observed.second], [v.first, v.second], v.k)
    const losses = r => r.events.filter(e => e[4]).map(e => e[4])
    assert.deepEqual(losses(observed), losses(v), v.k)
    if (v.k !== '242-239-1') assert.ok(observed.events.some(e => e[1] && e[5]), v.k)
  }
  if (v.k === '304-374-1' && v.run !== 'later') {
    // A forward roll followed by a parry can still take the closing
    // blow. The other measured roll must remain clear of the weapon.
    assert.equal(observed.second, v.second)
    if (v.second) {
      assert.ok(observed.blocked)
      assert.deepEqual(observed.events.filter((h) => h[1] && h[4]).map((h) => h[2]), [375])
    }
  }
  if (repeat) {
    if (v.run !== 'later' && ['266-560-1', '269-273-1', '315-317-1', '407-416-1'].includes(v.k)) {
      assert.deepEqual([observed.first, observed.second, observed.blocked],
        [v.first, v.second, v.blocked], v.run + ' ' + v.k)
    }
    output.push({ ref: v, strict, npc, observed })
    continue
  }
  if (['250-259-1', '298-297-1', '305-565-1', '319-317-1', '433-568-1',
       '296-374-1', '298-374-1', '306-374-1'].includes(v.k)) {
    assert.deepEqual([strict.first, strict.second, strict.blocked], [v.first, v.second, v.blocked], v.k)
    assert.deepEqual(strict.events.filter((e) => e[4]).map((e) => e[4]),
      v.events.filter((e) => e[4]).map((e) => e[4]), v.k)
  }
  // Hold the measured movement/contact results separately from
  // the raw keyboard traces. A blocked contact still counts as zero HP.
  if (!includePrefix && ['299-309-1', '300-374-1', '300-572-1', '438-434-1', '442-443-1'].includes(v.k)) {
    assert.deepEqual([observed.first, observed.second], [v.first, v.second], v.k)
    if (v.k === '442-443-1') {
      assert.ok(Math.abs(observed.gap[1] - v.gap[1]) < 5)
      const strike = observed.events.find(e => e[1] && e[4])
      assert.ok(Math.abs(strike[0] - v.events.at(-1)[0]) <= 1000 / 60)
    }
    if (v.k === '300-572-1') {
      assert.deepEqual(observed.events.filter(e => e[4]).map(e => [e[2], e[4]]),
        v.events.filter(e => e[4]).map(e => [e[2], e[4]]))
    }
  }
  // Close-range pursuit. Retain the actual 177 roll and the finishing
  // thrust's 110 reaction. A first-swing hit with the same HP is different.
  if (v.k === '290-288-1') {
    assert.ok(Math.abs(observed.gap[1] - v.gap[1]) < 1)
    assert.ok(observed.reactions.some(([, pose]) => pose === 177))
    assert.deepEqual(observed.events.map((e) => e.slice(2, 5)), v.events.map((e) => e.slice(2, 5)))
  }
  if (v.k === '563-292-1') {
    assert.ok(observed.maxHeight[0] > 95 && observed.maxHeight[0] < 126)
    assert.deepEqual([observed.first, observed.second], [v.first, v.second])
  }
  if (includePrefix && v.k === '273-561-1') {
    assert.ok(observed.reactions.some(([, pose]) => pose === 17))
    assert.deepEqual([observed.first, observed.second], [0, 0])
  }
  if (v.k === '256-370-1') {
    assert.ok(Math.abs(strict.delta[0] - v.delta[0]) < 12)
    assert.deepEqual([observed.first, observed.second], [v.first, v.second])
  }
  if (v.k === '461-463-1') assert.ok(strict.blocked && clean(npc))
  output.push({ ref: v, strict, npc, observed })
}
if (releaseFile) writeFileSync(releaseFile, JSON.stringify(releases))
assert.equal(scene.children.length, 0)
for (const run of Object.keys(groups)) {
  const batch = repeat || followups ? output.filter(({ ref }) => ref.run === run) : output
  for (const mode of ['strict', 'npc', 'observed']) {
    const count = (predicate) => batch.filter(({ ref, [mode]: r }) => predicate(ref, r)).length
    console.log(run, mode, {
      sameDual: count((a, b) => dual(a) && dual(b)),
      sameFirstContact: count((a, b) => clean(a) && clean(b)),
      nativeOnly: count((a, b) => dual(a) && !dual(b)),
      webOnly: count((a, b) => !dual(a) && dual(b)),
    })
  }
}
const dest = process.argv.find((s) => s.startsWith('--output='))
if (dest) writeFileSync(dest.slice(9), JSON.stringify(output))
if (scanFile) writeFileSync(scanFile, JSON.stringify(scans))
