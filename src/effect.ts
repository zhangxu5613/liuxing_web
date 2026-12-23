import { Quaternion } from 'three'

// Sample position, orientation, scale, tint and opacity from the PonEF keys.
export function sample(track, t: number) {
  const keys = track.keys
  if (t < keys[0][0] || t > keys.at(-1)[0]) return null
  const i = keys.findIndex((k) => k[0] > t)
  if (i < 1) return keys.at(-1).slice()
  const a = keys[i - 1],
    b = keys[i]
  const u = (t - a[0]) / (b[0] - a[0])
  const result = a.map((x, j) => x + (b[j] - x) * u)
  new Quaternion()
    .fromArray(a, 4)
    .normalize()
    .slerp(new Quaternion().fromArray(b, 4).normalize(), u)
    .toArray(result, 4)
  return result
}
