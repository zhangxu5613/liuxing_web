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
    ['DA', 561, '凤凰雏', specialCost],
    ['AD', 560, '血残气丧', specialCost],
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
  [
    ['W', 233, '进撵猴'],
    ['D', 237, '右揽鹊尾'],
    ['A', 238, '左揽鹊尾'],
    ['AD', 239, '双龙通臂掌'],
    ['SW', 240, '玉女穿梭'],
    ['S', 241, '七星踏'],
    ['WW', 243, '十字鞭'],
    ['ADW', 556, '祥龙摆尾', 60],
    ['SSW', 557, '乘风', 60],
    ['SAD', 244, '合太极', 100],
  ],
  [
    ['W', 250, '夜叉'],
    ['WW', 253, '曹沫举鼎'],
    ['A', 370, '荆轲现匕'],
    ['D', 255, '聂政屠犬'],
    ['S', 343, '专诸鱼肠'],
    ['SW', 257, '豫让三伏'],
    ['SS', 558, '暗犽', 60],
    ['SWW', 259, '阎罗', 100],
  ],
  [
    ['W', 316, '金刚抱拳'],
    ['S', 317, '金刚拜塔'],
    ['SW', 319, '下山虎'],
    ['WW', 320, '墨云鹤游空'],
    ['SS', 321, '奔雷炎华光'],
    ['DA', 323, '双连金钟破'],
    ['AD', 322, '三击铜鼓冲'],
    ['ADS', 372, '伏虎腾翔跌'],
    ['ADW', 566, '焚雷震八方', 60],
    ['SWW', 567, '金钟罩', 100],
    ['SSW', 325, '俯爆压头灯', 100],
  ],
  [
    ['A', 430, '持枪式'],
    ['SS', 431, '拔刀式'],
    ['S', 438, '邪蛇'],
    ['WW', 568, '霸王落', 60],
  ],
  [
    ['AD', 411, '虎爪旋破'],
    ['AA', 412, '左打虎'],
    ['DD', 413, '右打虎'],
    ['S', 414, '虎扫尾'],
    ['SS', 415, '奔虎箭疾'],
    ['ADW', 416, '虎啸波', 60],
    ['SW', 417, '虎扬头'],
    ['WW', 418, '虎王崩击'],
    ['WS', 419, '猛虎靠山'],
    ['SWW', 420, '疯虎百烈'],
    ['SSW', 489, '饿虎嗜血', 100],
    ['ADS', 421, '虎王虐袭杀', 100],
  ],
  [
    ['W', 463, '忍跃斩'],
    ['S', 464, '忍横斩'],
    ['WS', 466, '忍刀插地'],
    ['SSW', 470, '忍刀夹头'],
    ['SW', 471, '忍升龙腿'],
    ['ADW', 472, '忍剪刀脚'],
    ['WW', 526, '忍瞬移·前'],
    ['DD', 527, '忍瞬移·右'],
    ['AA', 528, '忍瞬移·左'],
    ['SS', 529, '忍瞬移·后'],
    ['AD', 540, '忍刀压制', 10],
    ['ADWS', 468, '忍同归于尽', 50],
    ['ADS', 535, '忍法隐身', 50],
    ['SWW', 473, '忍暴怒爆弹', 50],
  ],
]
export const forms: Technique[][] = [
  books[6],
  [
    ['D', 440, '持刀式'],
    ['SS', 441, '拔刀式'],
    ['W', 443, '勾'],
    ['WW', 444, '轮'],
    ['S', 445, '回'],
    ['SW', 570, '勾魂锁', 60],
  ],
  [
    ['D', 447, '持刀式'],
    ['A', 448, '持枪式'],
    ['SW', 449, '一闪'],
    ['WS', 450, '一减'],
    ['SSW', 451, '死斗', 100],
  ],
]
export const skies: Technique[][] = [
  [
    ['', 260, '轻行'],
    ['S', 265, '刻铭'],
  ],
  [
    ['', 338, '空踢'],
    ['S', 282, '坠'],
  ],
  [
    ['', 338, '空踢'],
    ['S', 298, '落崖险'],
  ],
  [
    ['', 226, '小狮戏珠'],
    ['W', 228, '穿云脚'],
    ['S', 235, '湖探月'],
  ],
  [
    ['', 245, '姑获'],
    ['S', 252, '罗刹'],
    ['WS', 256, '鬼弹'],
    ['SS', 559, '降神', 60],
  ],
  [
    ['', 338, '空踢'],
    ['S', 318, '金刚叩首'],
  ],
  [
    ['', 458, '空踢'],
    ['S', 446, '封灵之击'],
  ],
  [
    ['', 405, '跃虎脚'],
    ['S', 410, '虎出栅'],
  ],
  [
    ['', 478, '忍空竖劈'],
    ['S', 465, '忍空下踏'],
    ['WW', 530, '忍空移·前'],
    ['DD', 531, '忍空移·右'],
    ['AA', 532, '忍空移·左'],
    ['SS', 533, '忍空移·后'],
  ],
]
export const airPose = (id: number) =>
  skies.some((rows) => rows.some((row) => row[1] === entry(id)))
