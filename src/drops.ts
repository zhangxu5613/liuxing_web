import { Group, Mesh, Vector3, Box3, DoubleSide, MeshBasicMaterial, RingGeometry } from 'three'
import { data, geometry } from './assets'
import type { Fighter } from './combat'
import { floor, scene } from './terrain'

type Throw = { wi: number; point: Vector3; face: number; height: number }
type Drop = Throw & { end: Vector3; landing: number }

// Flat-ground fit to 9.07.16 G trials. Both players use the same pickup
// volume. A model in flight is not yet available to either one.
const travel = 80.5
const flight = 52
const onGround = 10 * 60
const radius = 16
// Original arena rim path. A short jump rises about 40 units. The
// centre of a weapon is above the head when walking, at chest height
// near the top of a jump. Rotation and bobbing are purely visual.
const respawn = 8 * 60
// Keep the pickup silhouette readable from the opposite side of the arena.
// Share marker geometry and materials across practice resets and rollbacks.
const marker = new RingGeometry(8, 8.65, 40)
const gold = new MeshBasicMaterial({
  color: 0xffd485, transparent: true, opacity: 0.83,
  fog: false, side: DoubleSide, depthWrite: false,
})
const pickupMaterials = new WeakMap<object, MeshBasicMaterial[]>()
export const stations = [0, 1, 2, 3, 6, 4, 7, 8, 9].map((index, wi) => {
  const [x, y] = data.waypoints[index]
  return { wi, end: new Vector3(x, y, floor(x, y) + 53) }
})

export class DroppedWeapons {
  private frame = 0
  private items: readonly Drop[] = []
  private ready = new Array<number>(stations.length).fill(0)
  private floating: Group[] = []
  private meshes = new Map<Drop, Group>()

  clear() {
    this.frame = 0
    this.items = []
    this.ready.fill(0)
    for (const mesh of this.floating) mesh.removeFromParent()
    this.floating = []
    this.draw()
  }
  checkpoint() {
    // A throw never changes after creation. Only the list and clock change.
    const { frame, items } = this
    const ready = this.ready.slice()
    return () => {
      this.frame = frame
      this.items = items
      this.ready = ready
    }
  }
  available(wi: number) {
    return this.frame >= this.ready[wi]
  }
  get state() {
    const dropped = this.items.map(({ wi, end, landing }) =>
      [wi, Math.round(end.x * 10), Math.round(end.y * 10), landing + onGround - this.frame].join(','),
    ).join('/')
    const timers = this.ready.map((end) => Math.max(0, end - this.frame))
    return dropped + (timers.some(Boolean) ? '~' + timers.join(',') : '')
  }
  throw(item: Throw) {
    const { point, face } = item
    const end = point.clone()
    // Stop at the last reachable patch of floor near the arena rim.
    for (let i = 1; i <= Math.ceil(travel); i++) {
      const distance = Math.min(i, travel)
      const x = point.x + Math.sin(face) * distance
      const y = point.y + Math.cos(face) * distance
      const z = floor(x, y)
      if (!Number.isFinite(z) || Math.abs(z - end.z) > 15) break
      end.set(x, y, z)
    }
    this.items = [...this.items, { ...item, end, landing: this.frame + flight }]
  }
  step(first: Fighter, second?: Fighter) {
    this.frame++
    // Ordered by landing time. Replace the list so rollback retains
    // the item on the last eligible frame, even after it was removed.
    if (this.items.length && this.items[0].landing + onGround <= this.frame)
      this.items = this.items.filter(({ landing }) => landing + onGround > this.frame)
    for (const { wi, end } of stations) {
      if (this.frame < this.ready[wi]) continue
      let winner: Fighter | undefined
      let best = 19 ** 2
      for (const f of [first, second]) {
        if (!f?.canPickUp(wi) || !f.jumps || f.jump < 19 ||
            !(f.state === 'air' || f.state === 'attack')) continue
        const d = (end.x - f.p.x) ** 2 + (end.y - f.p.y) ** 2 +
          (end.z - f.p.z - f.jump - 21) ** 2
        if (d <= best && (!winner || d < best)) {
          best = d
          winner = f
        }
      }
      if (winner) {
        winner.spare = wi
        this.ready[wi] = this.frame + respawn
        winner.emit('pickup', { fighter: winner, wi })
      }
    }
    for (const item of this.items) {
      if (item.landing > this.frame) continue
      const { wi, end } = item
      let winner: Fighter | undefined
      let best = radius * radius
      // Resolve simultaneous pickups by distance, then host order. Never
      // award the same object to two players or replace an occupied slot.
      for (const f of [first, second]) {
        if (!f?.canPickUp(wi)) continue
        const d = (end.x - f.p.x) ** 2 + (end.y - f.p.y) ** 2 + (end.z - f.p.z - f.jump) ** 2
        if (d <= best && (!winner || d < best)) {
          winner = f
          best = d
        }
      }
      if (!winner) continue
      winner.spare = wi
      this.items = this.items.filter((drop) => drop !== item)
      winner.emit('pickup', { fighter: winner, wi })
    }
  }
  // Reconcile the rendered objects once after all resimulated frames.
  draw() {
    if (this.frame) for (const { wi, end } of stations) {
      let holder = this.floating[wi]
      if (!holder) {
        this.floating[wi] = holder = new Group()
        const display = new Group()
        const ring = new Mesh(marker, gold)
        ring.position.z = -12
        holder.add(display, ring)
        const model = data.weapons[wi]
        for (const part of [model, model.left]) {
          if (!part) continue
          const [geo, mat] = geometry(part)
          let materials = pickupMaterials.get(part)
          if (!materials) {
            materials = mat.map(m => new MeshBasicMaterial({
              map: m.map, color: 0xfff1ba, side: DoubleSide, fog: false,
            }))
            pickupMaterials.set(part, materials)
          }
          const blade = new Mesh(geo, materials)
          const center = new Box3().setFromObject(blade).getCenter(new Vector3())
          blade.position.copy(center).negate()
          blade.position.x += model.left ? (part === model ? -3 : 3) : 0
          display.add(blade)
        }
        scene.add(holder)
      }
      holder.visible = this.frame >= this.ready[wi]
      holder.position.copy(end)
      holder.position.z += 1.6 * Math.sin(this.frame / 27 + wi)
      holder.children[0].rotation.set(0.36, 0, this.frame / 85 + wi, 'ZXY')
    }
    for (const [item, mesh] of this.meshes) {
      if (this.items.includes(item)) continue
      mesh.removeFromParent()
      this.meshes.delete(item)
    }
    for (const item of this.items) {
      let mesh = this.meshes.get(item)
      if (!mesh) {
        mesh = new Group()
        const base = data.weapons[item.wi]
        const model = base.forms?.[1] ?? base
        for (const part of [model, model.left]) {
          if (!part) continue
          const [geo, mat] = geometry(part)
          const blade = new Mesh(geo, mat)
          const { lo, hi } = part.box
          blade.position.set(mesh.children.length * 6, -(lo[1] + hi[1]) / 2, 0.6 - lo[2])
          mesh.add(blade)
        }
        scene.add(mesh)
        this.meshes.set(item, mesh)
      }
      const t = Math.min(1, 1 + (this.frame - item.landing) / flight)
      mesh.position.lerpVectors(item.point, item.end, t)
      mesh.position.z += (1 - t) * (item.height + 18 + 80 * t)
      mesh.rotation.z = -item.face - Math.PI / 3 + 2 * Math.PI * t
    }
  }
}
