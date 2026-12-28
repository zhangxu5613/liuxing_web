import * as T from 'three'
import { data, Rig, V } from './assets'

const parts = [
  ...data.weapons,
  ...data.weapons.flatMap((w) => [w.left, ...(w.forms || [])].filter(Boolean)),
]
export const partIndex = (model: any) => parts.indexOf(model)
const boxes = parts.map(
  ({ box: { lo, hi } }) => new T.Box3(new V().fromArray(lo), new V().fromArray(hi)),
)
// Outside an Attack interval only the visible weapon can keep contact
// alive. The extra padding of *at would otherwise join successive thrusts.
const solidBounds = parts.map(({ v }) =>
  new T.Box3().setFromPoints(v.map((p) => new V().fromArray(p))),
)
// The oversized hbat box extends beyond the end of the grip. Keep the
// original edge reach, but the empty space past the pommel cannot strike.
boxes[2].max.y = solidBounds[2].max.y
// Only used to decide whether a grazing cut has cleared the body.
// A hit still requires the original, unexpanded box to intersect the skin.
const exitBounds = boxes.map((box) => {
  const size = box.getSize(new V())
  return box.clone().expandByScalar(Math.max(size.x, size.z))
})
const tri = new T.Triangle()
const at = new V(),
  q = new T.Quaternion(),
  world = new T.Matrix4(),
  inverse = new T.Matrix4()
const scale = new V(1, 1, 1)

// Transform the animated SKC surface into the GMB attack box's local space.
// Outcodes reject triangles on the same side without a separating-axis test.
class Surface {
  separated = false
  points: T.Vector3[]
  local: T.Vector3[]
  codes: Uint8Array
  indices: ArrayLike<number>
  constructor(mesh: T.SkinnedMesh) {
    const contact = mesh.geometry.userData.contact
    const n = contact?.count ?? mesh.geometry.attributes.position.count
    this.points = Array.from({ length: n }, () => new V())
    this.local = this.points.map(() => new V())
    this.codes = new Uint8Array(n)
    this.indices = contact?.indices ?? mesh.geometry.index!.array
  }
  read(mesh: T.SkinnedMesh) {
    this.points.forEach((p, i) => mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld))
  }
  test(box: T.Box3, previous: Surface | undefined, t: number) {
    this.separated = false
    const { min: l, max: h } = box
    const { indices, local, codes } = this
    let mask = 63
    for (let i = 0; i < this.points.length; i++) {
      const p = local[i]
      if (previous && t < 1) p.lerpVectors(previous.points[i], this.points[i], t)
      else p.copy(this.points[i])
      p.applyMatrix4(inverse)
      const code =
        (p.x < l.x ? 1 : p.x > h.x ? 2 : 0) |
        (p.y < l.y ? 4 : p.y > h.y ? 8 : 0) |
        (p.z < l.z ? 16 : p.z > h.z ? 32 : 0)
      if (!code) return p.clone().applyMatrix4(world)
      mask &= code
      codes[i] = code
    }
    if (mask) {
      // A clear separating plane is an actual exit. Empty space between
      // two arms or triangles in a single sweep is not another blow.
      this.separated = true
      return null
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2]
      if (codes[a] & codes[b] & codes[c]) continue
      tri.set(local[a], local[b], local[c])
      if (box.intersectsTriangle(tri)) return tri.getMidpoint(new V()).applyMatrix4(world)
    }
    return null
  }
}

// One sensor per attacker/target. Distinguish a swept crossing from the
// overlap at the end of a tick: the latter alone latches the next tick.
export class WeaponSensor {
  private target?: Rig
  private current?: Surface
  private previous?: Surface
  private revision = -1
  touching = false
  reset() {
    this.revision = -1
    this.touching = false
  }
  // The next sweep uses only the current surface as its predecessor.
  // Store coordinates only during a continuous contact interval.
  checkpoint() {
    const { revision, touching } = this
    const pts = revision >= 0 ? this.current?.points : undefined
    const xyz = pts ? new Float64Array(pts.length * 3) : undefined
    if (xyz) pts.forEach((p, i) => p.toArray(xyz, 3 * i))
    return () => {
      this.revision = revision
      this.touching = touching
      if (xyz) this.current.points.forEach((p, i) => p.fromArray(xyz, 3 * i))
    }
  }
  // Reuse the current skinned vertices when both the weapon and an
  // authored Attack_Box are active. An effect never latches a blade hit.
  effectBox(rig: Rig, matrix: T.Matrix4, extent: T.Vector3) {
    let surface = this.current
    if (!surface || rig !== this.target || this.revision !== rig.revision) {
      surface = new Surface(rig.mesh)
      surface.read(rig.mesh)
    }
    world.copy(matrix)
    inverse.copy(matrix).invert()
    return surface.test(new T.Box3(extent.clone().negate(), extent), undefined, 1)
  }
  limbContact(rig: Rig, joint: T.Vector3, parent: T.Vector3) {
    const axis = joint.clone().sub(parent)
    const length = axis.length()
    if (!length) return null
    const rotation = new T.Quaternion().setFromUnitVectors(new V(0, 0, 1), axis.normalize())
    const matrix = new T.Matrix4().makeRotationFromQuaternion(rotation)
    matrix.setPosition(joint.clone().lerp(parent, 0.5))
    return this.effectBox(rig, matrix, new V(2, 2, length / 2))
  }
  sweep(
    weapon: number,
    rig: Rig,
    from: T.Vector3,
    to: T.Vector3,
    old: T.Quaternion,
    rotation: T.Quaternion,
    active = true,
    grazingCut = false,
  ) {
    if (this.target !== rig) {
      this.target = rig
      this.current = new Surface(rig.mesh)
      this.previous = new Surface(rig.mesh)
      this.reset()
    }
    if (rig.revision === this.revision) return { point: null, entered: false }
    const continuous = rig.revision === this.revision + 1
    this.revision = rig.revision
    const temp = this.previous
    this.previous = this.current
    this.current = temp
    this.current.read(rig.mesh)
    const box = active ? boxes[weapon] : solidBounds[weapon]
    const dims = boxes[weapon].getSize(new V())
    const arc = old.angleTo(rotation) * Math.max(-box.min.y, box.max.y)
    const steps = Math.max(1, Math.ceil((from.distanceTo(to) + arc) / Math.min(dims.x, dims.z)))
    let inside = this.touching,
      point: T.Vector3 | null = null,
      overlap: T.Vector3 | null = null,
      entered = false
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      at.lerpVectors(from, to, t)
      q.slerpQuaternions(old, rotation, t)
      world.compose(at, q, scale)
      inverse.copy(world).invert()
      const p = this.current.test(box, continuous ? this.previous : undefined, t)
      if (p && !overlap) overlap = p
      if (p && !inside && (weapon !== 2 || !this.touching)) {
        entered = true
        point = p
      }
      // Keep a single sweep through a torso and its limbs latched while
      // there is no separating plane, even on substeps between triangles.
      if (!p && inside && active && grazingCut && this.current.separated) {
        // On a shallow pass the tip can lose the surface for a substep.
        // Require clearance by one blade width before rearming the sweep.
        this.current.test(exitBounds[weapon], continuous ? this.previous : undefined, t)
      }
      inside = !!p || ((weapon >= 2 || grazingCut) && active && inside && !this.current.separated)
    }
    this.touching = inside
    return { point, entered, overlap }
  }
}
