import { Group, Mesh } from 'three'
import { geometry, type V } from './assets'
import { floor, scene } from './terrain'

// Cosmetic only. Create these from confirmed events, never on rollback.
const drops: Group[] = []
export function clearDroppedWeapons() {
  for (const item of drops) item.removeFromParent()
  drops.length = 0
}
export function dropWeapon({ model, point, face }: { model: any; point: InstanceType<typeof V>; face: number }) {
  const item = new Group()
  const x = point.x + Math.sin(face) * 11
  const y = point.y + Math.cos(face) * 11
  const z = floor(x, y)
  if (Number.isFinite(z)) item.position.set(x, y, z)
  else item.position.copy(point)
  item.rotation.z = -face - Math.PI / 3
  for (const part of [model, model.left]) {
    if (!part) continue
    const [geo, mat] = geometry(part)
    const mesh = new Mesh(geo, mat)
    const { lo, hi } = part.box
    mesh.position.set(item.children.length * 6, -(lo[1] + hi[1]) / 2, 0.6 - lo[2])
    item.add(mesh)
  }
  scene.add(item)
  drops.push(item)
  // Mesh geometry and materials are shared with the equipped models.
  if (drops.length > 12) drops.shift()!.removeFromParent()
}
