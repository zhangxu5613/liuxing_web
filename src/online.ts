import { DuelRoute } from './route'
import type { Message } from './peer'
import { Timeline, maxPrediction, type Buttons, type Driver } from './timeline'
import { validPlayerName } from './bindings'
import { Directions } from './commands'
import { type Fighter, type Input, angle } from './combat'
import { data, V, weapons, protocol as version } from './assets'

export const durations = [60, 120, 300, 600, 900, 1800, 3600]
export const durationLabel = (seconds: number) =>
  seconds === 3600 ? '1 小时' : seconds / 60 + ' 分钟'
export type Loadout = { actor: number; weapon: number; spare: number; seconds: number; player: string }
export type FrameResult = { state: number[][]; drops: string; effects: (() => void)[] }
export function combatState(f: Fighter) {
  return [f.id, f.wi, f.hpUnits, f.rage, f.p.x, f.p.y, f.jump, f.face, f.strikes, f.spare, +f.secondHand]
}
type Events = Pick<Driver<FrameResult>, 'save' | 'simulate'> & {
  room: (id: string) => void
  listed: () => void
  background: () => void
  status: (message: string) => void
  ready: (opponent: Loadout) => void
  stop: (message: string) => void
}
export const hosted =
  typeof document !== 'undefined' &&
  document.querySelector('meta[name="meteor-tox"]')?.getAttribute('content') === 'hosted'
export const invitation = hosted ? /^MW1-[a-f0-9]{32}$/ : /^MJ1-[a-zA-Z0-9_-]{67}$/
// The animated pose also supplies body contact points on both peers.
export { version }
export type RoomRequest =
  | { action: 'create'; name: string }
  | { action: 'join'; id: string; name: string }
  | { action: 'private'; room: string }
export type OpenRoom = {
  id: string
  name: string
  version: string
  seconds: number
  player?: string
}
export function versionLabel(v: string) {
  const parts = /^(\d+)(\d{2})-duel-(\d+)$/.exec(v)
  return parts ? parts[1] + '.' + parts[2] + ' · 联机 v' + parts[3] : v
}

export async function openRooms(signal: AbortSignal): Promise<OpenRoom[]> {
  const url = hosted ? '/liuxing/rooms' : '/rooms'
  const response = await fetch(url, { cache: 'no-store', signal })
  if (!response.ok) throw Error()
  const { rooms } = await response.json()
  if (!Array.isArray(rooms)) throw Error()
  return rooms.filter(
    (r) =>
      r &&
      typeof r.id === 'string' &&
      /^[a-f0-9]{32}$/.test(r.id) &&
      typeof r.name === 'string' &&
      Array.from(r.name).length <= 24 &&
      typeof r.version === 'string' &&
      /^[a-zA-Z0-9._-]{1,32}$/.test(r.version) &&
      (r.player == null || validPlayerName(r.player)) &&
      durations.includes(r.seconds),
  )
}

const up = new V(0, 0, 1)
const enc = new TextEncoder()
const dec = new TextDecoder('utf-8', { fatal: true })

// Both machines decode the very same integers, including their own input.
// Only buttons and camera directions cross the network, never pose IDs,
// position updates, damage, or arbitrary changes to another fighter.

