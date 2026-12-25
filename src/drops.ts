import { Group, Mesh, Vector3 } from 'three'
import { data, geometry } from './assets'
import type { Fighter } from './combat'
import { floor, scene } from './terrain'

type Throw = { wi: number; point: Vector3; face: number; height: number }
type Drop = Throw & { end: Vector3; landing: number }

// Flat-ground fit to 9.07.16 G trials. Both players use the same pickup
// volume. A model in flight is not yet available to either one.
const travel = 80.5
const flight = 52
const radius = 16

export class DroppedWeapons {
  private frame = 0
  private items: readonly Drop[] = []
  private meshes = new Map<Drop, Group>()

  clear() {
    this.frame = 0
    this.items = []
    this.draw()
  }
  checkpoint() {
    // A throw never changes after creation. Only the list and clock change.
    const { frame, items } = this
    return () => {
      this.frame = frame
      this.items = items
    }
  }
  get state() {
    return this.items.map(({ wi, end, landing }) =>
      [wi, Math.round(end.x * 10), Math.round(end.y * 10), Math.max(0, landing - this.frame)].join(','),
    ).join('/')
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
