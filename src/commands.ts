import { data } from './assets'
const { specialCost, ultimateCost } = data.rules
// Keys are physical KeyboardEvent.code positions. "Attack" is not the A movement key.
type Technique = [string, number, string, number?]
export const books: Technique[][] = [
  [
    ['W', 266, '残日红江'],
    ['S', 267, '残泉回春'],
    ['A', 269, '烛举焰残'],
    ['D', 270, '枯鹰残木'],
    ['SS', 271, '雀置喙'],
    ['SW', 272, '鹤舒翎'],
    ['WS', 274, '燕双飞'],
    ['WW', 275, '忌夏日'],
    ['SWW', 277, '忌冬雨'],
    ['AD', 561, '凤凰雏', specialCost],
    ['DA', 560, '血残气丧', specialCost],
    ['ADW', 368, '凤凰羽', ultimateCost],
  ],
  [
    ['S', 284, '打'],
    ['W', 285, '升'],
    ['DA', 286, '河东狮吼'],
    ['SS', 287, '霸王别姬'],
    ['SW', 288, '功盖三国'],
    ['WW', 289, '力拔河山'],
    ['AD', 290, '蛟龙海覆波'],
    ['SSW', 291, '虬龙扫暴阵'],
    ['ADW', 292, '应龙空翔蹴'],
    ['WWW', 571, '狂龙穿心破', specialCost],
    ['ADS', 562, '伏龙翔天破', specialCost],
    ['SWW', 293, '万圣龙王破', ultimateCost],
  ],
  [
    ['W', 299, '浪滔天'],
    ['S', 300, '断石危'],
    ['A', 301, '碎岸裂'],
    ['D', 302, '鲛鳞腾'],
    ['WW', 303, '单刀劈马'],
    ['SW', 305, '伯乐难寻'],
    ['SS', 306, '项背汗血'],
    ['AD', 374, '旋风'],
    ['ADW', 309, '疾风'],
    ['DA', 572, '狂风', specialCost],
    ['SSW', 565, '雷斩', specialCost],
    ['ADS', 310, '腥风', ultimateCost],
  ],
]
export const names: Record<number, string> = {
  260: '轻行',
  261: '正楷',
  262: '乱草',
  263: '巧篆',
  264: '重隶',
  265: '刻铭',
  268: '风残草尽',
  273: '孤雁回',
  276: '忌秋风',
  279: '刺',
  280: '进',
  281: '挑',
  282: '坠',
  283: '跋扈飞扬',
  295: '蚀月斩',
  296: '吞日斩',
  297: '殒星斩',
  298: '落崖险',
  304: '人仰马翻',
  307: '赤兔穷追',
  338: '空踢',
  339: '空踢落地',
  340: '轻行落地',
  341: '正楷落地',
  342: '刻铭下插',
  369: '凤凰羽剑波',
  294: '万圣龙王破冲击',
  312: '腥风左旋',
  313: '腥风右旋',
  563: '伏龙翔天破下击',
  573: '狂风下劈',
}
export const costs: Record<number, number> = {}
for (const [, id, label, cost] of books.flat()) {
  names[id] = label
  costs[id] = cost || 0
}
export const follow: Record<number, number> = Object.fromEntries(
  Object.entries<any>(data.moves)
    .filter(([, clip]) => clip.follow)
    .map(([id, clip]) => [id, clip.follow]),
)
// A button selects an ACT group. Its entry pose depends on the source
// action, including shortcuts straight into the damaging part of a finisher.
const groups = new Map<number, number[]>()
for (const group of data.groups) for (const id of group) groups.set(id, group)
export function entry(id: number) {
  return groups.get(id)?.[0] ?? id
}
export function chainTarget(from: number, request: number) {
  const links: number[] = data.moves[from]?.links ?? []
  return links.find((id) => entry(id) === entry(request))
}
export const direct = (s: string) => s?.startsWith('@')
// Timings for the keyboard. Keep double taps separate from the 480 ms move list.
const doubleTapMs = 250
export class Directions {
  private first = ''
  private released = false
  private hop = ''
  private step = ''
  seq = ''
  last = -1e4
  clear() {
    this.seq = ''
    this.last = -1e4
    this.first = this.hop = this.step = ''
    this.released = false
  }
  push(c: string, t: number) {
    const pair = c === this.first && this.released && t - this.last <= doubleTapMs
    this.first = pair ? '' : c
    this.released = false
    this.hop = pair ? c : ''
    this.step = c
    if (t - this.last > 480) this.seq = ''
    this.seq = (this.seq + c).slice(-3)
    this.last = t
  }
  release(c: string) {
    if (this.first === c) this.released = true
  }
  // Also register a short press released between two simulation frames.
  takeStep() {
    const step = this.step
    this.step = ''
    return step
  }
  takeHop(allowed = true) {
    if (!allowed) this.hop = this.first = ''
    // Start blending on the second press. The sequence stays available
    // to SS/SSW/SWW until an actual attack consumes it.
    const hop = this.hop
    this.hop = ''
    return hop
  }
  active(t: number) {
    return t - this.last <= 480 ? this.seq : ''
  }
  take(t: number, held: string, weapon: number, air: boolean, prior: number) {
    // A held direction already spent on the prior attack must not
    // convert a fresh, neutral press into a second directional command.
    const seq = this.active(t) || (prior ? '' : held.slice(-1))
    this.clear()
    let id = 0,
      code = ''
    if (prior === 282 && (!seq || seq === 'S')) {
      id = 283
      code = seq ? 'S' : ''
    } else if ((air && ![282, 298].includes(prior)) || prior === 260 || prior === 261) {
      code = seq.endsWith('S') ? 'S' : ''
      id = code ? [265, 282, 298][weapon] : weapon ? 338 : 260
    } else {
      for (const [pattern, pose] of books[weapon])
        if (seq.endsWith(pattern) && pattern.length > code.length) {
          id = pose
          code = pattern
        }
    }
    if (!id && prior === 267) id = 268
    if (prior && id) id = chainTarget(prior, id) ?? id
    return { command: id ? '@' + id : 'light', code }
  }
}
