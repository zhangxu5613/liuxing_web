import assert from 'node:assert/strict'
import { edition } from './harness.mjs'
import { createClient } from './game-client.mjs'

// Exercise the event handlers, not just the Directions class. A means
// left click in the guide, while KeyA is always movement to the left.
const attacks = [
  [260, 261],
  [338],
  [338],
  [226, 227],
  [245, 246, 247],
  [338],
  [458],
  [405, 406],
  [478, 479],
]
let tests = 0
for (const [w, sequence] of attacks.entries()) {
  const client = await createClient(0, w)
  const { g, window, el, key, press } = client
  el('train').onclick()
  const click = () => {
    for (const type of ['mousedown', 'mouseup'])
      window.dispatchEvent(Object.assign(new window.Event(type), { button: 0 }))
  }
  for (const kind of ['short', 'high', 'retap'])
    for (const mouse of [true, false])
      for (const delay of [0, 8, 26]) {
        press('KeyT')
        let n = 0
        function tick() {
          assert.ok(n++ < 350, [w, kind, delay, mouse].join('/'))
          g.tick()
        }
        if (kind === 'high') key('Space')
        else press('Space')
        while (!g.a.jumps) tick()
        if (kind === 'high') key('Space', false)
        if (kind === 'retap') {
          for (let j = 0; j < 7; j++) tick()
          const velocity = g.a.vz
          press('Space')
          tick()
          assert.equal(g.a.jumps, 1)
          assert.ok(g.a.vz < velocity)
        }
        for (let j = 0; j < delay; j++) tick()
        assert.ok(g.a.jumps)
        const presses = mouse ? click : () => press('KeyJ')
        const low = delay === 0 && kind !== 'retap'
        const descending = delay === 26 && kind !== 'high' && [0, 7].includes(w)
        const lateDagger = w === 4 && delay === 26 && kind === 'retap'
        const count = low || descending ? 1 : lateDagger ? 2 : sequence.length
        for (let i = 0; i < count; i++) {
          if (i > 0) {
            while (!g.a.linkWindow && g.a.id === sequence[i - 1]) tick()
            assert.ok(g.a.linkWindow, [w, kind, delay, mouse, i, g.a.id].join('/'))
          }
          presses()
          tick()
          while (g.a.link) tick()
          assert.equal(g.a.id, sequence[i], [w, kind, delay, i, mouse].join('/'))
        }
        if (low) assert.ok(g.a.groundedAirAttack)
        if (descending || lateDagger) {
          while (g.a.id === sequence[count - 1] && !g.a.linkWindow && g.a.jumps) tick()
          presses()
          tick()
        }
        while (g.a.state === 'attack' || g.a.jumps) {
          assert.ok(!sequence.slice(count).includes(g.a.id))
          tick()
        }
        assert.equal(g.a.jump, 0)
        assert.equal(g.a.damageUnits, 2000 - g.b.hpUnits)
        assert.equal(g.a.rage, 100)
        tests++
      }
  if (w === 4 && edition === '9.07') {
    // 9.07 dagger A A A WS+A. Press every branch at the first legal key
    // even when the last contact is going to precede the pose exit.
    for (const [delay, expected] of [
      [1, [245, 332]],
      [3, [245, 246, 333]],
      [4, [245, 246, 247, 334]],
      [13, [245, 246, 247, 256]],
      [32, [245, 246, 247, 334]],
    ]) for (const strike of [click, () => press('KeyJ')]) {
      press('KeyT')
      const { a, b } = g
      a.reset(0, 0, 0)
      b.reset(0, 54, Math.PI)
      press('Space')
      for (let i = 0; i < delay; i++) g.tick()
      strike()
      const path = []
      let queued = 0
      for (let i = 0; i < 230; i++) {
        g.tick()
        if (a.state !== 'attack') break
        if (path.at(-1) !== a.id) {
          path.push(a.id)
          if ([246, 247, 256].includes(a.id)) assert.ok(a.jumps && a.jump > 0)
        }
        if (!a.jumps && [245, 246, 247].includes(a.id)) assert.ok(!a.link && !a.linkWindow)
        if (a.link) queued = a.link.target
        if (!a.link && a.linkWindow && [245, 246, 247].includes(a.id)) {
          if (a.id === 247) {
            press('KeyW')
            press('KeyS')
          }
          strike()
        }
      }
      assert.deepEqual(path, expected, 'dagger jump delay ' + delay)
      if (expected.includes(334)) assert.equal(queued, 256)
      if (expected.includes(333)) assert.equal(queued, 247)
      assert.equal(a.jump, 0)
      assert.equal(a.damageUnits, 2000 - b.hpUnits)
      tests++
    }
  }
}
console.log('Mouse / J aerial chains including takeoff, short, high, ignored air jump:', tests)
