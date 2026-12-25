// The combat engine and the wire format always use canonical inputs.
// Only the local keyboard and mouse layer is remapped.
export const controls = [
  [
    '移动',
    [
      ['KeyW', '前进'],
      ['KeyS', '后退'],
      ['KeyA', '左移'],
      ['KeyD', '右移'],
      ['Space', '跳跃'],
      ['ShiftLeft', '翻滚'],
      ['AltLeft', '假死'],
    ],
  ],
  [
    '战斗',
    [
      ['Mouse0', '攻击'],
      ['KeyJ', '攻击备用'],
      ['Mouse2', '防御'],
      ['KeyE', '切换主副手'],
      ['KeyF', '气爆解围（60 怒气）'],
      ['KeyG', '丢弃备用兵器'],
      ['KeyO', '自杀并复活'],
      ['KeyQ', '锁定 / 解锁'],
      ['KeyL', '重击'],
      ['KeyI', '突进'],
      ['KeyH', '招式表'],
    ],
  ],
  [
    '视角',
    [
      ['ArrowLeft', '左转'],
      ['ArrowRight', '右转'],
      ['ArrowUp', '抬头'],
      ['ArrowDown', '低头'],
    ],
  ],
  [
    '练习',
    [
      ['KeyT', '复位'],
      ['KeyN', '陪练防御'],
      ['KeyB', '受击转防'],
      ['KeyV', '房间陪练'],
    ],
  ],
] as const
export const actions: [string, string][] = controls.flatMap(([, rows]) =>
  rows.map(([code, name]): [string, string] => [code, name]),
)
export type Bindings = Record<string, string>
const special: Record<string, string> = {
  Mouse0: '左键',
  Mouse1: '中键',
  Mouse2: '右键',
  Mouse3: '侧键 1',
  Mouse4: '侧键 2',
  Space: '空格',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ShiftLeft: 'Shift',
  AltLeft: 'Alt',
  ControlLeft: '左 Ctrl',
  ControlRight: '右 Ctrl',
  Backquote: '~',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  CapsLock: 'Caps',
  Home: 'Home',
  End: 'End',
}
export function keyName(code: string) {
  return special[code] || code.replace(/^(Key|Digit)/, '').replace('Numpad', '小键盘 ')
}
export function allowed(code: string) {
  return (
    (Object.hasOwn(special, code) || /^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/.test(code)) &&
    !['KeyM', 'KeyP'].includes(code)
  )
}
export function defaultsMap(): Bindings {
  return Object.fromEntries(actions.map(([code]) => [code, code]))
}
export function readBindings(input: unknown) {
  const valid = defaultsMap()
  if (!input || typeof input !== 'object') return valid
  // The old K and G actions changed meaning. Keep unrelated custom
  // shortcuts, and make room for the new actions without duplicates.
  const saved: Bindings = { AltLeft: 'AltLeft', KeyF: 'KeyF', ...(input as Bindings) }
  if (!saved.KeyO && !saved.KeyN) {
    const added = ['KeyG', 'KeyN', 'KeyO']
    for (const code of added) saved[code] = code
    const taken = new Set(added)
    const displaced: string[] = []
    for (const key of Object.keys(valid)) {
      if (added.includes(key)) continue
      if (taken.has(saved[key])) displaced.push(key)
      else taken.add(saved[key])
    }
    for (const key of displaced) {
      if (taken.has(key)) continue
      saved[key] = key
      taken.add(key)
    }
    const free = Object.keys(valid).filter((key) => !taken.has(key))
    for (const key of displaced) if (saved[key] !== key) saved[key] = free.shift()!
  }
  const values = Object.keys(valid).map((k) => saved[k])
  if (
    !values.every((k) => typeof k === 'string' && allowed(k)) ||
    new Set(values).size !== values.length
  )
    return valid
  for (const key of Object.keys(valid)) valid[key] = saved[key]
  return valid
}
export function validPlayerName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.trim() === name &&
    Array.from(name).length <= 16 &&
    /[^\s\p{Cf}]/u.test(name) &&
    !/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}\uFFFD]/u.test(name)
  )
}
