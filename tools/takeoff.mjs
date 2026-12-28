// Feed the browser's event queue with edges on both sides of key-up.
// No pose injection. A is a click or the assigned keyboard attack.
import assert from 'node:assert/strict'
import { createClient } from './game-client.mjs'
import { books, edition, skies, weapons } from './harness.mjs'

let now = 0, trials = 0
const clock = { now: () => now }
for (const [w, commands] of skies.entries()) {
  const { g, el, window, key, press } = await createClient(
    0, w, 'localhost', false, new Map(), undefined, clock,
  )
  el('train').onclick()
  function run(seq, hold, gap, fps, mouse, prefix = false, held = false) {
    press('KeyT')
    const { a, b } = g
    a.reset(395.651, 380.604, -Math.PI / 2)
    b.reset(371.651, 380.604, Math.PI / 2)
    g.alignCamera()
    a.rage = 100
    const edges = []
    const tap = (t, k, width) => edges.push([t, k, true], [t + width, k, false])
    const jump = 40, strike = jump + hold + gap
    tap(jump, 'Space', hold)
    for (let j = 0; j < seq.length; j++) {
      const time = prefix && !j ? jump - 22 : strike - 27 * (seq.length - j)
      tap(time, 'Key' + seq[j], held && j === seq.length - 1 ? 48 : 21)
    }
    tap(strike, mouse ? 'Mouse0' : 'KeyJ', 27)
    edges.sort((a, b) => a[0] - b[0])
    const start = now + 150
    const blade = w === 2 && seq === 'S'
    const double = seq.length === 2 && seq[0] === seq[1]
    const step = edition === '9.07' && double && gap < 27
    const simultaneous = edition === '9.07' && gap === 0 && !!seq && !held
    const ground = step || simultaneous || (gap < 0 && (!seq || edition === '9.07'))
    const daggerDive = w === 4 && seq.length > 0
    const stop = blade ? 1200 : daggerDive ? 750 : 300
    let first, peak = 0, contact
    const original = a.tick
    a.tick = function (input, target) {
      original.call(this, input, target)
      if (a.state === 'attack' && !first) first = [a.id, a.jump, a.jumps]
      if (!step && a.state === 'hop') assert.fail('directional command lost to dodge')
      if (b.hpUnits !== 2000) contact = 2000 - b.hpUnits
      peak = Math.max(peak, a.jump)
    }
    for (let frame = 1; frame * 1000 / fps <= stop + 1e-6; frame++) {
      const t = frame * 1000 / fps
      while (edges.length && edges[0][0] <= t + 1e-6) {
        const [at, code, down] = edges.shift()
        now = start + at
        if (code === 'Mouse0') {
          const event = new window.Event(down ? 'mousedown' : 'mouseup')
          window.dispatchEvent(Object.assign(event, { button: 0 }))
        } else key(code, down)
      }
      now = start + t
      g.advanceCombat(1 / fps)
    }
    a.tick = original
    const label = [edition, w, seq, gap, fps, mouse, prefix, held].join('/')
    assert.ok(first, label)
    const expected = ground
      ? books[w].find(([pattern]) => pattern === seq)?.[1] ??
        books[w].find(([pattern]) => seq.endsWith(pattern))?.[1] ?? weapons[w].light[0]
      : commands.find(([s]) => s === seq)[1]
    assert.equal(first[0], expected, label)
    if (!seq && !ground && gap <= 16) {
      assert.equal(first[1], 0, label + ' rose before neutral attack')
      assert.equal(peak, 0, label + ' continued upward')
    }
    if (seq && gap <= 16) assert.ok(first[1] < 6, label + ' delayed takeoff ' + first[1])
    if (ground) assert.equal(first[2], 0, label)
    if (!ground && blade && gap <= 22) {
      assert.ok(peak >= 9 && peak < 16, label + ' blade height ' + peak)
      if (edition === '9.07') assert.equal(contact, 89, label)
    }
    if (!ground && daggerDive)
      assert.ok(peak > 34 && peak < 41, label + ' dagger height ' + peak)
    trials++
  }
  for (const [seq] of commands) {
    for (const fps of [30, 60, 144]) for (const mouse of [true, false]) {
      for (const gap of [-26, 0, 16, 22, 44, 66, 105])
        run(seq, gap < 0 ? 110 : 64, gap, fps, mouse)
      if (!seq) for (const gap of [1, 9, 16, 17, 33, 50])
        for (const hold of [49, 57, 71]) run(seq, hold, gap, fps, mouse)
      if (seq && (seq.length === 1 || seq === 'WS')) {
        run(seq, 64, 0, fps, mouse, false, true)
        run(seq, 64, 1, fps, mouse)
      }
      if (seq === 'WS') run(seq, 65, 16, fps, mouse, true)
    }
  }
}
console.log(edition, trials, 'jump attacks, 30/60/144 FPS, mouse and keyboard')
