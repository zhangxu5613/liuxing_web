import { data, Directions, books, weapons, entry } from './harness.mjs'
// Sword and knuckle starters must still be airborne at their exit.
// Use the rise for their links and the descent for isolated attacks.
export const airInputTick = (opener, linking) =>
  linking && [260, 405].includes(opener) ? 13 : 27
export const poses = Object.keys(data.moves)
  .map(Number)
  .filter((id) => data.moves[id].combat)
export const owner = (id) =>
  (id >= 226 && id <= 244) ||
  (id >= 344 && id <= 347) ||
  (id >= 350 && id <= 364) ||
  [556, 557].includes(id)
    ? 3
    : (id >= 245 && id <= 259) || (id >= 332 && id <= 336) || [343, 349, 370, 371, 558, 559].includes(id)
      ? 4
      : (id >= 315 && id <= 328) || [372, 373, 566, 567].includes(id)
        ? 5
        : (id >= 430 && id <= 459) ||
            (id >= 520 && id <= 524) ||
            [485, 486, 487, 568, 569, 570].includes(id)
          ? 6
          : (id >= 405 && id <= 429) || [488, 489].includes(id)
            ? 7
            : (id >= 461 && id <= 484) || (id >= 526 && id <= 543)
              ? 8
              : id <= 277 || [340, 341, 342, 368, 369, 560, 561].includes(id)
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
