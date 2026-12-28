import { costumeScale } from './costume'
import {
  MathUtils,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Euler,
  type SkinnedMesh,
} from 'three'
import type { Rig } from './assets'
import { surfaceHeight, highestFloor } from './terrain'

// Bind-space coefficients of the displayed vertices. The imported SKC mesh
// binds at identity. Fold the edge correction in curvedSkin into the same
// weighted sum as the position, with no translation on the edge direction.
const surfaces = new WeakMap<BufferGeometry, Float32Array>()
function surface(geometry: BufferGeometry) {
  const found = surfaces.get(geometry)
  if (found) return found
  const { position, skinIndex, skinWeight, edgeVector, weightDelta } = geometry.attributes
  const packed: number[] = []
  // Only indexed vertices are drawn. Contact-only vertices can remain in
  // the same buffer when a corner was rounded in the refined model.
  const indices = Array.from(new Set(geometry.index!.array))
  const loose = geometry.userData.loose
  if (loose) indices.sort((i,j) => loose[i] - loose[j])
  for (const i of indices) {
    const start = packed.length
    packed.push(0, loose?.[i] ? i : -1)
    for (let j = 0; j < 4; j++) {
      const k = 4 * i + j
      const w = skinWeight.array[k] / (skinWeight.normalized ? 255 : 1),
        d = weightDelta?.array[k] ?? 0
      if (!w && !d) continue
      packed.push(16 * skinIndex.array[k], w)
      for (let a = 0; a < 3; a++)
        packed.push(w * position.array[3 * i + a] + (d ? d * edgeVector.array[3 * i + a] : 0))
    }
    packed[start] = packed.length
  }
  const values = new Float32Array(packed)
  surfaces.set(geometry, values)
  return values
}

// Test the actual interpolated pose, including root motion, against the
// deck under each vertex. A foot-only height misses the head and back
// when lying down. Never pull a jump or an airborne attack down to earth.
export const groundMargin = 0.05
export function groundLift(mesh: SkinnedMesh) {
  const points = surface(mesh.geometry)
  mesh.skeleton.update()
  const m = mesh.skeleton.boneMatrices
  const cloth = mesh.geometry.attributes.hemLift
  const panel = mesh.geometry.userData.panel
  const pos = mesh.geometry.attributes.position.array
  let changed = false
  let lift = 0
  for (let i = 0; i < points.length; ) {
    const end = points[i++], hem = points[i++]
    // Only the white skirt's small moving panel needs live bind positions.
    const moving = panel && hem >= panel[0] && hem < panel[1]
    let x = 0,
      y = 0,
      z = 0
    while (i < end) {
      const k = points[i++],
        w = points[i++],
        a = moving ? w * pos[3 * hem] : points[i],
        b = moving ? w * pos[3 * hem + 1] : points[i + 1],
        c = moving ? w * pos[3 * hem + 2] : points[i + 2]
      i += 3
      x += m[k] * a + m[k + 4] * b + m[k + 8] * c + m[k + 12] * w
      y += m[k + 1] * a + m[k + 5] * b + m[k + 9] * c + m[k + 13] * w
      z += m[k + 2] * a + m[k + 6] * b + m[k + 10] * c + m[k + 14] * w
    }
    // Rigid points come first. Only the cloth vertices themselves should
    // bend if a trailing ribbon would otherwise lift the whole body.
    const correction = z + lift < highestFloor + groundMargin
      ? Math.max(0, surfaceHeight(x, y) + groundMargin - z - lift) : 0
    if (hem < 0) lift += correction
    else if (cloth.array[hem] !== correction) {
      cloth.array[hem] = correction
      changed = true
    }
  }
  if (changed) cloth.needsUpdate = true
  return lift
}

const up = new Vector3(0, 0, 1)
// Blend the slope in as the pelvis and upper spine settle. Sample a span
// comparable to the body length so a single triangle seam cannot flip the
// entire character. The final vertex pass handles crests and ramp edges.
function alignProne(r: Rig) {
  if ((r.last < 95 || r.last > 120) && (r.last < 176 || r.last > 179)) return
  const { x, y } = r.group.position
  const height =
    Math.max(r.bones[0].matrixWorld.elements[14], r.bones[11].matrixWorld.elements[14]) -
    surfaceHeight(x, y)
  const weight = 1 - MathUtils.smoothstep(height, 6, 17)
  if (!weight) return
  const radius = 16
  const dx = surfaceHeight(x + radius, y) - surfaceHeight(x - radius, y)
  const dy = surfaceHeight(x, y + radius) - surfaceHeight(x, y - radius)
  if (!Number.isFinite(dx + dy) || Math.abs(dx) + Math.abs(dy) < 1e-5) return
  const normal = new Vector3(-dx * weight, -dy * weight, 2 * radius).normalize()
  const old = r.group.rotation.clone()
  r.group.quaternion.premultiply(new Quaternion().setFromUnitVectors(up, normal))
  r.group.updateMatrixWorld(true)
  return old
}

// Move body, attachments and held weapons together for this draw only.
// Animation snapshots, hits and rollback retain the simulation transforms.
export function drawGrounded(rigs: Rig[], draw: () => void, elapsed = 0) {
  const changes: { rig: Rig; z: number; scale: number; rotation?: Euler }[] = []
  try {
    for (const rig of rigs) {
      if (!rig.mesh.visible) continue
      const group = rig.group
      const scale = rig.mesh.scale.x
      const previous = { rig, z: group.position.z, scale, rotation: undefined as Euler | undefined }
      if (rig.costume) {
        changes.push(previous)
        rig.mesh.scale.setScalar(scale * (rig.motion?.scale ?? costumeScale))
        group.updateMatrixWorld(true)
      }
      previous.rotation = alignProne(rig)
      if (elapsed > 0) rig.motion?.advance(elapsed)
      const dz = groundLift(rig.costume ?? rig.mesh)
      if (!previous.rotation && !dz) continue
      if (!rig.costume) changes.push(previous)
      group.position.z += dz
      group.updateMatrixWorld(true)
    }
    draw()
  } finally {
    for (const { rig, z, rotation, scale } of changes) {
      if (rig.costume) rig.mesh.scale.setScalar(scale)
      rig.group.position.z = z
      if (rotation) rig.group.rotation.copy(rotation)
      rig.group.updateMatrixWorld(true)
      rig.mesh.skeleton.update()
      rig.motion?.skeleton.update()
    }
  }
}
