// 9.07.16 sn13. Actual left-click times, planned direction key intervals,
// measured starting points and an ordinary locked-on training opponent.
// No pose assignment, correction of fighter positions or retry on a miss.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '../game-client.mjs'

// The additional runs log all input edges at the VM, including WASD.
// Keep the 229 archived trials separate and never retry a mismatch.
const retakes = process.argv.includes('--retakes')
const crosscheck = process.argv.includes('--crosscheck')
// The contact series uses monotonic host send times. Two distinct key
// edges can otherwise share a guest sample when its log pauses.
const contact = process.argv.includes('--contact')
const pursuit = process.argv.includes('--pursuit')
const recovery = process.argv.includes('--recovery')
const continuity = process.argv.includes('--continuity')
// 70 repeats of disputed runs and 48 paired timing controls. The log
// records actual key sends relative to the first input of each trial.
const sword = process.argv.includes('--sword')
// Keep the 59 disputed runs separate from repeated inputs and timing controls.
const reentry = process.argv.includes('--reentry')
const more = reentry || sword || continuity || recovery || pursuit || contact || crosscheck || retakes || process.argv.includes('--four-vms')
const file = reentry ? 'guard-reentry.json' : sword ? 'guard-sword.json' : continuity ? 'guard-continuity.json' : recovery ? 'guard-recovery.json' : pursuit ? 'guard-pursuit.json' : contact ? 'guard-contact.json' : crosscheck ? 'guard-crosscheck.json' : retakes ? 'guard-retakes.json' : more ? 'guard-trials.json' : 'guard-buttons.json'
const trials = JSON.parse(readFileSync(new URL(file, import.meta.url)))
// Offset the same input trace relative to the 60 Hz simulation clock.
// Durations and the start positions stay fixed, even when the route fails.
const phase = Number(process.argv.find((s) => s.startsWith('--phase='))?.slice(8) ?? 0)
assert.ok(phase >= 0 && phase < 1000 / 60)
// The game randomizes frontal parry poses offline. Use the same default
// as combo-lab, and allow the other three variants to be replayed.
const variant = Number(process.argv.find(s => s.startsWith('--variant='))?.slice(10) ?? 0)
assert.ok(Number.isInteger(variant) && variant >= 0 && variant < 4)
const edges = JSON.parse(readFileSync(new URL('guard-prefix.json', import.meta.url)))
const includePrefix = process.argv.includes('--prefix-guard')
const tick = (ms) => Math.round(ms * 0.06)
const dual = (r) => r.first > 0 && r.second > 0
const output = []
if (retakes || crosscheck || contact || pursuit || recovery || continuity || sword || reentry) assert.ok(!includePrefix, 'Retakes use the original reactive guard input')
assert.equal(trials.length, reentry ? 115 : sword ? 118 : continuity ? 123 : recovery ? 112 : pursuit ? 130 : contact ? 137 : crosscheck ? 122 : retakes ? 86 : more ? 219 : 229)
if (more) {
  const ids = (label) => trials.filter(v => v.label === label).map(v => v.k).sort()
  assert.equal(new Set(trials.map(v => v.vm)).size, 4)
  assert.equal(new Set(trials.map(v => v.label + '/' + v.k)).size, trials.length)
  if (reentry) {
    const groups = { regressed: 4, miss: 14, extra: 36, archive: 5, same: 12, standing: 12, phase: 32 }
    for (const [group, count] of Object.entries(groups))
      assert.equal(trials.filter(t => t.group === group).length, count)
    const sources = trials.slice(0, 59).map(t => t.source)
    assert.equal(new Set(sources).size, 59)
    for (const source of sources.slice(0, 4)) {
      const samples = trials.filter(t => t.source === source)
      for (const group of ['same', 'standing'])
        assert.equal(samples.filter(t => t.group === group && !!t.guard === (group === 'same')).length, 3)
    }
    for (const move of ['266-560-1', '275-277-1'])
      for (let shift = 0; shift < 4; shift++)
        assert.equal(trials.filter(t => t.group === 'phase' && t.k === move && t.shift === shift).length, 4)
    for (const { keys } of trials)
      assert.ok(keys.every(([, t, d], i) => d > 0 && (i ? t >= keys[i - 1][1] : t === 0)))
  } else if (sword) {
    assert.equal(trials.filter(v => v.group === 'repeat').length, 70)
    const timing = trials.filter(v => v.group === 'timing')
    assert.equal(timing.length, 48)
    for (const move of ['266-560-1', '275-277-1'])
      assert.equal(timing.filter(v => v.k === move).length, 24)
    assert.equal(trials.filter(v => !v.guard).length, 7)
    for (const { keys } of trials)
      assert.ok(keys.every(([, t, d], i) => d > 0 && (i ? t >= keys[i - 1][1] : t === 0)))
  } else if (continuity) {
    const main = ids('priorityf')
    assert.equal(main.length, 14)
    for (const label of ['crosscheckf', 'replicaf', 'holdoutf']) assert.deepEqual(ids(label), main)
    const focus = ['251-257-1', '266-560-1', '275-277-1', '300-572-1', '408-420-1',
      '412-420-1', '563-292-1']
    for (const label of ['earlyf', 'latef', 'idle37f', 'brieff', 'longf']) assert.deepEqual(ids(label), focus)
    for (const label of ['fixed1f', 'fixed2f', 'fixed3f', 'fixed4f'])
      assert.deepEqual(ids(label), [...focus, '287-292-1'].sort())
    for (const v of trials) {
      assert.equal(!!v.guard, v.label !== 'idle37f')
      assert.ok(v.keys.every(([, t, d], i) => d > 0 && (!i || t >= v.keys[i - 1][1])))
    }
  } else if (recovery) {
    const main = ids('prioritye')
    assert.equal(main.length, 19)
    for (const label of ['crosschecke', 'replicae', 'holdoute']) assert.deepEqual(ids(label), main)
    const focus = ['249-371-1', '251-257-1', '266-560-1', '275-277-1', '300-572-1',
      '408-420-1', '412-420-1', '442-443-1', '563-292-1']
    for (const label of ['earlye', 'latee', 'idle37e', 'idle38e']) assert.deepEqual(ids(label), focus)
    for (const { keys } of trials)
      assert.ok(keys.every(([, t, d], i) => d > 0 && (!i || t >= keys[i - 1][1])))
  } else if (pursuit) {
    const main = ids('priorityd')
    assert.equal(main.length, 25)
    for (const label of ['crosscheckd', 'replicad', 'holdoutd']) assert.deepEqual(ids(label), main)
    const focus = ['232-233-1', '273-561-1', '298-306-1']
    for (const label of ['closed', 'wided']) assert.deepEqual(ids(label), focus)
    const variants = [...focus, '249-371-1', '300-572-1', '563-292-1'].sort()
    for (const label of ['earlyd', 'lated', 'idle37d', 'idle38d']) assert.deepEqual(ids(label), variants)
    for (const { keys } of trials)
      assert.ok(keys.every(([, t, d], i) => d > 0 && (i ? t > keys[i - 1][1] : t >= 0)))
  } else if (contact) {
    assert.equal(ids('priorityc').length, 31)
    assert.deepEqual(ids('priorityc'), ids('crosscheckc'))
    assert.deepEqual(ids('priorityc'), ids('replicac'))
    assert.equal(ids('earlyc').length, 8)
    assert.deepEqual(ids('earlyc'), ids('latec'))
    assert.equal(ids('idle37c').length, 10)
    assert.deepEqual(ids('idle37c'), ids('idle38c'))
    assert.deepEqual(ids('closec'), ['273-561-1', '275-277-1', '321-566-1', '407-415-1'])
    assert.deepEqual(ids('closec'), ids('widec'))
    for (const { keys } of trials)
      assert.ok(keys.every(([, t, d], i) => d > 0 && (i ? t > keys[i - 1][1] : t >= 0)))
  } else if (crosscheck) {
    assert.equal(ids('vmpriority').length, 41)
    assert.deepEqual(ids('vmpriority'), ids('vmcrosscheck'))
    assert.equal(ids('vmearly').length, 9)
    for (const label of ['vmlate', 'idle37b', 'idle38b']) {
      assert.deepEqual(ids('vmearly'), ids(label))
    }
    for (const label of ['vmclose', 'vmwide']) {
      assert.deepEqual(ids(label), ['232-233-1', '275-277-1'])
    }
  } else if (retakes) {
    assert.equal(ids('priority').length, 46)
    assert.equal(ids('early').length, 15)
    assert.deepEqual(ids('early'), ids('late'))
    assert.equal(ids('idle37').length, 5)
    assert.deepEqual(ids('idle37'), ids('idle38'))
    for (const k of ids('early')) assert.ok(ids('priority').includes(k))
  } else {
    assert.equal(ids('out').length, 49)
    assert.deepEqual(ids('out'), ids('second'))
    assert.equal(ids('idleAll').length, 58)
    assert.deepEqual(ids('idle1'), ids('idle2'))
    assert.deepEqual(ids('idle3'), ids('idle4'))
    assert.deepEqual(ids('probe1'), ids('probe2'))
  }
  for (const v of trials) {
    if (!sword && !reentry) assert.equal(!!v.guard, !v.label.startsWith('idle'))
    assert.equal(v.path.slice(-2).join('-') + '-1', v.k)
    for (const part of [0, 1]) {
      const amount = v.events.filter(e => e[1] === part).reduce((sum, e) => sum + e[4], 0)
      assert.equal(amount, part ? v.second : v.first)
    }
  }
}
let time = 0
for (const w of new Set(trials.map((v) => v.w))) {
  const { g, el, press, key, window } = await createClient(
    0, w, 'localhost', false, new Map(), undefined, { now: () => time },
  )
  el('train').onclick()
  let guard = false, held = false
  for (const v of trials.filter((u) => u.w === w)) {
    press('KeyT')
    const { a, b } = g
    if (w === 7) a.spare = -1
    const [x, y, u, z, yaw] = v.spawn
    a.reset(x, y, -Math.PI / 2)
    b.reset(u, z, (yaw * Math.PI) / 180)
    a.guardVariant = variant
    a.rage = 100
    g.alignCamera()
    if (!g.isLocked) press('KeyQ')
    assert.ok(g.isLocked, v.k)
    if (held) press('KeyN')
    else if (guard) press('KeyB')
    guard = held = false
    const run = { valid: 'first', confirm: 'repeat' }[v.label] ?? v.label
    const prefixMs = includePrefix ? (more ? v.prefixMs : edges[run + '/' + v.k]) : null
    const poses = [], hits = []
    const keys = v.keys.map(([c, t, duration]) => [c, tick(t + phase), Math.max(1, tick(duration))])
    const release = Math.max(...keys.map(([, t, d]) => t + d))
    const hp = b.hpUnits, start = time + 400
    for (let i = 0; i <= release + 400; i++) {
      time = start + (i * 1000) / 60
      // B enables the practice reaction for the next hit. The prefix is
      // required to finish before the two tested attacks are compared.
      const source = poses[v.path.length - 2 + v.extra]
      if (prefixMs != null && !held && source && i - source[1] >= tick(prefixMs)) {
        press('KeyN')
        held = true
      }
      if (!held && !guard && v.guard && hp - b.hpUnits >= v.skip) {
        press('KeyB')
        guard = true
      }
      for (const [c, t, d] of keys) {
        if (i !== t && i !== t + d) continue
        const down = i === t
        if (c === '!') {
          const event = new window.Event(down ? 'mousedown' : 'mouseup')
          window.dispatchEvent(Object.assign(event, { button: 0 }))
        } else key(c === ' ' ? 'Space' : 'Key' + c, down)
      }
      const before = b.hpUnits, pre = a.time, pid = a.id
      g.tick()
      if (a.state === 'attack' && (a.id !== pid || a.time < pre || a.id !== poses.at(-1)?.[0])) {
        poses.push([a.id, i, Math.round(a.p.distanceTo(b.p) * 10) / 10])
      }
      if (b.hpUnits < before) hits.push([a.id, i, before - b.hpUnits])
      if (i > release + 12 && a.state === 'idle') break
    }
    // The stance-change click is separate from the combo. Report the
    // whole path, including automatic exits, even when the route failed.
    const prefix = v.extra && poses[0]?.[0] === 430 ? 1 : 0
    const route = poses.slice(prefix, prefix + v.path.length)
    const same = v.path.every((p, i) => route[i]?.[0] === p)
    const amount = (i) => hits
      .filter(([, t]) => t >= route.at(i)[1] && (i === -1 || t < route.at(-1)[1]))
      .reduce((sum, [, , damage]) => sum + damage, 0)
    const first = same ? amount(-2) : null
    const second = same ? amount(-1) : null
    output.push({ k: v.k, label: v.label, poses, hits, same, first, second,
      sameDual: same && dual(v) === dual({ first, second }),
      sameDamage: same && first === v.first && second === v.second })
    // Same spawn, unmodified input edges. These standing controls used to
    // lose a hit after narrowing the guard contacts. Keep the original
    // guard assertions below, including misses on the other schedules.
    // Two independently recorded input schedules must still pass
    // through both poses. A missed second strike is not a refused move.
    if (!phase && !includePrefix && ['out', 'second'].includes(v.label) &&
        ['232-233', '263-272', '269-270', '287-292', '297-309', '302-309', '420-414', '465-472',
          '467-463', '559-370', '242-239'].includes(v.k.slice(0, -2))) {
      assert.ok(same, v.k)
      assert.equal(dual({ first, second }), dual(v), v.k)
      if (['269-270', '287-292', '302-309', '559-370', '242-239'].includes(v.k.slice(0, -2)))
        assert.deepEqual([first, second], [v.first, v.second], v.k)
    }
    if (!phase && !variant && !includePrefix && ['out', 'second'].includes(v.label) &&
        v.k === '275-277-1') {
      assert.ok(same && dual({ first, second }), v.k)
      assert.equal(first, v.first)
    }
    if (!phase && !includePrefix && v.label === 'idle' &&
        ['249-250-1', '249-371-1', '370-253-1', '408-417-1', '462-471-1'].includes(v.k)) {
      assert.ok(same && dual(v), v.k)
      assert.deepEqual([first, second], [v.first, v.second], v.k)
    }
    if (!phase && !includePrefix && v.label === 'idle3' &&
        ['249-250-1', '370-253-1'].includes(v.k)) {
      assert.ok(same && !dual(v), v.k)
      assert.deepEqual([first, second], [v.first, v.second], v.k)
    }
    if (!phase && !includePrefix && v.label === 'original' && v.priority) {
      assert.ok(same, v.k)
      if (['249-250', '298-309', '299-309', '370-253', '408-417', '432-433', '462-471', '462-472']
        .includes(v.k.slice(0, -2))) {
        assert.deepEqual([first, second], [v.first, v.second], v.k)
      }
      if (v.k === '300-572-1') {
        assert.ok(first === 0 && second > 0)
        // The four spin contacts are independent of the 573 finish.
        assert.deepEqual(hits.filter(h => h[0] === 572).map(h => h[2]), [31, 31, 31, 31])
      }
      if (v.k === '563-292-1') assert.equal(first, 0)
      if (v.k === '300-572-1' || v.k === '563-292-1')
        assert.deepEqual([first, second], [v.first, v.second], v.k)
    }
  }
}
if (!phase && retakes) {
  const missed = output.filter(r => r.same && !r.sameDual && !dual(r))
  assert.ok(missed.length <= 8, 'missed doubles: ' + missed.map(r => r.label + '/' + r.k))
  assert.ok(output.filter(r => r.same).length >= 85)
}
if (!phase && crosscheck) {
  const byLabel = new Map(output.map(r => [r.label + '/' + r.k, r]))
  for (const label of ['vmpriority', 'idle37b', 'idle38b']) {
    assert.ok(byLabel.get(label + '/263-272-1').same, label)
  }
  for (const id of ['251-257-1', '273-561-1']) {
    assert.ok(byLabel.get('vmpriority/' + id).same, id)
  }
  assert.ok(output.filter(r => r.same).length >= 121)
}
for (const label of new Set(output.map((r) => r.label))) {
  const sample = output.filter((r) => r.label === label)
  const counts = ['same', 'sameDual', 'sameDamage'].map((k) => sample.filter((r) => r[k]).length)
  console.log(label, sample.length, ...counts)
}
const misses = output.filter(r => r.same && !r.sameDual && !dual(r)).length
const extras = output.filter(r => r.same && !r.sameDual && dual(r)).length
const exact = output.filter(r => r.sameDamage).length
const wrongPath = output.filter(r => !r.same).length
// Guard the same unshifted input trace in both directions. Prevent an
// apparent gain from extra contacts or from losing two-hit routes.
if (!phase && !variant && (retakes || crosscheck)) {
  assert.ok(misses <= (retakes ? 5 : 9), 'missed doubles: ' + misses)
  assert.ok(extras <= (retakes ? 6 : 15), 'extra doubles: ' + extras)
  assert.ok(exact >= (retakes ? 51 : 65), 'exact damage: ' + exact)
}
if (reentry && !phase && !variant) {
  assert.equal(wrongPath, 0)
  assert.ok(misses <= 15, 'missed doubles: ' + misses)
  assert.ok(extras <= 33, 'extra doubles: ' + extras)
  assert.ok(exact >= 52, 'exact damage: ' + exact)
  assert.ok(output.find(t => t.label === 'round44-56')?.sameDual)
}
if (sword && !phase && !variant) {
  for (const id of [0, 2, 110, 126]) {
    const sample = output.find(r => r.label === 'round43-' + id)
    assert.ok(sample?.sameDual && dual(sample), 'lost sword follow-up ' + id)
    if (id !== 126) assert.ok(sample.sameDamage)
  }
  assert.equal(wrongPath, 0)
  assert.ok(misses <= 9, 'missed doubles: ' + misses)
  assert.ok(extras <= 36, 'extra doubles: ' + extras)
  assert.ok(exact >= 54, 'exact damage: ' + exact)
  for (const label of ['round43-1', 'round43-5', 'round43-8', 'round43-15',
    'round43-114', 'round43-130', 'round43-146'])
    assert.ok(output.find(r => r.label === label)?.sameDamage, label)
}
if (continuity && !phase && !variant) {
  assert.equal(wrongPath, 0)
  for (const [label, id] of [['priorityf', 275], ['crosscheckf', 275],
    ['holdoutf', 275], ['latef', 266], ['longf', 266]])
    assert.ok(output.find(r => r.label === label && r.k.startsWith(id + '-'))?.sameDamage, label + '/' + id)
  assert.ok(misses <= 15, 'missed doubles: ' + misses)
  assert.ok(extras <= 16, 'extra doubles: ' + extras)
  assert.ok(exact >= 64, 'exact damage: ' + exact)
}
if (recovery && !phase && !variant) {
  // Do not count an unrecognised route as an avoided false positive.
  assert.ok(wrongPath <= 3, 'changed paths: ' + wrongPath)
  assert.ok(misses <= 10, 'missed doubles: ' + misses)
  // 304→565 now follows the latest 9.07 archive on one reactive edge.
  assert.ok(extras <= 16, 'extra doubles: ' + extras)
  assert.ok(exact >= 66, 'exact damage: ' + exact)
  for (const id of ['249-371-1', '266-560-1', '275-277-1']) {
    assert.ok(output.find(r => r.label === 'prioritye' && r.k === id).sameDamage, id)
  }
}
if (pursuit && !phase && !variant) {
  assert.ok(wrongPath <= 1, 'changed paths: ' + wrongPath)
  // Keep the latest 304→565 reactive edge visible in the report.
  assert.ok(misses <= 16, 'missed doubles: ' + misses)
  assert.ok(extras <= 21, 'extra doubles: ' + extras)
  assert.ok(exact >= 70, 'exact damage: ' + exact)
  const byLabel = new Map(output.map(r => [r.label + '/' + r.k, r]))
  // All four captures agreed on reach for these two pursuits,
  // though the number of sword and hammer contacts varied.
  for (const label of ['priorityd', 'crosscheckd', 'replicad', 'holdoutd']) {
    for (const id of ['273-561-1', '319-566-1'])
      assert.ok(byLabel.get(label + '/' + id).sameDual, label + '/' + id)
  }
  for (const label of ['priorityd', 'wided'])
    assert.ok(byLabel.get(label + '/232-233-1').sameDamage, label)
  for (const label of ['priorityd', 'crosscheckd', 'holdoutd'])
    assert.ok(byLabel.get(label + '/298-306-1').sameDamage, label)
}
if (contact && !phase && !variant) {
  assert.equal(wrongPath, 0)
  assert.ok(misses <= 15, 'missed doubles: ' + misses)
  assert.ok(extras <= 24, 'extra doubles: ' + extras)
  assert.ok(exact >= 74, 'exact damage: ' + exact)
  const byLabel = new Map(output.map(r => [r.label + '/' + r.k, r]))
  for (const label of ['priorityc', 'crosscheckc']) {
    for (const id of ['407-415', '299-309', '304-565']) {
      const key = label + '/' + id + '-1'
      assert.ok(byLabel.get(key).sameDamage, key)
    }
  }
}
console.log({ variant, phase, trials: output.length, misses, extras, wrongPath, exact })
const dest = process.argv.find((s) => s.startsWith('--output='))
if (dest) writeFileSync(dest.slice(9), JSON.stringify(output))
