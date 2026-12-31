import { Bone, BufferAttribute, BufferGeometry, DynamicDrawUsage, Euler, MathUtils, Quaternion, Skeleton, Vector3 } from 'three'

// Median visible boot-to-ornament heights in the default blade stance.
// Use one constant ratio for every animation, including jumps and knockdowns.
export const costumeScale = 32.87 / 42
export const whiteScale = 0.80075
// Removing the separate four-point head ornament shortens the packed mesh.
// Preserve the character's visible height by scaling the remaining costume
// to the same reference height as the other roster models.
const ornamentFreeScale = 0.907178274722609
const whiteOrnamentFreeScale = 0.8873589945462242
const chains = [[6, 6], [95, 3], [150, 8], [104, 4], [83, 3], [20, 2], [36, 2]]
const angle = new Euler()
const rotation = new Quaternion()
const world = new Quaternion()
const offset = new Vector3(), speed = new Vector3(), accel = new Vector3()

// The standalone viewer uses +Y up. The game uses +Z up. Pivots are
// already in game space. Integrate displacements in the viewer's units.
class Spring {
  rest: Vector3
  bind: Quaternion
  position = new Vector3()
  velocity = new Vector3()
  last = new Vector3()
  lastSpeed = new Vector3()
  previous = 0
  omega: number
  damping: number
  response: number
  limit: number
  turn: number
  constructor(public id: number, public bone: Bone, public axis: Vector3, private units: number) {
    this.rest = bone.position.clone()
    this.bind = bone.quaternion.clone()
    const chain = chains.find(([start, count]) => id >= start && id < start + count)
    if (chain) {
      const [start, count] = chain
      this.omega = 17 - 6 * (id - start) / count
      this.damping = 0.47
      this.response = 0.55
      this.limit = 4
      this.turn = start === 104 ? 0.022 : start === 150 ? 0.027 : 0.045
    } else {
      this.omega = id === 161 ? 13 : id === 103 ? 21 : 22
      this.damping = id === 161 ? 0.4 : 0.32
      this.response = id === 161 ? 0.5 : 0.43
      this.limit = id === 161 ? 5 : 2.1
      this.turn = 0
      axis.setScalar(0)
    }
  }
  restore() {
    this.bone.position.copy(this.rest)
    this.bone.quaternion.copy(this.bind)
  }
  apply(dt: number) {
    const { bone, position: p, velocity: v, limit } = this
    offset.copy(this.axis).applyMatrix4(bone.matrixWorld).divideScalar(this.units)
    speed.subVectors(offset, this.last)
    // Reset on a respawn, preview replacement or a long suspended frame.
    if (!this.previous || speed.lengthSq() > 250 ** 2 || dt > 0.1 || dt <= 0) {
      p.setScalar(0)
      v.setScalar(0)
      speed.setScalar(0)
      accel.setScalar(0)
    } else {
      speed.divideScalar(dt)
      accel.subVectors(speed, this.lastSpeed).multiplyScalar(2 / (dt + this.previous))
        .clampLength(0, 3200)
    }
    this.previous = dt
    this.last.copy(offset)
    this.lastSpeed.copy(speed)
    if (!dt || dt > 0.1) return
    const steps = Math.ceil(dt * 180), h = dt / steps
    const damping = Math.exp(-2 * this.damping * this.omega * h)
    for (let i = 0; i < steps; i++) {
      v.addScaledVector(accel, -this.response * h)
        .addScaledVector(p, -this.omega * this.omega * h).multiplyScalar(damping)
      p.addScaledVector(v, h)
      if (p.lengthSq() > limit * limit) {
        p.setLength(limit)
        v.addScaledVector(p, -Math.max(0, v.dot(p)) / (limit * limit))
      }
    }
    // Sample the undeformed pose for every anchor before updating matrices.
    bone.matrixWorld.decompose(offset, world, speed)
    offset.copy(p).applyQuaternion(world.invert())
    if (this.turn) {
      speed.copy(this.axis).normalize().cross(offset).multiplyScalar(this.turn)
      angle.set(speed.x, speed.z, -speed.y)
    } else if (this.id === 161) {
      angle.set(offset.z * 0.026, -offset.x * 0.021, -offset.x * 0.009)
    } else {
      angle.set(-offset.z * 0.025, 0, offset.x * 0.018)
      offset.set(offset.x * 0.56, offset.y * 0.55, offset.z * 0.86)
      bone.position.addScaledVector(offset.applyQuaternion(this.bind), 0.16)
    }
    rotation.setFromEuler(angle)
    bone.quaternion.multiply(rotation.set(rotation.x, -rotation.z, rotation.y, rotation.w))
  }
}

