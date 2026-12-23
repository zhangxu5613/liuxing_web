import * as T from 'three'
import { data } from './assets'
export const scene = new T.Scene()
const terrain = []
const v = data.stage.v
const ids = data.stage.groups['sn06mian5.jpg']
for (let i = 0; i < ids.length; i += 3) {
  const [a, b, c] = ids.slice(i, i + 3).map((j) => v[j])
  const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
  if (Math.abs(den) > 0.001) terrain.push({ a, b, c, den })
}
export function floor(x, y) {
  let best = -Infinity
  for (const { a, b, c, den } of terrain) {
    const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / den
    if (u < -0.0001 || u > 1.0001) continue
    const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / den
    if (v >= -0.0001 && u + v <= 1.0001) best = Math.max(best, u * a[2] + v * b[2] + (1 - u - v) * c[2])
  }
  return best
}
