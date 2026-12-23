import { data, Directions, books, weapons, entry } from './harness.mjs'
export const poses = Object.keys(data.moves)
  .map(Number)
  .filter((id) => data.moves[id].combat)
export const owner = (id) =>
  id <= 277 || [340, 341, 342, 368, 369, 560, 561].includes(id)
    ? 0
    : id <= 294 || [338, 339, 562, 563, 571].includes(id)
      ? 1
      : 2
export function keysFor(w, id) {
  const first = entry(id)
  if (first === weapons[w].light[0] || [260, 338].includes(first)) return ''
  if ([265, 282, 298].includes(first)) return 'S'
  return books[w].find((r) => r[1] === first)?.[0]
}
export function press(w, seq, prior = 0, air = false, held = '') {
  const dir = new Directions()
  let t = 0
  for (const key of seq) {
    dir.push(key, (t += 80))
    dir.release(key)
  }
  return dir.take(t + 30, held, w, air, prior).command
}