const rotation = (value: number) => Math.round(10000 * Math.atan2(Math.sin(value), Math.cos(value)))
export function encodeInput(input: Input, locked: boolean): Buttons {
  // With a lock, send directions relative to the opponent. This keeps
  // held inputs constant even as the two fighters circle one another.
  const move = locked ? input.move.clone().applyAxisAngle(up, input.moveYaw ?? 0) : input.move
  return [
    Math.round(move.x * 10000),
    Math.round(move.y * 10000),
    locked ? 0 : rotation(input.moveYaw ?? 0),
    locked ? 0 : rotation(input.aim ?? 0),
    +locked | (Number(!!input.guard) << 1) | (Number(!!input.jumpHeld) << 2),
    input.hop || '',
    (input.jumpAttack ? 'jump' : '') + (input.command || ''),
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
    /^(?:(?:jump)?![WASD]{0,4}|thrust|heavy|ult|jump|dodge|feign|switch|burst|drop|suicide)?$/.test(command)
  )
}
export function decodeInput(keys: Buttons, self: Fighter, other: Fighter): Input {
  const [x, y, yaw, aim, flags, hop, button] = keys
  self.locked = !!(flags & 1)
  const jumpAttack = button.startsWith('jump!')
  let command = jumpAttack ? button.slice(4) : button
  if (command.startsWith('!') && self.wi < 0) command = ''
  if (command.startsWith('!')) {
    const dir = new Directions()
    for (const c of command.slice(1)) dir.push(c, 0)
    command = dir.take(
      0,
      '',
      self.wi,
      jumpAttack || self.jumps > 0,
      self.state === 'attack' ? self.id : 0,
      self.rig.form,
    ).command
  }
  const heading = self.locked ? angle(other.p.clone().sub(self.p)) : aim / 10000
  const move = new V(x, y, 0).normalize()
  if (self.locked) move.applyAxisAngle(up, -heading)
  return {
    move,
    moveYaw: self.locked ? heading : yaw / 10000,
    aim: heading,
    guard: !!(flags & 2),
    jumpAttack,
    jumpHeld: !!(flags & 4),
    hop,
    command,
  }
}

