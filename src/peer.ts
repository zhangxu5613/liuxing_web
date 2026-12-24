// The room socket carries an offer, an answer and trickled ICE candidates.
// No camera or microphone is requested. Both browsers create the same
// ordered data channel, so a signaling failure never blocks the duel.
export type Message = unknown[]
const maxChunk = 480
type Callbacks = {
  signal: (packet: Message) => void
  open: () => void
  data: (packet: Message) => void
  down: () => void
}
export class BrowserPeer {
  private pc: RTCPeerConnection
  private channel: RTCDataChannel
  private sdp = ''
  private candidates: string[] = []
  private receivedDescription = false
  private local = 0
  private remote = 0
  private localMapped = 0
  private remoteMapped = 0
  get diagnosis() {
    if (!this.receivedDescription) return '未完成连接协商'
    if (!this.local) return '本机无 UDP 候选地址'
    if (!this.remote) return '对方无可用 UDP 候选地址'
    if (!this.localMapped && !this.remoteMapped) return '双方未发现公网映射'
    if (!this.localMapped) return '本机未发现公网映射'
    if (!this.remoteMapped) return '对方未发现公网映射'
    return '已交换公网映射，UDP 未连通'
  }
  get progress() {
    if (!this.receivedDescription) return '交换连接信息'
    if (!this.local || !this.remote) return '收集 UDP 地址'
    return this.localMapped && this.remoteMapped ? '验证公网 UDP' : '验证 UDP 地址'
  }
  private signals = 0
  private closed = false
  private setup = Promise.resolve()
  constructor(
    private host: boolean,
    private events: Callbacks,
    attempt: number,
  ) {
    // Use independent DNS names on the next ICE gathering round. A
    // network can allow Google's UDP/19302 while blocking UDP/3478.
    const names = ['stun', 'stun1', 'stun2', 'stun3', 'stun4']
    const google = (i: number) => 'stun:' + names[i % names.length] + '.l.google.com:19302'
    const pc = (this.pc = new RTCPeerConnection({
      iceServers: [
        google(2 * attempt),
        google(2 * attempt + 1),
        'stun:stun.cloudflare.com:3478',
      ].map((urls) => ({ urls })),
    }))
    const ch = (this.channel = pc.createDataChannel('duel', {
      ordered: true,
      negotiated: true,
      id: 0,
    }))
    pc.onicecandidate = ({ candidate }) => {
      if (
        !this.closed &&
        candidate?.candidate &&
        candidate.protocol !== 'tcp' &&
        candidate.candidate.length <= 800
      ) {
        this.local++
        if (candidate.type === 'srflx') this.localMapped++
        events.signal(['ice', candidate.candidate])
      }
    }
    pc.onconnectionstatechange = () => {
      if (!this.closed && ['closed', 'failed', 'disconnected'].includes(pc.connectionState))
        events.down()
    }
    ch.onopen = () => {
      if (!this.closed) events.open()
    }
    ch.onclose = ch.onerror = () => {
      if (!this.closed) events.down()
    }
    ch.onmessage = ({ data }) => {
      if (this.closed) return
      try {
        if (typeof data !== 'string' || data.length > 1100) throw Error()
        const msg = JSON.parse(data)
        if (!Array.isArray(msg)) throw Error()
        events.data(msg)
      } catch {
        events.down()
      }
    }
    if (host) this.setup = this.describe().catch(() => events.down())
  }
  private async describe() {
    const description = this.host ? await this.pc.createOffer() : await this.pc.createAnswer()
    if (this.closed) return
    await this.pc.setLocalDescription(description)
    if (this.closed) return
    // The room socket limits a packet to 1100 bytes. Split SDP before
    // JSON escaping, and let the ordered WebSocket carry the pieces.
    const s = description.sdp!
    for (let i = 0; i < s.length; i += maxChunk)
      this.events.signal(['sdp', s.slice(i, i + maxChunk), i + maxChunk >= s.length])
  }
  signal([kind, value, end]: Message) {
    if (this.closed) return
    if (++this.signals > 64 || typeof value !== 'string' || value.length > 800)
      return this.events.down()
    this.setup = this.setup
      .then(async () => {
        if (this.closed) return
        if (kind === 'ice') {
          if (!this.receivedDescription) this.candidates.push(value)
          else await this.add(value)
          return
        }
        if (this.receivedDescription || this.sdp.length + value.length > 8192) throw Error()
        this.sdp += value
        if (end !== true) return
        const media = this.sdp.match(/^m=.*/gm)
        if (media?.length !== 1 || !media[0].startsWith('m=application ')) throw Error()
        await this.pc.setRemoteDescription({ type: this.host ? 'answer' : 'offer', sdp: this.sdp })
        this.receivedDescription = true
        if (!this.host) await this.describe()
        for (const c of this.candidates) await this.add(c)
        this.candidates = []
        this.sdp = ''
      })
      .catch(() => this.events.down())
  }
  private async add(candidate: string) {
    // A bad interface or an unsupported mDNS candidate must not rule out
    // other networks or a subsequent server-reflexive candidate.
    if (!/^candidate:\S+ 1 udp /i.test(candidate)) return
    try {
      await this.pc.addIceCandidate({ candidate, sdpMLineIndex: 0 })
      this.remote++
      if (/ typ srflx( |$)/i.test(candidate)) this.remoteMapped++
    } catch {}
  }
  send(packet: Message) {
    const ch = this.channel
    if (this.closed || ch.readyState !== 'open' || ch.bufferedAmount > 32768) return false
    try {
      ch.send(JSON.stringify(packet))
      return true
    } catch {
      return false
    }
  }
  close() {
    this.closed = true
    this.channel.close()
    this.pc.close()
  }
}