export const formLight = [432, 442, 520]
export const listFor = (wi: number, form = 0) => (wi === 6 ? forms[form] : books[wi])
export const names: Record<number, string> = {
  367: '气爆',
  227: '右摆莲',
  229: '单鞭腿',
  230: '左扇手',
  231: '右扇手',
  232: '虎归山',
  234: '马分鬃',
  236: '海底针',
  242: '跨虎步',
  246: '奔云',
  247: '鹏翼',
  248: '太岁',
  249: '九尾',
  251: '旱魃',
  258: '豫让三伏·刺',
  371: '荆轲现匕·踢',
  315: '金刚洞月',
  373: '伏虎腾翔跌·砸',
  432: '裂颜击',
  433: '断肩击',
  434: '斩腰击',
  439: '土龙',
  442: '劈',
  520: '破喉击',
  521: '贪噬',
  522: '贪噬·出鞘',
  523: '弧月',
  569: '霸王落·地牙',
  406: '飞虎脚',
  407: '虎探爪',
  408: '击虎须',
  409: '断虎牙',
  461: '忍挂踢',
  462: '忍下踢',
  467: '忍刀后拉',
  474: '忍暴怒环杀',
  479: '忍空横斩',
  541: '压制·踩踏',
  542: '压制·再踩',
  543: '压制·收刀',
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
for (const [, id, label, cost] of [...books, ...forms.slice(1), ...skies].flat()) {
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
  beginJump(t: number, weapon: number) {
    // W and Space can straddle a tick on a dagger WS input. Carry only
    // a recent, unspent prefix of a multi-key air move, never the hop.
    const first = this.seq.slice(-1)
    const at = this.last
    this.clear()
    if (first && t - at <= doubleTapMs &&
        skies[weapon]?.some(([seq]) => seq.length > 1 && seq.startsWith(first))) {
      this.seq = first
      this.last = at
    }
  }
  push(c: string, t: number) {
    const pair = c === this.first && this.released && t - this.last <= doubleTapMs
    this.first = pair ? '' : c
    this.released = false
    this.hop = pair ? c : ''
    this.step = c
    if (t - this.last > 480) this.seq = ''
    this.seq = (this.seq + c).slice(-4)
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
  take(t: number, held: string, weapon: number, air: boolean, prior: number, form = 0) {
    // A held direction already spent on the prior attack must not
    // convert a fresh, neutral press into a second directional command.
    const seq = this.active(t) || (prior ? '' : held.slice(-1))
    this.clear()
    let id = 0,
      code = ''
    if (weapon >= 3) {
      // Resolve the next button against the destination group. A diving
      // strike can end on the ground and a launcher can lead to an air cut.
      const links: number[] = data.moves[prior]?.links ?? []
      const airborne = links.length
        ? links.every(airPose) || (prior === 558 && seq.endsWith('SS'))
        : air || (!!prior && airPose(prior))
      const table = airborne ? skies[weapon] : listFor(weapon, form)
      for (const [pattern, pose] of table)
        if (seq.endsWith(pattern) && (!id || pattern.length > code.length)) {
          id = pose
          code = pattern
        }
      if (!id && weapon === 6) id = formLight[form]
      if (!seq && prior === 541) id = 542
      // A neutral press after 七星踏 or 邪蛇 selects the light group.
      // Repeating S still requests 跨虎步 or 土龙.
      if (!seq && [233, 235, 250, 466].includes(prior)) id = prior
    } else if (prior === 282 && (!seq || seq === 'S')) {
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
