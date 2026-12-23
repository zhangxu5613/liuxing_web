import { Directions } from './commands'
import { type Fighter, type Input, angle } from './combat'
import { V, weapons } from './assets'

export type Loadout = { actor: number; weapon: number; seconds: number }
type Events = {
  room: (id: string) => void
  status: (message: string) => void
  ready: (opponent: Loadout) => void
  stop: (message: string) => void
}
export const invitation = /^MJ1-[a-zA-Z0-9_-]{67}$/
export const hosted =
  typeof document !== 'undefined' &&
  document.querySelector('meta[name="meteor-tox"]')?.getAttribute('content') === 'hosted'
// The animated pose also supplies body contact points on both peers.
const version = '907-duel-5'
const maxLead = 12
const enc = new TextEncoder()
const dec = new TextDecoder('utf-8', { fatal: true })

// Both machines decode the very same integers, including their own input.
// Only buttons and camera directions cross the network, never pose IDs,
// position updates, damage, or arbitrary changes to another fighter.
type Buttons = [number, number, number, number, number, string, string]
const rotation = (value: number) => Math.round(10000 * Math.atan2(Math.sin(value), Math.cos(value)))
export function encodeInput(input: Input, locked: boolean): Buttons {
  return [
    Math.round(input.move.x * 10000),
    Math.round(input.move.y * 10000),
    rotation(input.moveYaw ?? 0),
    rotation(input.aim ?? 0),
    +locked | (Number(!!input.guard) << 1) | (Number(!!input.jumpHeld) << 2),
    input.hop || '',
    input.command || '',
  ]
}
function valid(keys: unknown): keys is Buttons {
  if (!Array.isArray(keys) || keys.length !== 7) return false
  const [x, y, yaw, aim, flags, hop, command] = keys
  return (
    [x, y, yaw, aim, flags].every(Number.isSafeInteger) &&
    Math.hypot(x, y) < 10001 &&
    Math.abs(yaw) <= 31416 &&
    Math.abs(aim) <= 31416 &&
    flags >= 0 &&
    flags < 8 &&
    typeof hop === 'string' &&
    /^[WASD]?$/.test(hop) &&
    typeof command === 'string' &&
    /^(?:![WASD]{0,4}|thrust|heavy|ult|jump|dodge|switch)?$/.test(command)
  )
}
export function decodeInput(keys: Buttons, self: Fighter, other: Fighter): Input {
  const [x, y, yaw, aim, flags, hop, button] = keys
  self.locked = !!(flags & 1)
  let command = button
  if (button.startsWith('!')) {
    const dir = new Directions()
    for (const c of button.slice(1)) dir.push(c, 0)
    command = dir.take(
      0,
      '',
      self.wi,
      self.jumps > 0 && self.jump > 0,
      self.state === 'attack' ? self.id : 0,
      self.rig.form,
    ).command
  }
  return {
    move: new V(x, y, 0).normalize(),
    moveYaw: yaw / 10000,
    aim: self.locked ? angle(other.p.clone().sub(self.p)) : aim / 10000,
    guard: !!(flags & 2),
    jumpHeld: !!(flags & 4),
    hop,
    command,
  }
}

