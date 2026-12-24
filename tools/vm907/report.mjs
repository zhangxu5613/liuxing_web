import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { dual } from './compare.mjs'
import { waitForObservedRise } from './defense.mjs'

const [file, dest, before, priorVersion = 'afdd28b'] = process.argv.slice(2)
const rows = JSON.parse(fs.readFileSync(file, 'utf8'))
const weapons = Array.from(new Set(rows.map((r) => r.w)))
assert.equal(weapons.length, 9)
assert.equal(rows.length, 2822)
assert.equal(new Set(rows.map((r) => r.key)).size, rows.length)
const valid = (r) => r.take && r.match && !r.match.error && !r.limited
const hp = (v) => (v == null ? '' : String(v))
const strikes = (x) => [0, 1].map((f) => x.events.filter((v) => v[1] === f && v[4] > 0).length)
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const same = (a, b) =>
  a.first === b.first &&
  a.second === b.second &&
  a.blocked === b.blocked &&
  eq(strikes(a), strikes(b))
if (before) {
  const prior = new Map(JSON.parse(fs.readFileSync(before, 'utf8')).map((r) => [r.key, r]))
  for (const item of rows) {
    const ref = prior.get(item.key)
    assert.ok(ref)
    assert.equal(ref.take?.try, item.take?.try)
    if (ref.match && !ref.match.error) {
      const { first, second, delta, blocked, events } = ref.match
      item.before = { first, second, delta, blocked, events }
    }
  }
}
const sourceCases = JSON.parse(fs.readFileSync(new URL('targets.json', import.meta.url)))
const source = new Set(
  sourceCases.flatMap(([a, b, mask]) =>
    [0, 1].filter((g) => mask & (1 << g)).map((g) => [a, b, g].join('-')),
  ),
)
const group = (r) => (r.limited ? '怒气不足' : r.guard ? '受击转防' : '不防御')
function classify(r) {
  if (!r.take) return r.attempted ? '未确认指定动作' : '尚未实测'
  if (r.limited) return r.take.limited ? '未转招，怒气不足' : '原版转招，待核对'
  if (!valid(r)) return '网页输入未复现'
  const a = r.take,
    b = r.match
  if (dual(a) && !dual(b))
    return r.guard && a.stun != null ? '原版恢复后再中' : '原版双中，网页未双中'
  if (!dual(a) && dual(b)) return '仅网页双中'
  if (a.blocked !== b.blocked) return '格挡结果不同'
  if (!same(a, b)) return '伤害或次数不同'
  return '伤害、次数与首触格挡一致'
}
const metric = (g, k) => g.filter(k).length
function counts(list) {
  const seen = list.filter((r) => r.take && !r.take.limited && !r.limited)
  return [
    list.length,
    metric(list, (r) => r.attempted),
    metric(list, (r) => r.take),
    metric(seen, (r) => dual(r.take)),
    metric(seen, (r) => dual(r.take) && dual(r.match)),
    metric(seen, (r) => valid(r) && same(r.take, r.match)),
    metric(seen, (r) => r.take.blocked),
  ]
}
const agg = (label, v) => '| ' + [label, ...counts(v)].join(' | ') + ' |'
const verified = rows.filter(valid)
const unresolved = verified.filter((r) => dual(r.take) && !dual(r.match))
const old = verified.filter((r) => source.has(r.key))
const alt = unresolved.filter((r) => dual(r.alternative))
const recovered = unresolved.filter((r) => r.guard && r.take.stun != null)
const errs = rows.filter((r) => r.take && !r.limited && !valid(r))
const lengths = rows.map((r) => r.attempted)
const airborne = rows.filter((r) => r.commands.includes('空中'))
const inWindow = (r) => r.take.input >= r.match.window[0] && r.take.input <= r.match.window[1]
for (const row of unresolved) row.rise = waitForObservedRise(row)
const rises = unresolved.filter((r) => r.rise)
const table = [
  '# Windows 9.07.16 九武器衔接对照',
  '',
  '按角色动作表去重，共 1,386 组可执行的相邻衔接。每组分别测不防御和前招受击后尝试防御，另测 50 组怒气不足的输入。使用每组的可达起手路径，保留完整前置动作、自动接段、形态切换和空中攻击。首个合法样本作为主样本。更早的失败、补测距离和重复试验保留在原始记录。',
  '',
  '| 范围 | 计划条件 | 已尝试 | 有效原版记录 | 原版双中 | 其中网页双中 | 伤害、次数及首触格挡相同 | 原版后招首触被挡 |',
  '|---|---:|---:|---:|---:|---:|---:|---:|',
  ...weapons.map((w) =>
    agg(
      w,
      rows.filter((r) => r.w === w),
    ),
  ),
  agg('合计', rows),
  agg('含空中输入', airborne),
  agg(
    '不防御',
    rows.filter((r) => !r.limited && !r.guard),
  ),
  agg(
    '受击转防',
    rows.filter((r) => r.guard),
  ),
  agg(
    '怒气不足',
    rows.filter((r) => r.limited),
  ),
  agg(
    '原 669 组未双中',
    rows.filter((r) => source.has(r.key) && !r.guard),
  ),
  agg(
    '原 313 组被挡',
    rows.filter((r) => source.has(r.key) && r.guard),
  ),
  '',
  '两份旧清单重叠 39 组，重叠的每组分别做两种防御条件。已有 ' +
    old.length +
    ' 个旧条件可作对照。在九武器全部有效转招中有 ' +
    unresolved.length +
    ' 个条件原版双中、网页未双中，其中 ' +
    recovered.length +
    ' 个转防条件在原版后招命中前已经观察到受击方恢复。另有 ' +
    errs.length +
    ' 个有效原版样本的网页输入未能重放。详见同目录的逐条结果。',
  '',
  '共保存 ' +
    lengths.reduce((a, b) => a + b, 0) +
    ' 局原始记录。在主对照未复现的条件里，另有 ' +
    alt.length +
    ' 个在保持起距、走位和防御策略不变，仅改变后招按键时机后可以双中。它们仍计为主对照差异。网页合法窗口外的原版按键有 ' +
    verified.filter((r) => !inWindow(r)).length +
    ' 个。窗口外的点击在对照时取最近合法帧，不能据此认定原输入在网页有效。',
  '',
  ...(before
    ? [
        '## 同一批原版样本的修正前后对照',
        '',
        '以动作编号对应。修正前使用提交 ' +
          priorVersion +
          ' 的战斗逻辑，两版重放相同的原版记录。总位移误差按切招时双方各自平面位移与原版之差的绝对值相加再取平均。仅比较两版均能重放的条件，输入映射变化另列说明。',
        '',
        '| 组别 | 有效条件 | 原版双中 | 修改前也双中 | 修改后也双中 | 修改前伤害、次数和首触格挡一致 | 修改后一致 | 修改前平均位移误差 | 修改后平均位移误差 |',
        '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
        ...[...weapons, '合计'].map((w) => {
          const list = verified.filter((r) => r.before && (w === '合计' || r.w === w))
          const sides = ['before', 'match']
          return (
            '| ' +
            [
              w,
              list.length,
              metric(list, (r) => dual(r.take)),
              ...sides.map((k) => metric(list, (r) => dual(r.take) && dual(r[k]))),
              ...sides.map((k) => metric(list, (r) => same(r.take, r[k]))),
              ...sides.map((k) =>
                (
                  list.reduce(
                    (n, r) =>
                      n + r.take.delta.reduce((d, v, i) => d + Math.abs(v - r[k].delta[i]), 0),
                    0,
                  ) / (list.length || 1)
                ).toFixed(1),
              ),
            ].join(' | ') +
            ' |'
          )
        }),
        '',
      ]
    : []),
  '## 哪些条件还没有对上',
  '',
  '按原版两段扣血、网页少一段或两段筛选。表中“其他时机可中”仅改变后招输入时机。“曾恢复”表示原版在两次扣血之间观测到待机或防御。各列可以重叠。',
  '',
  '| 武器 | 不防御未复现 | 受击转防未复现 | 网页后招首触被挡 | 原版曾恢复 | 其他时机可中 |',
  '|---|---:|---:|---:|---:|---:|',
  ...[...weapons, '合计'].map((w) => {
    const l = unresolved.filter((r) => r.w === w || w === '合计')
    return (
      '| ' +
      [
        w,
        metric(l, (r) => !r.guard),
        metric(l, (r) => r.guard),
        metric(l, (r) => r.match.blocked),
        metric(l, (r) => r.take.stun != null),
        metric(l, (r) => dual(r.alternative)),
      ].join(' | ') +
      ' |'
    )
  }),
  '',
  '共对 ' +
    metric(unresolved, (r) => r.sweep) +
    ' 个未复现条件扫描网页窗口，含主样本合计 ' +
    unresolved.reduce((n, r) => n + (r.sweep?.count ?? 0), 0) +
    ' 个可输入帧，出现 ' +
    unresolved.reduce((n, r) => n + (r.sweep?.errors ?? 0), 0) +
    ' 个重放错误。所有帧均按 60 Hz 模拟，后招按键相同但衔接帧不同也可能到达同一个转招点。其他时机能够双中的条件为 ' +
    (alt.map((r) => r.key + '（' + r.alternative.input + ' 毫秒）').join('、') || '无') +
    '。',
  '',
  '在同一批主样本中，原版按键落在网页窗口内且双方都能双中的有 ' +
    metric(verified, (r) => inWindow(r) && dual(r.take) && dual(r.match)) +
    ' 个。反过来，原版未双中而网页双中的有 ' +
    metric(verified, (r) => !dual(r.take) && dual(r.match)) +
    ' 个。单次未中不能证明所有站位都无法命中。',
  '',
  '## 防御与起身复查',
  '',
  '主重放一直按住防御，倒地后会尽早站起。在未双中的转防条件中，原版前招最后一次扣血和后招首次接触之间有 ' +
    rises.length +
    ' 条明确的起身或翻滚记录。对这些条件额外重放一次，只在倒地等待该次起身输入时松开防御，按原版观测时刻尝试对应动作，其余时间保持原防御操作。其中 ' +
    metric(rises, (r) => dual(r.rise.result)) +
    ' 条能双中。其中主重放的后招首触被格挡 ' +
    metric(rises, (r) => dual(r.rise.result) && r.match.blocked) +
    ' 条，没有接触 ' +
    metric(rises, (r) => dual(r.rise.result) && !r.match.events.some((e) => e[1] === 1)) +
    ' 条。此结果单列在防御与起身复查.csv，仍计入主重放差异。没有提前修改角色的恢复时间。',
  '',
  '在另测后招时间和另测起身输入两种复查中，仍未复现双中的有 ' +
    metric(unresolved, (r) => !dual(r.alternative) && !dual(r.rise?.result)) +
    ' 个条件。两项复查独立进行。不能把不同操作才达成的双中计入主测试。',
  '',
  '按起身时机复查后双中的记录中，网页在后招接触前确实进入相同恢复动作的有 ' +
    metric(rises, (r) => dual(r.rise.result) && r.rise.performedAt != null) +
    ' 条。另有 ' +
    metric(rises, (r) => dual(r.rise.result) && r.rise.performedAt == null) +
    ' 条在等待期间先被击中。这里核对的是输入策略对结果的影响，不代表伤害、动作和时序全部一致。',
  '',
  '## 战斗修正与依据',
  '',
  '- 大刀 309 从近身起手时可越过对手，300 在近身起手时推动对手。保留衔接中和较远起手的不同走法。双刺 237、238 的第一步按起手方向横移，240 的快速穿越保留关键帧位移。',
  '- 匕首 255、249 和忍刀 464、466、467 分别校正跨步、后拉和推挤。重锤 372 转 373 后延续上一段冲击范围，566 的两次扣血间隔按 18 份记录的中位数 268 毫秒取 16 帧。锁定时只在部分招式的过渡期短暂修正方向。',
  '- 双刺合太极在 351 穿过对手，356 挑起，357、358 保持攻击方脚下高度，受击方沿同一次抛物线下落。自动接段计入过渡帧，调整了 359 旋转与 360 进招时的横移。358 部分样本仍少一次扣血。',
  '- 匕首 253 的两个连续攻击窗口共用一次上挑。8 个样本的扣血到受击动作间隔中位数为 59.5 毫秒，网页按 4 个模拟步处理。原版 253 接 245 的两局空中平攻未扣血，网页仍能命中。这个差异保留在待核对表里。',
  '- 长枪 293 切到 294 时，气罩保留上一击剩余的判定时间。枪头只在过渡期间调整朝向。原 P07 空地及墙边场景保留了 9 击与 23 击。',
  '- 起身横滚的前 100 毫秒按原版保留起势。大刀 299 → 309 在不防御原版样本中于 1,566 毫秒出现横滚，1,709 毫秒再次扣血。网页按实际起身输入重放为 102 和 76 内部伤害，另测窗口中点才追击则落空。',
  '- 长剑、重锤各两组左右方向输入按实机动作号校正。长剑 267、匕首 343、指虎 419 保留出招时朝向，向身后攻击。',
  '- 修正匕首衔接横切时多退的一步，修正枪刺与指虎追击的前移、剑招交错旋转时的贴近和后退。大刀 306 接 307 分别验证近距离穿过目标和远距离从正面命中的倒地方向。',
  '- 大刀 565 按近身与较远的实测区别处理连续冲击。剑 274 的两脚分开检查，指虎、重锤及忍刀部分受击位移和多段判定按样本调整。短受击动作 90–94 的最短防御恢复按 154 份回放中的 395–398 毫秒校到 400 毫秒。',
  '- 指虎左右打虎在练习场配置匕首副武器时，后续出现匕首动作。补测时将第二把武器也设为指虎，再核验同武器后招。指虎 ACT 中另有 220 个跨武器表项，不计入本次同武器衔接。另有 3 条重复和 2 条共用按键。',
  '- 伤害、怒气和衔接关系继续使用原资源表。步幅、受击起移延迟、近身波及范围等为样本拟合。不同起距和对手行为仍可能出现差异。没有给指定招式组合强制命中或取消格挡。',
  '',
  '## 测量口径',
  '',
  '- 原版使用隔离的 Windows 11 虚拟机、9.07.16 单人练习场。修改练习关卡的出生点、装备、初始怒气、NPC 行为和血量，保留原始战斗程序、ACT、POS 和模型。满怒起手，持枪对手使用 8,000 内部血量。每次试验从新局开始，招式之间不干预姿势、站位或血量。',
  '- 记录宿主发送的点击、实际动作、坐标、朝向、怒气变化和扣血。普通输入要求动作序号递增，自动接段沿用动作序号。相同动作连续输入也要读到新序号。未识别目标动作或前置扣血与转防条件不符的试验不作为断连证据。怒气不足组单列记录剩余怒气及未能转入的目标。',
  '- CSV 的血量使用游戏内部整数，10 单位对应 1 点显示血量。网页对照页直接显示血量点数。原版高度相对于出生点，包含地形变化，网页高度只算离地运动。朝向角度依次取前招起点、转招和本次观测结束。次数按各段独立扣血事件统计，单招多次扣血不会算作两段。第一段从目标前招实际开始计，第二段包含随后的自动接段。动作切换和血量更新可能落在不同的采样点，同次采样合并的多次扣血无法完全拆分。',
  '- 原版主测出生间距 24。网页在同一地图上，从首次出招前的观测位置开始，空中起手换算为短跳后的模拟帧。按观察到的起身或翻滚时机发送普通输入，保留碰撞结果。前置按键按前一动作实际起点换算，受网页可用窗口限制。目标后招用最接近实测按键的合法帧。对照页另外保留固定场地最早输入的结果。输入窗口来自 POS 和进入动作的过渡，原版采样只能证明该次按键结果，不能证明两个边界。',
  '- 位移取前招开始到转入后招，按双方各自脚下平面直线距离计算。硬直一栏记录原版进入受击动作到首次观测到待机或防御的时间，网页按受击起始帧计。该数值可能包含起身或翻滚。期间发生新攻击打断或未观察到恢复时留空。状态 17 为持枪防御，64–67 和 86–88 为持枪格挡，112、113 为倒地，176–179 为翻滚。',
  '- 原版 NPC 在指定血量首次减少后通过练习脚本尝试防御，有调度延迟。网页从首次受击的下一帧持续按防御。NPC 恢复后被追击、翻滚后被命中和破防均可能形成两段伤害。双中只表示两段均扣血。原版没有出现防御姿势时不能推断对手必然无法防御。未逐帧测量所有可能的起距、前缀和输入时机。',
  '',
]
const columns = [
  '编号',
  '武器',
  '指令',
  '条件',
  '旧清单',
  '试验数',
  '主样本',
  '判定',
  '原版前招伤害',
  '原版后招伤害',
  '网页前招伤害',
  '网页后招伤害',
  '原版扣血次数',
  '网页扣血次数',
  '原版后招首触被挡',
  '网页后招首触被挡',
  '原版前招时双方间距',
  '网页前招时双方间距',
  '原版切招间距',
  '网页切招间距',
  '原版攻击位移',
  '原版受击位移',
  '网页攻击位移',
  '网页受击位移',
  '原版受击至恢复ms',
  '网页受击至恢复ms',
  '原版按键ms',
  '网页按键ms',
  '网页窗口ms',
  '原版切招ms',
  '网页切招ms',
  '原版首触间隔ms',
  '网页首触间隔ms',
  '原版受击方怒气起始/切招/结束',
  '网页受击方结束怒气',
  '原版防御出现ms',
  '原版受击状态',
  '网页受击状态',
  '实测按键与网页窗口',
  '另测双中按键ms',
  '另测前招伤害',
  '另测后招伤害',
  '原版双方结束位移',
  '网页双方结束位移',
  '原版双方相对出生点的最大高度差',
  '网页双方最大离地',
  '原版攻击方朝向',
  '原版受击方朝向',
  '原版攻击方怒气',
  '网页受击方怒气起始/切招/结束',
  '原版前招首次扣血至后招转入ms',
  '原版怒气不足余量',
  '后招消耗',
  '未复现原因',
  '原版副武器编号',
  '原位置修改前伤害（前/后）',
  '原位置修改前位移（攻/受）',
  '原位置修改前被挡',
  '网页攻击方怒气起始/切招/结束',
  '网页攻击方朝向',
  '网页受击方朝向',
  '原版受击状态变化ms/动作号',
  '网页受击状态变化ms/动作号',
  '另测输入帧数（含主样本）',
  '可双中的后招输入ms',
  '另测异常帧数',
  '另测起身动作',
  '另测起身时机ms',
  '另测起身前招伤害',
  '另测起身后招伤害',
  '原版逐次接触ms/段/攻击/受击/扣血/格挡',
  '网页逐次接触ms/段/攻击/受击/扣血/格挡',
]
function values(r) {
  const a = r.take,
    b = r.match
  const prefix = [
    r.key,
    r.w,
    r.commands,
    group(r),
    source.has(r.key) ? '是' : '',
    r.attempted,
    a?.try,
    r.outcome,
  ]
  if (!valid(r)) {
    const data = prefix
    data[columns.indexOf('原版怒气不足余量')] = a?.limited ? a.rage : null
    data[columns.indexOf('后招消耗')] = a?.cost
    data[columns.indexOf('未复现原因')] = r.error ?? b?.error
    if (a?.events) {
      data[8] = a.first
      data[9] = a.second
      data[12] = strikes(a).join('/')
      data[columns.length - 2] = JSON.stringify(a.events)
    }
    return data
  }
  const first = a.events.find((e) => e[1] === 0 && e[4] > 0)
  return [
    ...prefix,
    a.first,
    a.second,
    b.first,
    b.second,
    strikes(a).join('/'),
    strikes(b).join('/'),
    a.blocked,
    b.blocked,
    a.gap[0],
    b.gap[0],
    a.gap[1],
    b.gap[1],
    ...a.delta,
    ...b.delta,
    a.stun,
    b.stun,
    a.input,
    b.input,
    b.window.join('–'),
    a.change,
    b.change,
    a.contact,
    b.contact,
    a.rage.join('/'),
    b.rage,
    a.guard,
    a.states.map((x) => x[1]).join('→'),
    b.states.join('→'),
    a.input < b.window[0] ? '早于网页' : a.input > b.window[1] ? '晚于网页' : '窗口内',
    r.alternative?.input,
    r.alternative?.first,
    r.alternative?.second,
    a.toEnd.join('/'),
    b.toEnd.join('/'),
    a.maxHeight.join('/'),
    b.maxHeight?.join('/'),
    a.facing?.join('/'),
    a.targetFacing?.join('/'),
    a.selfRage?.join('/'),
    b.rageAt?.join('/'),
    first ? a.change - first[0] : null,
    null,
    null,
    null,
    a.secondary,
    r.before ? [r.before.first, r.before.second].join('/') : null,
    r.before?.delta.join('/'),
    r.before?.blocked,
    b.selfRage?.join('/'),
    b.facing?.join('/'),
    b.targetFacing?.join('/'),
    JSON.stringify(a.states),
    JSON.stringify(b.reactions),
    r.sweep?.count,
    r.sweep?.successes.join(' / '),
    r.sweep?.errors,
    r.rise?.pose,
    r.rise?.at,
    r.rise?.result.first,
    r.rise?.result.second,
    JSON.stringify(a.events),
    JSON.stringify(b.events),
  ]
}
for (const r of rows) {
  if (r.alternative) delete r.alternative.travel
  if (r.npc) delete r.npc.travel
  r.outcome = classify(r)
  r.source = source.has(r.key)
  r.condition = group(r)
}
function csv(row) {
  return columns.map((_, i) => '"' + hp(row[i]).replaceAll('"', '""') + '"').join(',')
}
fs.mkdirSync(dest, { recursive: true })
const save = (n, t) => fs.writeFileSync(path.join(dest, n), t)
save('逐组对照.csv', '\ufeff' + [columns, ...rows.map(values)].map(csv).join('\r\n'))
save(
  '待核对.csv',
  '\ufeff' +
    [
      columns,
      ...rows
        .filter(
          (r) =>
            !r.take ||
            (r.limited ? !r.take.limited : !valid(r) || !same(r.take, r.match) || !inWindow(r)),
        )
        .map(values),
    ]
      .map(csv)
      .join('\r\n'),
)
save('原版双中未复现.csv', '\ufeff' + [columns, ...unresolved.map(values)].map(csv).join('\r\n'))
const byPath = new Map()
for (const r of verified) {
  const key = r.w + ' ' + r.route.join('→')
  if (!byPath.has(key)) byPath.set(key, [])
  byPath.get(key).push(r)
}
const windows = [
  [
    '武器',
    '前置及前招动作号',
    '有效记录',
    '原版成功输入最早ms',
    '原版成功输入最晚ms',
    '网页最早ms',
    '网页最晚ms',
    '早于网页次数',
    '晚于网页次数',
    '原版切招中位ms',
    '网页切招中位ms',
  ],
]
function median(samples) {
  const a = samples.sort((x, y) => x - y)
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2
}
for (const list of byPath.values()) {
  const sample = list[0]
  const inputs = list.map((r) => r.take.input)
  windows.push([
    sample.w,
    sample.route.join('→'),
    list.length,
    Math.min(...inputs),
    Math.max(...inputs),
    Math.min(...list.map((r) => r.match.window[0])),
    Math.max(...list.map((r) => r.match.window[1])),
    metric(list, (r) => r.take.input < r.match.window[0]),
    metric(list, (r) => r.take.input > r.match.window[1]),
    median(list.map((r) => r.take.change)),
    median(list.map((r) => r.match.change)),
  ])
}
save('衔接时机.csv', '\ufeff' + windows.map((row) => row.join(',')).join('\r\n'))
table.push(
  '## 逐项查阅',
  '',
  '用浏览器打开同目录的九武器原版对照.html，点开一行可看双方轨迹和每次接触。逐组对照.csv 保留各条件的主样本和切招时间。原版双中未复现.csv 单列原版两段扣血而网页未双中的记录。待核对.csv 还包括伤害、次数、格挡或窗口有差异的记录。衔接时机.csv 按前置路径汇总各次成功输入的最早和最晚观测值。这是成功样本的范围，不能作为原版窗口边界。',
  '',
)
const recoveryRows = [
  [
    '编号',
    '武器',
    '指令',
    '原版恢复动作',
    '原版恢复时刻ms',
    '原版前招伤害',
    '原版后招伤害',
    '持续防御前招伤害',
    '持续防御后招伤害',
    '另测前招伤害',
    '另测后招伤害',
    '原版受击动作',
    '持续防御动作',
    '另测受击动作',
    '另测后招接触前同一恢复动作出现ms',
    '另测双中',
  ],
]
for (const r of rises) {
  const v = r.rise.result
  recoveryRows.push([
    r.key,
    r.w,
    r.commands,
    r.rise.pose,
    r.rise.at,
    r.take.first,
    r.take.second,
    r.match.first,
    r.match.second,
    v.first,
    v.second,
    r.take.states.map((e) => e[1]).join('→'),
    r.match.states.join('→'),
    v.states.join('→'),
    r.rise.performedAt,
    dual(v) ? '是' : '否',
  ])
}
save(
  '防御与起身复查.csv',
  '\ufeff' +
    recoveryRows
      .map((a) => a.map((x) => '"' + hp(x).replaceAll('"', '""') + '"').join(','))
      .join('\r\n'),
)
save(
  '两项复查仍未双中.csv',
  '\ufeff' +
    [
      columns,
      ...unresolved.filter((r) => !dual(r.alternative) && !dual(r.rise?.result)).map(values),
    ]
      .map(csv)
      .join('\r\n'),
)
// Keep defense strategies separate. Only aggregate measurements from
// before the link. A varying follow-up changes the available observation
// time, so recovery requires its own denominator.
const openerStats = [
  [
    '武器',
    '前招',
    '完整前置路径',
    '条件',
    '样本数',
    ...['原版', '网页'].flatMap((part) =>
      [
        '前招扣血样本数',
        '每次扣血值及次数',
        '每局扣血次数及局数',
        '伤害中位数',
        '伤害最小值',
        '伤害最大值',
        '首次扣血中位ms',
        '攻方位移中位',
        '受方位移中位',
        '切招间距中位',
        '切招中位ms',
        '可观测恢复数',
        '可观测恢复中位ms',
        '受击方怒气净变化中位',
        '攻击方怒气净变化中位',
      ].map((field) => part + field),
    ),
  ],
]
function histogram(values) {
  const counts = new Map()
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1)
  return Array.from(counts)
    .sort((a, b) => a[0] - b[0])
    .map(([n, k]) => n + '×' + k)
    .join('、')
}
for (const list of byPath.values()) {
  for (const guard of [0, 1]) {
    const batch = list.filter((r) => r.guard === guard)
    if (!batch.length) continue
    const first = batch[0]
    const line = [
      first.w,
      first.name.split(' → ')[0],
      first.route.join('→'),
      first.condition,
      batch.length,
    ]
    for (const key of ['take', 'match']) {
      const observations = batch.map((r) => r[key])
      const hits = observations.map((s) => s.events.filter((e) => e[1] === 0 && e[4] > 0))
      const raw = hits.flatMap((group) => group.map((e) => e[4]))
      const time = hits.filter((a) => a.length).map((a) => a[0][0])
      const loss = observations.map((s) => s.first)
      const recovery = observations.filter((s) => s.stun != null).map((s) => s.stun)
      const change = (seq) => (seq?.length >= 2 ? seq[1] - seq[0] : null)
      const center = (values) => (values.length ? +median(values).toFixed(2) : null)
      line.push(
        time.length,
        histogram(raw),
        histogram(hits.map((group) => group.length)),
        center(loss),
        Math.min(...loss),
        Math.max(...loss),
        center(time),
        center(observations.map((s) => s.delta[0])),
        center(observations.map((s) => s.delta[1])),
        center(observations.map((s) => s.gap[1])),
        center(observations.map((s) => s.change)),
        recovery.length,
        center(recovery),
        center(observations.map((s) => change(s.rageAt ?? s.rage)).filter((v) => v != null)),
        center(observations.map((s) => change(s.selfRage)).filter((v) => v != null)),
      )
    }
    openerStats.push(line)
  }
}
assert.equal(
  openerStats.slice(1).reduce((n, v) => n + v[4], 0),
  verified.length,
)
save(
  '前招统计.csv',
  '\ufeff' +
    openerStats
      .map((a) => a.map((x) => '"' + hp(x).replaceAll('"', '""') + '"').join(','))
      .join('\r\n'),
)
table.push(
  '## 按招式查数据',
  '',
  '前招统计.csv 以完整起手路径和防御条件分组，汇总 ' +
    byPath.size +
    ' 条可进入目标前招的路径。每次扣血值及次数按“内部伤害值 × 出现次数”记录。每局扣血次数及局数按“扣血次数 × 局数”记录，保留零伤害样本。位移和怒气变化从进入目标前招算到后招开始，已经消耗的起手怒气不计入这段变化。首次扣血只取实际扣血的情况。恢复时间只取没有被打断且观察到恢复的样本，需同时看可观测恢复数。',
  '',
)
save('实测说明.md', table.join('\n'))
save(
  '九武器原版对照.html',
  fs
    .readFileSync(new URL('viewer.html', import.meta.url), 'utf8')
    .replace('/*ROWS*/[]', () => JSON.stringify(rows).replaceAll('<', '\\u003c')),
)
console.log(table.slice(13, 21).join('\n'))
