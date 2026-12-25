import { transform } from 'esbuild'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const { code } = await transform(readFileSync('src/timeline.ts', 'utf8'), { loader:'ts', format:'esm' })
const { Timeline } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
// Continuous turning with >500 ms missing inputs used to rebuild the
// whole backlog on every tick. Measure work and compare each committed
// frame with a straight-through execution of the same numbered inputs.
for (const lag of [4, 18, 40, 84]) {
  const line = new Timeline()
  let sampled = 0, state = 0, reference = 0, committed = 0
  const local = n => [n, -n, n % 100, 0, 1, '', n % 30 ? '' : '!']
  const remote = n => [n+1, n+2, n * 3, 0, n % 61 ? 1 : 3,
    n % 47 ? '' : 'A', n % 43 ? '' : 'burst']
  const evolve = (last, a, b) => (Math.imul(last, 31) + a[0] + b[2]*7 +
    b[4]*13 + a[6].length + b[5].length*107 + b[6].length*311) | 0
  const driver = {
    save() {
      const then = state
      return () => { state = then }
    },
    simulate(n, a, b) {
      return state = evolve(state, a, b)
    },
    commit(n, result) {
      assert.equal(++committed, n)
      reference = evolve(reference, local(n-1), remote(n-1))
      assert.equal(result, reference)
    }
  }
  const sample = index => {
    assert.equal(index, sampled++)
    return local(index)
  }
  for (let n=0; n<720; n++) {
    const k=n-lag
    const input = remote(k)
    if (k>=0) line.receive(k,input)
    assert.ok(line.advance(driver,sample))
    if (k>=0 && (input[4]===3 || input[5] || input[6])) assert.equal(line.confirmed,k+1)
  }
  for (let n=line.received; n<=720; n++) line.receive(n,remote(n))
  assert.ok(line.advance(driver,sample))
  assert.equal(committed,721)
  assert.equal(sampled,721)
  if (lag>=40) assert.ok(line.rollbacks < 280)
  console.log({lag, committed, sampled, rollbacks:line.rollbacks, replayed:line.replayed})
}