export class Match {
  private socket: WebSocket
  private timer: number
  private local: Buttons[] = []
  private remote: Buttons[] = []
  private checks = new Map<number, string>()
  private opened = performance.now()
  private lastPacket = this.opened
  private lastProgress = this.opened
  private finished = false
  private linked = false
  playing = false
  frame = 0
  link = ''
  get waiting() {
    return performance.now() - this.lastProgress > 400
  }
  constructor(
    readonly host: boolean,
    private me: Loadout,
    room: string,
    private events: Events,
  ) {
    const protocol = location.protocol === 'https:' ? 'wss://' : 'ws://'
    const path = hosted ? '/liuxing/bridge' : '/bridge'
    const ws = (this.socket = new WebSocket(protocol + location.host + path))
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => ws.send(JSON.stringify({ room }))
    ws.onmessage = ({ data }) => {
      if (this.finished) return
      try {
        if (typeof data === 'string') this.control(JSON.parse(data))
        else this.receive(JSON.parse(dec.decode(data)))
      } catch {
        this.fail('联机数据异常，请确认双方使用相同的游戏版本。')
      }
    }
    ws.onerror = ws.onclose = () =>
      this.fail(
        hosted ? '网站联机连接已断开，请重新进入联机大厅。' : '本机联机服务已断开，请重新启动联机版。',
      )
    this.timer = window.setInterval(() => {
      const now = performance.now()
      if (
        this.linked &&
        (now - this.lastPacket > 12000 || (this.playing && now - this.lastProgress > 15000))
      )
        this.fail('对方长时间未响应，对战已结束。')
      else if (!this.linked && !host && now - this.opened > 95000)
        this.fail(
          hosted
            ? '未能加入。请确认房间仍在等待，并使用本站生成的房间 ID。'
            : '未能加入。请检查房间 ID、房间是否已满，以及双方的 Tox 网络连接。',
        )
      else if (!this.linked && now - this.opened > 600000) this.fail('房间等待已超时，请重新创建。')
    }, 1000)
  }
  private control({ event, value }: { event: string; value: string }) {
    if (event === 'error') return this.fail(value)
    if (event === 'room' && this.host && invitation.test(value)) this.events.room(value)
    if (event === 'joining') this.events.status('正在接入 Tox 网络…')
    if (event === 'network')
      this.events.status(
        value === '就绪'
          ? this.host
            ? '已接入 Tox，等待对手加入…'
            : '已接入 Tox，正在寻找房主…'
          : '正在重新接入 Tox…',
      )
    if (event === 'pairing') this.events.status('对手已加入，正在建立加密连接…')
    if (event === 'connected' && !this.linked) {
      this.linked = true
      this.link = hosted ? '网站房间' : value
      this.lastPacket = performance.now()
      this.events.status('连接成功，正在同步对战…')
      this.send(['hello', version, this.host, this.me.actor, this.me.weapon, this.me.seconds])
    }
  }
  private receive(body: unknown) {
    if (!this.linked || !Array.isArray(body)) throw Error()
    this.lastPacket = performance.now()
    if (body[0] === 'bye') return this.fail('对方已离开房间。')
    if (!this.playing) {
      const [tag, v, side, actor, weapon, seconds] = body
      if (
        tag !== 'hello' ||
        v !== version ||
        side !== !this.host ||
        !Number.isInteger(actor) ||
        actor < 0 ||
        actor >= 20 ||
        !Number.isInteger(weapon) ||
        weapon < 0 ||
        weapon >= weapons.length ||
        ![60, 120, 300].includes(seconds)
      )
        throw Error()
      this.playing = true
      this.lastProgress = performance.now()
      this.events.ready({ actor, weapon, seconds })
      return
    }
    const [tag, n, value] = body
    if (
      tag === 'check' &&
      Number.isSafeInteger(n) &&
      Math.abs(n - this.frame) <= 2 * maxLead &&
      n % 60 === 0 &&
      typeof value === 'string'
    ) {
      this.compare(n, value)
      return
    }
    if (
      tag !== 'input' ||
      n !== this.frame + this.remote.length ||
      this.remote.length >= 2 * maxLead ||
      !valid(value)
    )
      throw Error()
    this.remote.push(value)
  }
  private send(msg: unknown) {
    if (this.socket.readyState !== 1 || this.socket.bufferedAmount > 65536) throw Error()
    this.socket.send(enc.encode(JSON.stringify(msg)))
  }
  // No prediction of missing attacks. A stall stops the simulation and
  // also bounds how much input can accumulate while a peer is behind.
  next(sample: () => Buttons): [Buttons, Buttons] | undefined {
    if (!this.playing || this.finished) return
    if (this.local.length < maxLead && (this.local.length < 2 || this.remote.length < 2)) {
      const b = sample()
      try {
        this.send(['input', this.frame + this.local.length, b])
      } catch {
        this.fail('输入未能发送，对战已中止。')
        return
      }
      this.local.push(b)
    }
    if (!this.remote.length || !this.local.length) return
    this.lastProgress = performance.now()
    this.frame++
    return [this.local.shift()!, this.remote.shift()!]
  }
  private compare(frame: number, value: string) {
    const previous = this.checks.get(frame)
    if (previous === undefined) {
      this.checks.set(frame, value)
      return
    }
    this.checks.delete(frame)
    if (previous !== value) this.fail('双方战斗状态不一致，已中止本局。请确认游戏版本一致。')
  }
  verify(a: Fighter, b: Fighter) {
    if (this.frame % 60 || this.finished) return
    const state = [a, b]
      .map((f) =>
        [
          f.id,
          f.wi,
          f.hpUnits,
          f.rage,
          Math.round(f.p.x * 10),
          Math.round(f.p.y * 10),
          Math.round(f.jump * 10),
        ].join(','),
      )
      .join('/')
    try {
      this.send(['check', this.frame, state])
    } catch {
      this.fail('状态同步失败')
      return
    }
    this.compare(this.frame, state)
    if (this.checks.size > 2) this.fail('对方停止同步，对战已中止。')
  }
  private fail(message: string) {
    if (this.finished) return
    this.close()
    this.events.stop(message)
  }
  close() {
    if (this.finished) return
    this.finished = true
    window.clearInterval(this.timer)
    this.socket.close()
  }
}
