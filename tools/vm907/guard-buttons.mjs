// 9.07.16 sn13. Actual left-click times, planned direction key intervals,
// measured starting points and an ordinary locked-on training opponent.
// No pose assignment, correction of fighter positions or retry on a miss.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '../game-client.mjs'

// The additional runs log all input edges at the VM, including WASD.
// Keep the 229 archived trials separate and never retry a mismatch.
const more = process.argv.includes('--four-vms')
const file = more ? 'guard-trials.json' : 'guard-buttons.json'
const trials = JSON.parse(readFileSync(new URL(file, import.meta.url)))
// Offset the same input trace relative to the 60 Hz simulation clock.
// Durations and the start positions stay fixed, even when the route fails.
const phase = Number(process.argv.find((s) => s.startsWith('--phase='))?.slice(8) ?? 0)
assert.ok(phase >= 0 && phase < 1000 / 60)
const edges = JSON.parse(readFileSync(new URL('guard-prefix.json', import.meta.url)))
const includePrefix = process.argv.includes('--prefix-guard')
const tick = (ms) => Math.round(ms * 0.06)
const dual = (r) => r.first > 0 && r.second > 0
const output = []
assert.equal(trials.length, more ? 219 : 229)
if (more) {
  const ids = (label) => trials.filter(v => v.label === label).map(v => v.k).sort()
  assert.equal(new Set(trials.map(v => v.vm)).size, 4)
  assert.equal(new Set(trials.map(v => v.label + '/' + v.k)).size, trials.length)
  assert.equal(ids('out').length, 49)
  assert.deepEqual(ids('out'), ids('second'))
  assert.equal(ids('idleAll').length, 58)
  assert.deepEqual(ids('idle1'), ids('idle2'))
  assert.deepEqual(ids('idle3'), ids('idle4'))
  assert.deepEqual(ids('probe1'), ids('probe2'))
  for (const v of trials) {
    assert.equal(!!v.guard, !v.label.startsWith('idle'))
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
    }
  }
}
for (const label of new Set(output.map((r) => r.label))) {
  const sample = output.filter((r) => r.label === label)
  const counts = ['same', 'sameDual', 'sameDamage'].map((k) => sample.filter((r) => r[k]).length)
  console.log(label, sample.length, ...counts)
}
const dest = process.argv.find((s) => s.startsWith('--output='))
if (dest) writeFileSync(dest.slice(9), JSON.stringify(output))
