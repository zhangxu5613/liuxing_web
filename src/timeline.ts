// Inputs are numbered from zero. frame, received and confirmed are counts.
// A checkpoint belongs to the instant *before* its input is applied. It is
// consumed only once, when replacing a wrong prediction with actual input.
export type Buttons = [number, number, number, number, number, string, string]
export const maxPrediction = 96
export type Driver<Result> = {
  save: () => () => void
  simulate: (frame: number, local: Buttons, remote: Buttons, replay: boolean) => Result
  commit: (frame: number, result: Result) => void
}
type Speculation<Result> = {
  local: Buttons
  remote: Buttons
  restore: () => void
  result: Result
}
const idle: Buttons = [0, 0, 0, 0, 0, '', '']
function held(b: Buttons): Buttons {
  // Guard, aiming, movement and holding an existing jump may persist.
  // A tap (including a double-tap dodge) must never be repeated.
  return b[5] || b[6] ? [b[0], b[1], b[2], b[3], b[4], '', ''] : b
}
export class Timeline<Result> {
  private pending: Speculation<Result>[] = []
  private incoming: Buttons[] = []
  private previous: Buttons = idle
  private deferred = 0
  confirmed = 0
  rollbacks = 0
  replayed = 0
  get received() {
    return this.confirmed + this.incoming.length
  }
  get frame() {
    return this.confirmed + this.pending.length
  }
  receive(n: number, keys: Buttons) {
    if (n !== this.received || this.incoming.length >= 2 * maxPrediction)
      throw Error('Unexpected input number')
    this.incoming.push(keys)
  }
  private predict(driver: Driver<Result>, local: Buttons, replay: boolean) {
    const remote = held(this.previous)
    const restore = driver.save()
    const result = driver.simulate(this.frame + 1, local, remote, replay)
    this.pending.push({ local, remote, restore, result })
  }
  private actual(driver: Driver<Result>, local: Buttons, replay: boolean) {
    this.previous = this.incoming.shift()!
    const result = driver.simulate(this.confirmed + 1, local, this.previous, replay)
    driver.commit(++this.confirmed, result)
  }
  // The transport delivers inputs in order. Correct an entire burst in one
  // replay from the first mismatch. Never sample keys a second time.
  advance(driver: Driver<Result>, sample: (index: number) => Buttons) {
    while (this.pending.length && this.incoming.length) {
      const head = this.pending[0]
      if (!head.remote.every((v, i) => v === this.incoming[0][i])) {
        // With a deep backlog, continuous mouse rotation can otherwise
        // replay the entire speculative second on every display frame.
        // Coalesce only steering. Never defer buttons, hops or a change
        // of guard/lock/jump flags. Local sampling still runs every tick.
        const batch = Math.min(4, Math.floor(this.pending.length / 8))
        if (this.pending.length < maxPrediction && this.incoming.length < batch &&
            this.deferred < batch - 1 &&
            this.incoming.every((v) => !v[5] && !v[6] && v[4] === head.remote[4] &&
              !!(v[0] || v[1]) === !!(head.remote[0] || head.remote[1]))) {
          this.deferred++
          break
        }
        this.deferred = 0
        const old = this.pending
        this.pending = []
        head.restore()
        this.rollbacks++
        this.replayed += old.length
        for (const item of old) {
          if (this.incoming.length) this.actual(driver, item.local, true)
          else this.predict(driver, item.local, true)
        }
        break
      }
      this.pending.shift()
      this.previous = this.incoming.shift()!
      driver.commit(++this.confirmed, head.result)
    }
    if (this.pending.length >= maxPrediction) return false
    const keys = sample(this.frame)
    if (!this.pending.length && this.incoming.length) this.actual(driver, keys, false)
    else this.predict(driver, keys, false)
    return true
  }
}
