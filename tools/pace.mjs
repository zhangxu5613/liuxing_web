import { createClient } from './game-client.mjs'
import { records } from './combo-lab.mjs'
import { chainTarget, weapons, listFor, edition } from './harness.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const [filename, group = '012345678', source, filter] = process.argv.slice(2)
// Optional external argument is the 9.07 VM probe output. Samples retain
// click times and observed poses, but only the configured directional pace.
assert.equal(edition, '9.07')
assert.match(group, /^[0-8]+$/)
const original = new Map()
if (source && source !== '-') {
  for (const t of JSON.parse(readFileSync(source)).sort((a, b) => a.try - b.try)) {
    if (!t.error && t.d === 24 && !original.has(t.k)) original.set(t.k, t)
  }
}
const rows = records.map((r) => ({ ...r, key: r.id + '-' + r.next.id }))
for (const from of [412, 413]) {
  const route = records.find((r) => r.id === from).route
  for (let spare = 0; spare < 9; spare++)
    if (spare !== 7) {
      for (const [seq, request, , cost = 0] of [
        ['', weapons[spare].light[0]],
        ...listFor(spare, 0),
      ]) {
        const id = chainTarget(from, request)
        if (id)
          rows.push({
            w: 7,
            spare,
            route,
            key: from + '-' + id + '-' + spare,
            id: from,
            next: { seq, id, cost },
          })
      }
    }
}
let now = 0
const results = []
const selection = filter ? new Set(JSON.parse(readFileSync(filter))) : null
const frame = (ms) => Math.round(ms * 0.06)
for (const w of [...group].map(Number)) {
  const client = await createClient(0, w, 'localhost', false, new Map(), undefined, {
    now: () => now,
  })
  const { el, g, key, press, window } = client
  el('train').onclick()
  const cache = new Map()
  // Each route starts at full rage. Only issue key and mouse events from here on.
  function trial(row, period, clicks, scan = false, vm = null, guard = false) {
    const route = row.route,
      op = route[0]
    press('KeyT')
    const { a, b } = g
    if (w === 7) a.spare = row.spare ?? -1
    if (vm?.spawn) {
      const [x, y, u, v, yaw] = vm.spawn
      a.reset(x, y, Math.atan2(u - x, v - y))
      b.reset(u, v, (yaw * Math.PI) / 180)
      g.alignCamera()
    } else {
      a.reset(0, 0, 0)
      b.reset(0, 24, Math.PI)
    }
    a.rage = 100
    if (guard) press('KeyB')
    let f = 0,
      active = false,
      begin = null,
      first = null,
      last = null
    const poses = [],
      inputs = [],
      hits = [],
      events = []
    const tick = a.tick.bind(a)
    a.tick = (input, other) => {
      const old = a.id
      if (active && input.command && input.command !== 'jump')
        inputs.push([f, input.command, old, +!!a.linkWindow, a.rage])
      tick(input, other)
      if (active && a.state === 'attack' && (old !== a.id || !a.time)) {
        poses.push([f, a.id])
        if (poses.length === route.length && a.id === row.id) begin = f
      }
    }
    const mouse = (down) =>
      window.dispatchEvent(
        Object.assign(new window.Event(down ? 'mousedown' : 'mouseup'), { button: 0 }),
      )
    function send(at, seq, mouseClick = false) {
      for (const [i, c] of [...seq].entries()) {
        const down = at - (seq.length - i) * period + Math.floor(period / 3)
        events.push(
          [down, 'Key' + c, true],
          [down + Math.max(1, Math.floor(period / 2)), 'Key' + c, false],
        )
      }
      events.push(
        [at, mouseClick ? 'click' : 'KeyJ', true],
        [at + 1, mouseClick ? 'click' : 'KeyJ', false],
      )
    }
    function step() {
      now += 1000 / 60
      while (events.length && events[0][0] <= f) {
        const [, code, down] = events.shift()
        if (code === 'click') mouse(down)
        else key(code, down)
      }
      const hp = b.hpUnits
      g.tick()
      if (active && hp > b.hpUnits) hits.push([f, a.id, hp - b.hpUnits])
      if (++f > 2400) throw Error('timeout ' + row.key)
    }
    if (op.start) {
      send(2 * period, op.start === 1 ? 'A' : 'SS')
      while (events.length || a.state === 'attack') step()
      if (a.rig.form !== op.start) throw Error('stance ' + row.key)
    }
    const initialDamage = a.damageUnits
    active = true
    const retry = vm?.try % 4
    const jumpMs =
      vm?.try >= 2 && [235, 533].includes(op.id)
        ? [404, 364, 435, 398][retry]
        : [540, 485, 566, 390][retry]
    const jump = op.air ? (vm ? frame(jumpMs - 81) : 26) : 0
    const opener = Math.max(3 * period + 2, jump + 6)
    f = -opener
    if (op.air) events.push([-jump - 5, 'Space', true], [-jump, 'Space', false])
    let i = 0
    for (const x of [...route, row.next]) {
      if (!x.auto && i < clicks.length) send(clicks[i++], x.seq, (i + period) % 2 === 1)
    }
    events.sort((a, b) => a[0] - b[0])
    const end = clicks.at(-1)
    do {
      step()
      if (scan && begin !== null) {
        if (a.id !== row.id || a.state !== 'attack') break
        if (a.linkWindow) {
          first ??= f
          last = f
        }
      }
    } while (f <= end + 1 || a.state === 'attack' || a.jumps)
    if (guard) press('KeyB')
    if (scan) return { first, last }
    const path = poses.map((p) => p[1])
    const root = route.every((x, j) => path[j] === x.id)
    const change = root && poses[route.length]?.[1] === row.next.id ? poses[route.length][0] : null
    const final = inputs.at(-1)
    function classify() {
      if (!root) return 'prefix'
      if (!final || final[0] < end) return 'noInput'
      if (final[2] !== row.id) return change !== null ? 'newOpener' : 'otherPose'
      if (!final[3]) return 'window'
      if (change !== null) return 'ok'
      if (final[4] < row.next.cost) return 'rage'
      return final[1] !== '@' + row.next.id ? 'wrongCommand' : 'notLinked'
    }
    const status = classify()
    const damage = [0, 0]
    if (root)
      for (const [at, , amount] of hits)
        if (at >= begin) damage[+(change !== null && at >= change)] += amount
    assert.equal(
      a.damageUnits,
      hits.reduce((sum, h) => sum + h[2], 0) + initialDamage,
      row.key + ' damage',
    )
    return { status, begin, click: end, change, poses, inputs, damage, hits }
  }
  function plan(r, period, part) {
    // Scan each prefix from a fresh start, then replay the complete route.
    // The first direction may arrive after a click within the same tick.
    const clicks = [0]
    let scan
    for (let n = 1; n <= r.route.length; n++) {
      const route = r.route.slice(0, n),
        id = route.at(-1).id
      const next = r.route[n] ?? r.next
      if (next.auto) continue
      const key = JSON.stringify([period, r.spare, route, clicks])
      if (!cache.has(key)) cache.set(key, trial({ ...r, route, id }, period, clicks, true))
      scan = cache.get(key)
      if (scan.first == null) return null
      const want = scan.first + Math.round((scan.last - scan.first) * part)
      clicks.push(
        Math.max(
          want,
          clicks.at(-1) + Math.max(2, period * next.seq.length - Math.floor(period / 3)),
        ),
      )
    }
    return { clicks, scan }
  }
  const start = results.length
  for (const row of rows.filter((r) => r.w === w && (!selection || selection.has(r.key)))) {
    const item = {
      key: row.key,
      w,
      limited: !!row.limited,
      spare: row.spare,
      path: [...row.route, row.next].map((x) => x.id),
      seq: [...row.route, row.next].map((x) => (x.auto ? null : x.seq)),
      air: row.route.some((x) => x.air) || !!row.next.air,
    }
    for (const [tag, period, part] of [
      ['fast', 2, 0.08],
      ['normal', 5, 0.42],
      ['slow', 8, 0.78],
    ]) {
      const p = plan(row, period, part)
      item[tag] = p
        ? { ...trial(row, period, p.clicks), bounds: [p.scan.first, p.scan.last] }
        : { status: 'noPlan' }
    }
    if (original.size && row.spare === undefined)
      for (const guard of row.limited ? [0] : [0, 1]) {
        const vm = original.get(row.key + '-' + guard)
        assert.ok(vm, 'Missing VM sample ' + row.key + '-' + guard)
        assert.deepEqual(item.path, vm.path)
        const clicks = vm.commands.map((x) => x[1]).filter((x) => x !== null)
        const exact = clicks.map((x) => frame(x - clicks[0]))
        const period = [8, 9, 6, 7][vm.try % 4]
        const v = trial(row, period, exact, false, vm, guard)
        const sample = (item['vm' + guard] = {
          ...v,
          original: [vm.input, vm.change, vm.first, vm.second],
          attempt: vm.try,
          guard,
          exact,
        })
        // Preserve the unmodified click replay. To diagnose phase drift, also
        // replay failed routes with each recorded click relative to the onset
        // of its source pose. Never clamp a click to the game's valid window.
        if (v.status !== (row.limited ? 'rage' : 'ok')) {
          const relative = [0]
          let prev = v
          for (let j = 1; j < vm.commands.length; j++) {
            const click = vm.commands[j][1]
            if (click === null) continue
            const offset = frame(click - vm.commands[j - 1][2])
            const origin =
              prev.poses[j - 1]?.[1] === vm.path[j - 1]
                ? prev.poses[j - 1][0]
                : item.normal.poses[j - 1][0]
            relative.push(origin + offset)
            if (j < vm.commands.length - 1) prev = trial(row, period, relative, false, vm, guard)
          }
          sample.relative = {
            ...trial(row, period, relative, false, vm, guard),
            schedule: relative,
          }
        }
      }
    results.push(item)
  }
  console.log(
    w,
    results.length - start,
    ...['fast', 'normal', 'slow', 'vm0', 'vm1'].map(
      (k) => results.slice(start).filter((x) => x[k]?.status === 'ok').length,
    ),
  )
  if (filename && filename !== '-') writeFileSync(filename, JSON.stringify(results))
}

if (group === '012345678' && !selection) {
  assert.equal(records.length, 1436)
  assert.equal(results.length, 1616)
  assert.equal(new Set(results.map((r) => r.key)).size, results.length)
  assert.equal(results.filter((r) => r.limited).length, 50)
}
for (const r of results)
  for (const k of ['fast', 'normal', 'slow']) {
    const v = r[k]
    const bell = k === 'fast' && ['567-325', '567-566'].includes(r.key)
    assert.equal(v.status, r.limited && !bell ? 'rage' : 'ok', JSON.stringify([r.key, k, v]))
    assert.equal(v.inputs.at(-1)[2], r.path.at(-2), r.key + ' source')
    assert.ok(v.inputs.at(-1)[3], r.key + ' window')
  }