// Native Tox and earlier clients can combine up to three unchanged
// frames. Keep decoding those runs even when we send every web tick.
const maxRun = 3
class SyncError extends Error {}
export class Match {
  private socket: WebSocket
  private timer: number
  private timeline = new Timeline<FrameResult>()
  private sentAt = new Float64Array(4 * maxPrediction)
  private acknowledged = 0
  private sent = 0
  private lastSent?: Buttons
  private receivedKeys?: Buttons
  private route?: DuelRoute
  private via = ''
  private canUpgrade = false
  inputRtt = 0
  get rtt() {
    return this.route?.rtt
  }
  get relayRtt() {
    return this.route?.relayRtt
  }
  get direct() {
    return this.route?.direct ?? false
  }
  retryDirect() {
    this.route?.retryDirect()
  }
  get routeStatus() {
    if (!hosted) return ''
    if (!this.canUpgrade) return this.me.browserDirect ? '浏览器不支持直连' : '仅使用中转'
    return this.route?.status || '对方未启用直连'
  }
  get link() {
    return this.direct ? '浏览器直连' : this.via
  }
  get frame() {
    return this.timeline.frame
  }
  get confirmed() {
    return this.timeline.confirmed
  }
  get behind() {
    return this.timeline.received - this.frame
  }
  get corrections() {
    return this.timeline.rollbacks
  }
  private driver: Driver<FrameResult>
  private checks = new Map<number, string>()
  private opened = performance.now()
  private lastPacket = this.opened
  private lastProgress = this.opened
  private finished = false
  private linked = false
  playing = false
  get waiting() {
    return performance.now() - this.lastProgress > 400
  }
  constructor(
    readonly host: boolean,
    private me: Loadout & { relayOnly: boolean; browserDirect: boolean },
    request: RoomRequest,
    private events: Events,
  ) {
    this.canUpgrade = hosted && me.browserDirect && typeof RTCPeerConnection === 'function'
    this.driver = {
      save: events.save,
      simulate: events.simulate,
      commit: (frame, result) => this.commit(frame, result),
    }
    const protocol = location.protocol === 'https:' ? 'wss://' : 'ws://'
    const path = hosted ? '/liuxing/bridge' : '/bridge'
    const ws = (this.socket = new WebSocket(protocol + location.host + path))
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => {
      if (this.finished) return
      const start =
        request.action === 'private'
          ? hosted
            ? { action: 'private', room: request.room, version }
            : { room: request.room }
          : request.action === 'create'
            ? {
                action: 'create',
                name: request.name,
                version,
                seconds: me.seconds,
                player: me.player,
              }
            : { action: 'join', id: request.id, version }
      ws.send(
        JSON.stringify(
          hosted ? { ...start, protocol: 1 } : me.relayOnly ? { ...start, relayOnly: true } : start,
        ),
      )
    }
    ws.onmessage = ({ data }) => {
      if (this.finished) return
      try {
        if (typeof data === 'string') this.control(JSON.parse(data))
        else {
          const packet = JSON.parse(dec.decode(data))
          if (!Array.isArray(packet)) throw Error()
          if (!this.route || packet[0] === 'bye') this.receive(packet)
          else this.route.receive(packet)
        }
      } catch (error) {
        this.fail(
          error instanceof SyncError
            ? error.message
            : '联机数据异常，请确认双方使用相同的游戏版本。',
        )
      }
    }
    ws.onerror = ws.onclose = () =>
      this.fail(
        hosted
          ? '网站联机连接已断开，请重新进入联机大厅。'
          : '本机联机服务已断开，请重新启动联机版。',
      )
    this.timer = window.setInterval(() => {
      const now = performance.now()
      this.route?.pulse(now)
      if (
        this.linked &&
        (now - this.lastPacket > 12000 || (this.playing && now - this.lastProgress > 15000))
      )
        this.fail('对方长时间未响应，对战已结束。')
      else if (!this.linked && !host && now - this.opened > 95000)
        this.fail(
          hosted || me.relayOnly
            ? '加入超时，请刷新房间列表并检查双方的网络连接。'
            : '加入超时。双方可在联机大厅选择「仅 TCP 中继」后重新建房。',
        )
      else if (!this.linked && now - this.opened > 3600000)
        this.fail('房间等待已超时，请重新创建。')
    }, 250)
  }
  private control({ event, value }: { event: string; value: string }) {
    if (event === 'error') return this.fail(value)
    if (event === 'room' && this.host && invitation.test(value)) this.events.room(value)
    if (event === 'listed' && this.host) this.events.listed()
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
      this.via = hosted ? '服务器中转' : value === 'UDP' ? 'Tox UDP' : 'Tox TCP'
      this.lastPacket = performance.now()
      this.events.status('连接成功，正在同步对战…')
      this.send([
        'hello',
        version,
        this.host,
        this.me.actor,
        this.me.weapon,
        this.me.seconds,
        this.me.player,
        this.canUpgrade,
        this.me.spare,
      ])
    }
  }
  private receive(body: unknown) {
    if (!this.linked || !Array.isArray(body)) throw Error()
    this.lastPacket = performance.now()
    if (body[0] === 'bye') return this.fail('对方已离开房间。')
    if (!this.playing) {
      const [tag, v, side, actor, weapon, seconds, player, willing, spare] = body
      if (
        tag !== 'hello' ||
        v !== version ||
        side !== !this.host ||
        !Number.isInteger(actor) ||
        actor < 0 ||
        actor >= data.names.length ||
        !Number.isInteger(weapon) ||
        weapon < 0 ||
        weapon >= weapons.length ||
        !Number.isInteger(spare) ||
        spare < 0 ||
        spare >= weapons.length ||
        spare === weapon ||
        !durations.includes(seconds) ||
        !validPlayerName(player)
      )
        throw Error()
      this.route = new DuelRoute(
        this.canUpgrade && willing === true,
        (msg) => this.sendBridge(msg),
        (msg) => this.receive(msg),
        () => this.fail('联机传输异常，请重新加入房间。'),
      )
      this.playing = true
      this.lastProgress = performance.now()
      this.events.ready({ actor, weapon, spare, seconds, player })
      this.route.start(this.host)
      return
    }
    const [tag, n, value, ack] = body
    if (
      tag === 'check' &&
      Number.isSafeInteger(n) &&
      n > 0 &&
      Math.abs(n - this.confirmed) <= 2 * maxPrediction &&
      n % 60 === 0 &&
      typeof value === 'string'
    ) {
      this.compare(n, value)
      return
    }
    if (
      tag !== 'input' ||
      !valid(value) ||
      !Number.isSafeInteger(ack) ||
      ack < this.acknowledged ||
      ack > this.sent
    )
      throw Error()
    const first = this.timeline.received
    if (
      !Number.isSafeInteger(n) ||
      n < first ||
      n - first >= maxRun ||
      (n > first && (!this.receivedKeys || this.receivedKeys[5] || this.receivedKeys[6]))
    )
      throw Error()
    for (let i = first; i < n; i++) this.timeline.receive(i, this.receivedKeys!)
    this.timeline.receive(n, value)
    this.receivedKeys = value
    if (ack > this.acknowledged) {
      this.acknowledged = ack
      const sample = this.lastPacket - this.sentAt[(ack - 1) % this.sentAt.length]
      this.inputRtt = this.inputRtt ? this.inputRtt * 0.875 + sample * 0.125 : sample
    }
    if (document.hidden) this.events.background()
  }
  private send(msg: Message) {
    if (this.route) {
      if (!this.route.send(msg)) throw new SyncError('网络积压过多，请重新加入房间。')
    } else this.sendBridge(msg)
  }
  private sendBridge(msg: Message) {
    if (this.finished) return
    try {
      if (this.socket.readyState !== 1 || this.socket.bufferedAmount > 65536) throw Error()
      this.socket.send(enc.encode(JSON.stringify(msg)))
    } catch {
      throw new SyncError('联机数据未能发送，请检查网络连接。')
    }
  }
  private transmit(index: number, keys: Buttons) {
    this.sentAt[index % this.sentAt.length] = performance.now()
    this.send(['input', index, keys, this.timeline.received])
    this.sent = index + 1
    this.lastSent = keys
  }
  next(sample: () => Buttons) {
    if (!this.playing || this.finished) return
    try {
      const advanced = this.timeline.advance(this.driver, (index) => {
        const keys = sample()
        // Both web routes carry an input and ACK on each new simulation
        // tick. A delayed packet may cause a rollback, never a new sample.
        const batchNative =
          !hosted && this.lastSent && !keys[5] && !keys[6] && keys.every((v, i) => v === this.lastSent[i])
        if (
          !batchNative ||
          index - this.sent >= maxRun - 1 ||
          index - this.confirmed >= maxPrediction - 1
        ) {
          this.transmit(index, keys)
        }
        return keys
      })
      if (advanced) this.lastProgress = performance.now()
    } catch (error) {
      if (!(error instanceof SyncError)) throw error
      this.fail(error.message)
    }
  }
  private compare(frame: number, value: string) {
    const previous = this.checks.get(frame)
    if (previous === undefined) {
      this.checks.set(frame, value)
      return
    }
    this.checks.delete(frame)
    if (previous !== value)
      throw new SyncError('双方战斗状态不一致，已中止本局。请确认游戏版本一致。')
  }
  private commit(frame: number, result: FrameResult) {
    if (this.finished) return
    for (const effect of result.effects) effect()
    // Check only frames for which both sides have supplied real inputs.
    if (frame % 60 || frame <= 120) return
    const fighters = result.state
      .map(([id, wi, hp, rage, x, y, jump, face, strikes, spare, hand]) =>
        [
          id,
          wi,
          hp,
          rage,
          Math.round(x * 10),
          Math.round(y * 10),
          Math.round(jump * 10),
          Math.round(face * 1000),
          strikes,
          spare,
          hand,
        ].join(','),
      )
      .join('/')
    const state = fighters + '|' + result.drops
    this.send(['check', frame, state])
    this.compare(frame, state)
    if (this.checks.size > 3) throw new SyncError('对方停止同步，对战已中止。')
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
    this.route?.close()
    this.socket.close()
  }
}
