import assert from 'node:assert/strict'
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
      for (const delay of [0, 26]) {
        press('KeyT')
        let n = 0
        function tick() {
          assert.ok(n++ < 350)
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
        for (let i = 0; i < sequence.length; i++) {
          if (i > 0) while (!g.a.linkWindow) tick()
          presses()
          tick()
          while (g.a.link) tick()
          assert.equal(g.a.id, sequence[i], [w, kind, delay, i, mouse].join('/'))
        }
        while (g.a.state === 'attack' || g.a.jumps) tick()
        assert.equal(g.a.jump, 0)
        assert.equal(g.a.damageUnits, 2000 - g.b.hpUnits)
        assert.equal(g.a.rage, 100)
        tests++
      }
}
console.log('Mouse / J aerial chains including takeoff, short, high, ignored air jump:', tests)