// The white viewer moves just the lower panel. Integrate it in viewer
// units, then use the per-vertex offsets retargeted to the game bind pose.
class DressPanel {
  private previous = new Vector3()
  private ready = false
  private speed = 0
  private velocity = 0
  private displacement = 0
  private phase = 0
  private base: Float32Array
  private delta: Float32Array
  private attribute: BufferAttribute
  private start: number
  constructor(skin: BufferGeometry, [first, encoded]: [number, string], private units: number) {
    this.attribute = skin.getAttribute('position') as BufferAttribute
    this.attribute.setUsage(DynamicDrawUsage)
    this.delta = new Float32Array(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer)
    this.start = first * 3
    this.base = new Float32Array(this.attribute.array.slice(this.start, this.start + this.delta.length))
    skin.userData.panel = [first, first + this.delta.length / 3]
  }
  advance(root: Bone, dt: number) {
    offset.setFromMatrixPosition(root.matrixWorld).divideScalar(this.units)
    speed.subVectors(offset, this.previous)
    this.previous.copy(offset)
    if (!this.ready || dt > 0.1 || dt <= 0 || speed.lengthSq() > 250 ** 2) {
      this.ready = true
      this.speed = this.velocity = this.displacement = this.phase = 0
    } else {
      const vertical = speed.z / dt
      this.velocity -= 0.1 * (vertical - this.speed)
      this.speed = vertical
      const stride = Math.min(1, Math.hypot(speed.x, speed.y) * this.units / (dt * 90))
      this.phase += dt * (5.25 + 3.45 * stride)
      const h = dt / 12
      for (let i = 0; i < 12; i++) {
        this.velocity += (-120 * this.displacement - 7 * this.velocity +
          stride * 230 * Math.sin(this.phase)) * h
        this.displacement += this.velocity * h
      }
    }
    const sway = MathUtils.clamp(this.displacement, -3, 3)
    const { attribute, start, base, delta } = this
    for (let i = 0; i < delta.length; i++)
      attribute.array[start + i] = base[i] + delta[i] * sway
    attribute.clearUpdateRanges()
    attribute.addUpdateRange(start, delta.length)
    attribute.needsUpdate = true
  }
}

// Each costume owns its simulated joints. Neither the body skeleton used by
// collision nor the rollback state contains these extra skinning matrices.
export class CostumeMotion {
  skeleton: Skeleton
  private springs: Spring[] = []
  private panel?: DressPanel
  readonly scale: number
  constructor(body: Bone[], joints: number[][], skin: BufferGeometry, panel?: [number, string]) {
    this.scale = skin.userData.removeHeadOrnament
      ? (skin.userData.whiteCostume ? whiteOrnamentFreeScale : ornamentFreeScale)
      : panel ? whiteScale : costumeScale
    const units = 0.16 * this.scale
    if (panel) this.panel = new DressPanel(skin, panel, units)
    const bones = body.slice()
    for (const [id, parent, x, y, z, ax, ay, az] of joints) {
      const bone = new Bone(), base = bones[parent]
      bone.name = 'costume-' + id
      base.add(bone)
      bone.position.set(x, y, z).applyMatrix4(base.matrixWorld.clone().invert())
      bone.quaternion.setFromRotationMatrix(base.matrixWorld).invert()
      bone.updateMatrixWorld(true)
      bones.push(bone)
      this.springs.push(new Spring(id, bone, new Vector3(ax, ay, az), units))
    }
    this.skeleton = new Skeleton(bones)
  }
  advance(dt: number) {
    for (const joint of this.springs) joint.restore()
    const bones = this.skeleton.bones
    this.panel?.advance(bones[0], dt)
    // Follow the thigh on the hanging front panel, with a bounded bend.
    const hip = bones[3], knee = bones[4]
    const bind = this.skeleton.boneInverses
    world.setFromRotationMatrix(bind[1]).invert().multiply(bones[1].getWorldQuaternion(rotation).invert())
    offset.setFromMatrixPosition(knee.matrixWorld)
      .sub(speed.setFromMatrixPosition(hip.matrixWorld)).applyQuaternion(world)
    this.springs[0].bone.rotateX(0.85 * MathUtils.clamp(Math.atan2(offset.y, -offset.z), -1.2, 1.2))
    bones[0].updateMatrixWorld(true)
    for (const joint of this.springs) joint.apply(dt)
    bones[0].updateMatrixWorld(true)
  }
}
