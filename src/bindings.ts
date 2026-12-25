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
      ['KeyK', '防御备用'],
      ['KeyE', '换兵器'],
      ['KeyQ', '锁定 / 解锁'],
      ['KeyL', '重击'],
      ['KeyI', '突进'],
      ['KeyR', '必杀'],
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
      ['KeyG', '陪练防御'],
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
    !['KeyM', 'KeyF', 'KeyP'].includes(code)
  )
}
export function defaultsMap(): Bindings {
  return Object.fromEntries(actions.map(([code]) => [code, code]))
}
export function readBindings(input: unknown) {
  const valid = defaultsMap()
  if (!input || typeof input !== 'object') return valid
  // Migrate pre-Alt profiles without losing custom bindings.
  const saved = { AltLeft: 'AltLeft', ...(input as Bindings) }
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
