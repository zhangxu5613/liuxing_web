import * as T from 'three'
import { data } from './assets'
export const scene = new T.Scene()
let terrain = []
let v = data.stage.v
let ids = data.stage.groups['sn06mian5.jpg']
function rebuild(vertices = v, indices = ids) {
  terrain = []
  v = vertices
  ids = indices
  for (let i = 0; i < ids.length; i += 3) {
    const [a, b, c] = ids.slice(i, i + 3).map((j) => v[j])
    const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
    if (Math.abs(den) > 0.001) terrain.push({ a, b, c, den })
  }
}
rebuild()
function sample(x: number, y: number, faces: typeof terrain) {
  let best = -Infinity
  for (const { a, b, c, den } of faces) {
    const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / den
    if (u < -0.0001 || u > 1.0001) continue
    const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / den
    if (v >= -0.0001 && u + v <= 1.0001)
      best = Math.max(best, u * a[2] + v * b[2] + (1 - u - v) * c[2])
  }
  return best
}

export function floor(x: number, y: number) {
  return sample(x, y, terrain)
}

// A character has thousands of rendered vertices but the arena is static.
// Group overlapping faces once, preserving the exact barycentric floor test.
const cell = (n: number) => Math.floor(n / 32)
const key = (x: number, y: number) => x + 1024 * y
let grid = new Map<number, typeof terrain>()
function rebuildGrid() {
  grid = new Map()
  for (const face of terrain) {
    const { a, b, c } = face
    const lo = (axis: number) => cell(Math.min(a[axis], b[axis], c[axis]) - 1)
    const hi = (axis: number) => cell(Math.max(a[axis], b[axis], c[axis]) + 1)
    for (let x = lo(0); x <= hi(0); x++)
      for (let y = lo(1); y <= hi(1); y++) {
        const k = key(x, y)
        if (!grid.has(k)) grid.set(k, [])
        grid.get(k)!.push(face)
      }
  }
}
rebuildGrid()
export let highestFloor = Math.max(...ids.map((i) => v[i][2])) + 0.01
export function setStoryFloor(vertices: number[][], indices: number[]) {
  if (!vertices.length || indices.length < 3) return
  // Story GMB files contain walls, ceilings, props and collision shells in
  // the same index buffer.  Only upward-facing triangles are valid floor
  // samples.  Without this filter a tall wall can become the "highest floor"
  // when the player walks beside it.
  const floor: number[] = []
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = vertices[indices[i]], b = vertices[indices[i + 1]], c = vertices[indices[i + 2]]
    if (!a || !b || !c) continue
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2]
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2]
    const nz = abx * acy - aby * acx
    const area = Math.hypot(abz * acy - aby * acz, abx * acz - abz * acx, nz)
    if (area > 0.001 && nz / area > 0.18) floor.push(indices[i], indices[i + 1], indices[i + 2])
  }
  rebuild(vertices, floor.length >= 3 ? floor : indices)
  rebuildGrid()
  highestFloor = Math.max(...vertices.map((point) => point[2])) + 0.01
}
export function resetFloor() {
  rebuild(data.stage.v, data.stage.groups['sn06mian5.jpg'])
  rebuildGrid()
  highestFloor = Math.max(...ids.map((i) => v[i][2])) + 0.01
}
export function surfaceHeight(x: number, y: number) {
  const faces = grid.get(key(cell(x), cell(y)))
  return faces ? sample(x, y, faces) : -Infinity
}
