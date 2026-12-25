import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createClient } from './game-client.mjs'
import { duel, edition, idle, skies, V } from './harness.mjs'

const vm = JSON.parse(readFileSync('tools/vm907/jumps.json'))
const original = edition === '9.07'
let maxError = 0
for (const [wi, sample] of vm.weapons.entries()) {
  const { a, b, end } = duel(0, wi, 200)
  for (const [kind, expected] of Object.entries(sample)) {
    a.reset(0, 0, 0)
    const high = !kind.startsWith('tap')
    const second = { tap2: 11, high2: 21, fall2: 43, jumpA2: 29 }[kind]
    const strike = { tapA: 4, highA: 21, jumpA2: 20 }[kind]
    const poses = []
    let peak = 0,
      launches = 0
    for (let i = 0; i < 190; i++) {
      const jumpHeld =
        (high && (kind === 'hold' ? i < 86 : i < 11)) ||
        (i >= second && i < second + (kind === 'high2' ? 13 : 4))
      const command =
        i === 0 || i === second
          ? 'jump'
          : i === strike
            ? '@' + skies[wi][0][1]
            : kind === 'jumpE' && i === 22
              ? 'switch'
              : ''
      const airborne = a.jumps
      a.tick({ ...idle, aim: 0, jumpHeld, command }, b)
      if (a.jumps && !airborne) launches++
      if ((a.state === 'attack' || a.state === 'switch') && poses.at(-1) !== a.id) poses.push(a.id)
      assert.ok(a.jumps <= 1)
      peak = Math.max(peak, a.jump)
    }
    assert.equal(launches, 1, wi + ' ' + kind)
    assert.equal(a.jump, 0)
    if (typeof expected === 'number') {
      const error = Math.abs(peak - expected)
      assert.ok(error < 2, [wi, kind, peak, expected].join(' '))
      maxError = Math.max(maxError, error)
    } else if (original) assert.deepEqual(poses, expected, wi + ' ' + kind)
  }
  end()
}
console.log(edition, '81 ordinary jump checks. Max peak deviation', maxError.toFixed(2))

// Keep the release/hold deadline. A late press may resolve on the ground,
// while an early hold must not create a jump when the fighter finally lands.
for (const at of [8, 24, 33, 37]) {
  const { a, b, end } = duel(0, 2, 200)
  let rises = 0
  for (let i = 0; i < 135; i++) {
    const v = a.vz
    a.tick({ ...idle, command: !i || at === i ? 'jump' : '', jumpHeld: i >= at }, b)
    if (v < a.vz && a.vz > 200) {
      assert.equal(a.jump, 0)
      rises++
    }
  }
  assert.equal(rises, at >= 33 ? 2 : 1)
  end()
}

function single(lead, release = 48, shift = 530, originalHold = false) {
  const { a, b, end } = duel(0, 8, 230)
  let renewals = 0
  for (let i = 0; i < 140; i++) {
    const t = i - 32
    const shiftPress = !originalHold && t === -lead
    const command = !i ? 'jump' : !t ? '@' + shift : shiftPress ? 'jump' : ''
    const held = originalHold || i < 10 || (t >= -lead && t < release)
    const before = a.id
    a.tick({ ...idle, command, jumpHeld: held, jumpAttack: shiftPress && !t, aim: 0 }, b)
    if (before === shift && a.id === 151 && a.vz > 0 && a.jump > 0) renewals++
  }
  assert.equal(a.jump, 0)
  end()
  return renewals
}
for (const [ms, win] of vm.leadMsAndRelaunch)
  assert.equal(single(Math.round(ms * 0.06)), Number(win), ms + ' ms')
for (const shift of [530, 531, 532, 533]) {
  assert.equal(single(0, 44, shift), 1)
  assert.equal(single(3, 44, shift), 1)
  assert.equal(single(3, 17, shift), 0)
  assert.equal(single(-3, 44, shift), 0)
  assert.equal(single(3, 44, shift, true), 0)
}
assert.equal(single(3, 45, 478), 0)

