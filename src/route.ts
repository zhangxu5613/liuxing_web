import { BrowserPeer, type Message } from './peer'

// Use the same immediate echo on both routes. Input acknowledgements also
// include the wait until the next sampled input and are reported separately.
class Probe {
  private id = 0
  private started = -Infinity
  private pending = false
  private samples: number[] = []
  get latency() {
    const sorted = this.samples.slice().sort((a, b) => a - b)
    return sorted[Math.floor(sorted.length / 2)]
  }
  request(now: number, interval: number, send: (msg: Message) => void) {
    if (now - this.started < (this.pending ? 2200 : interval)) return
    this.pending = true
    this.started = now
    send(['ping', ++this.id])
  }
  reply(now: number, id: unknown) {
    if (!this.pending || id !== this.id) return false
    this.pending = false
    this.samples.push(now - this.started)
    if (this.samples.length > 5) this.samples.shift()
    return true
  }
}

// Input compression depends on order. During handover the two transports
// may deliver old packets late or twice. A small numbered window ensures
// exactly one delivery to the simulation, including state checks.
const maxInFlight = 128
export class DuelRoute {
  private peer?: BrowserPeer
  private primary = false
  private live = false
  private closed = false
  private host = false
  private round = 0
  private retries = 0
  private retryAt = Infinity
  private started = performance.now()
  private lastDirect = 0
  private slower = 0
  private tx = 0
  private rx = 0
  private unacked = new Map<number, Message>()
  private pending = new Map<number, Message>()
  private relayProbe = new Probe()
  private directProbe = new Probe()
  private reason = ''
  get status() {
    if (!this.upgrade) return ''
    if (this.primary) return 'UDP 直连'
    if (this.peer)
      return (this.round > 0 ? '重试 · ' : '') + (this.live ? '验证双向数据' : this.peer.progress)
    if (this.retryAt !== Infinity) return this.reason + '，将重试'
    return (this.reason || '未能建立直连') + '\nShift + F3  重试直连'
  }
  get direct() {
    return this.primary
  }
  get rtt() {
    return (this.primary ? this.directProbe : this.relayProbe).latency
  }
  get relayRtt() {
    return this.relayProbe.latency
  }
  constructor(
    private upgrade: boolean,
    private relay: (msg: Message) => void,
    private deliver: (msg: Message) => void,
    private fail: () => void,
  ) {}
  start(host: boolean) {
    this.host = host
    if (this.upgrade) this.connect()
    this.pulse(performance.now())
  }
  private connect() {
    const round = this.round
    this.started = performance.now()
    this.slower = 0
    this.retryAt = Infinity
    this.directProbe = new Probe()
    try {
      this.peer = new BrowserPeer(
        this.host,
        {
          signal: (msg) => {
            if (round === this.round) this.safeRelay(['signal', round, msg])
          },
          open: () => {
            if (round !== this.round || this.closed) return
            this.live = true
            this.lastDirect = performance.now()
            this.pulse(this.lastDirect)
          },
          data: (msg) => {
            if (round !== this.round) return
            try {
              this.receive(msg, true)
            } catch {
              this.fail()
            }
          },
          down: () => {
            if (round === this.round) this.fallback()
          },
        },
        round,
      )
    } catch {
      this.reason = '无法打开直连通道'
      this.safeRelay(['relay', round])
    }
  }
  // Only the host starts an attempt. WSS carries the round number, so
  // delayed ICE candidates and close events cannot affect a new channel.
  private retry() {
    this.round++
    this.safeRelay(['retry', this.round])
    if (!this.closed) this.connect()
  }
  retryDirect() {
    if (!this.upgrade || this.peer || this.closed || performance.now() - this.started < 3000) return
    if (this.host) this.retry()
    else this.safeRelay(['retryRequest', this.round])
  }
  private safeRelay(msg: Message) {
    if (this.closed) return
    try {
      this.relay(msg)
    } catch {
      this.fail()
    }
  }
  pulse(now: number) {
    if (this.closed) return
    this.relayProbe.request(now, this.primary ? 3000 : 800, (msg) => this.safeRelay(msg))
    if (!this.peer) {
      if (this.host && now >= this.retryAt) this.retry()
      return
    }
    if (!this.live) {
      if (now - this.started > 10500) this.fallback()
      return
    }
    // Leave enough of the one-second prediction window to get a WSS
    // retransmission back even if ICE has not reported an outage yet.
    const grace = this.primary
      ? Math.min(900, Math.max(450, 3 * this.directProbe.latency + 200))
      : 1400
    if (now - this.lastDirect > grace) return this.fallback()
    this.directProbe.request(now, 500, (msg) => {
      if (!this.peer?.send(msg)) this.fallback()
    })
  }
  private select() {
    // The first successful echo proves the channel works both ways.
    // Don't flap between paths in response to a single slow sample.
    if (this.relayRtt !== undefined && this.directProbe.latency > this.relayRtt + 30) {
      if (++this.slower >= 3) this.fallback(true, '中转延迟更低')
      return
    }
    this.slower = 0
    if (this.primary) return
    this.retries = 0
    this.primary = true
    for (const packet of this.unacked.values()) if (!this.peer?.send(packet)) return this.fallback()
  }
  private fallback(notify = true, reason = '') {
    if (!this.peer || this.closed) return
    this.reason =
      reason || (this.primary ? '直连已断开' : this.live ? '未收到双向回包' : this.peer.diagnosis)
    const cooldown = [2500, 10000][this.retries++]
    this.retryAt = !reason && cooldown !== undefined ? performance.now() + cooldown : Infinity
    this.peer.close()
    this.peer = undefined
    const wasDirect = this.primary
    this.primary = this.live = false
    if (notify) this.safeRelay(['relay', this.round, reason === '中转延迟更低'])
    if (wasDirect) for (const packet of this.unacked.values()) this.safeRelay(packet)
  }
  send(payload: Message) {
    if (this.closed) return false
    if (!this.upgrade) {
      this.relay(payload)
      return true
    }
    if (this.unacked.size >= maxInFlight) return false
    const id = this.tx++
    const packet = ['game', id, this.rx, payload]
    this.unacked.set(id, packet)
    if (!this.primary) this.relay(packet)
    else if (!this.peer?.send(packet)) this.fallback()
    return !this.closed
  }
  receive(packet: Message, direct = false) {
    if (this.closed) return
    const now = performance.now()
    const [kind, id, ack, payload] = packet
    if (direct) this.lastDirect = now
    if (kind === 'ping' || kind === 'pong') {
      if (!Number.isSafeInteger(id)) throw Error()
      if (kind === 'ping') {
        if (!direct) this.relay(['pong', id])
        else if (!this.peer?.send(['pong', id])) this.fallback()
      } else if (direct) {
        if (this.directProbe.reply(now, id)) this.select()
      } else this.relayProbe.reply(now, id)
      return
    }
    if (!this.upgrade) return this.deliver(packet)
    if (!direct && kind === 'retry') {
      if (!this.host && id === this.round + 1 && !this.peer) {
        this.round++
        this.connect()
      }
      return
    }
    if (!direct && kind === 'retryRequest') {
      if (this.host && id === this.round) this.retryDirect()
      return
    }
    if (!direct && kind === 'relay') {
      if (id === this.round) this.fallback(false, ack === true ? '中转延迟更低' : '')
      return
    }
    if (!direct && kind === 'signal') {
      if (id === this.round && Array.isArray(ack) && (ack[0] === 'ice' || ack[0] === 'sdp'))
        this.peer?.signal(ack)
      return
    }
    if (
      kind !== 'game' ||
      typeof id !== 'number' ||
      !Number.isSafeInteger(id) ||
      id < 0 ||
      id >= this.rx + maxInFlight ||
      typeof ack !== 'number' ||
      !Number.isSafeInteger(ack) ||
      ack < 0 ||
      ack > this.tx ||
      !Array.isArray(payload)
    )
      throw Error()
    for (const n of this.unacked.keys()) {
      if (n >= ack) break
      this.unacked.delete(n)
    }
    if (id < this.rx || this.pending.has(id)) return
    this.pending.set(id, payload)
    while (this.pending.has(this.rx)) {
      const msg = this.pending.get(this.rx)!
      this.pending.delete(this.rx++)
      this.deliver(msg)
    }
  }
  close() {
    this.closed = true
    this.peer?.close()
    this.unacked.clear()
    this.pending.clear()
  }
}