// At a fast cadence the release and new jump may straddle the last
// rendered frame of 532. A hold or a press before that exit is not a
// fresh jump for 531. A physical press on the exit frame is.
for (const edge of [-1, 63, 64, 65]) {
  const { a, b, end } = duel(0, 8, 230)
  let rises = 0
  for (let i = 0; i < 190; i++) {
    const command = !i || i === 29 || i === edge ? 'jump' : i === 32 ? '@532' : i === 68 ? '@531' : ''
    const last = a.id
    a.tick({ ...idle, command, jumpHeld: i < 10 || (i >= 29 && i <= 110), aim: 0 }, b)
    if ((last === 532 || last === 531) && a.id === 151 && a.vz > 0) rises++
  }
  assert.equal(rises, edge >= 64 ? 2 : 1, 'press at tick ' + edge)
  assert.equal(a.jump, 0)
  end()
}

// Actual browser handlers, with opposing inputs left untouched. Repeating
// the command must renew the launch without resetting position mid-flight.
const c = await createClient(0, 8)
const { g, key, press, el, window } = c
el('train').onclick()
const mouse = (down) =>
  window.dispatchEvent(
    Object.assign(new window.Event(down ? 'mousedown' : 'mouseup'), { button: 0 }),
  )
function commands(sample) {
  const events = [
    [0, 'Space', true],
    [sample.release ?? 183, 'Space', false],
  ]
  for (const [n, id] of sample.ids.entries()) {
    const direction = 'Key' + 'WDAS'[id - 530]
    const attack = n % 2 ? 'Mouse0' : 'KeyJ'
    const times =
      sample.times?.[n] ?? [236, 298, 354, 417, 472, 482, 628, 1169].map((t) => t + n * 1000)
    const keys = [direction, direction, direction, 'Space', attack, direction, attack, 'Space']
    times.forEach((ms, i) => events.push([ms, keys[i], [0, 2, 3, 4].includes(i)]))
  }
  return events
}
g.eye.fov = 47
g.eye.aspect = 16 / 9
g.eye.near = 1
g.eye.far = 2000
g.eye.updateProjectionMatrix()
// Exercise the far plane with a full minute of alternating shifts. This
// is a web stress test, independent of the measured 4–8 shift sequences.
const longFlight = { ids: Array.from({ length: 60 }, (_, i) => (i % 2 ? 531 : 532)), renewals: 60 }
for (const [index, sample] of [...vm.flight, longFlight].entries()) {
  press('KeyT')
  if (g.isLocked === (index === 1)) press('KeyQ')
  assert.equal(g.isLocked, index !== 1)
  let peak = 0,
    rises = 0
  const actual = []
  const events = commands(sample)
  for (let i = 0; i < sample.ids.length * 60 + 400; i++) {
    while (events.length && Math.round(events[0][0] * 0.06) <= i) {
      const [, code, down] = events.shift()
      if (code === 'Mouse0') mouse(down)
      else key(code, down)
    }
    const last = g.a.id
    g.tick()
    g.view(1 / 60)
    if (g.a.id !== last && g.a.id >= 530 && g.a.id <= 533) actual.push(g.a.id)
    if (last >= 530 && last <= 533 && g.a.id === 151 && g.a.vz > 0 && g.a.jump > 0) rises++
    if (g.a.jump > 100) {
      const point = g.a.p
        .clone()
        .add(new V(0, 0, g.a.jump + 20))
        .project(g.eye)
      assert.ok(
        Math.abs(point.y) < 1 && Math.abs(point.x) < 1 && Math.abs(point.z) < 1,
        'off camera ' + [index, i, point.x, point.y, point.z],
      )
    }
    peak = Math.max(peak, g.a.jump)
  }
  console.log(
    'Shift series',
    index,
    'rises',
    rises,
    'peak',
    peak.toFixed(1),
    'VM',
    sample.peak ?? 'web only',
  )
  assert.deepEqual(actual, sample.ids)
  assert.equal(rises, sample.renewals)
  if (sample.peak) assert.ok(Math.abs(peak - sample.peak) < sample.ids.length * 6)
  else assert.ok(peak > 2400)
  assert.equal(g.a.jump, 0)
}
console.log(
  edition,
  'Timing, interruption, landing, four shift directions and aerial camera passed',
)
