import * as T from 'three'
import { data, edition, Rig, tex, V } from './assets'
import type { WeaponSensor } from './contact'
import { sample } from './effect'

const light = {
  transparent: true,
  depthWrite: false,
  fog: false,
  blending: T.CustomBlending,
  blendSrc: T.SrcAlphaFactor,
  blendDst: T.OneFactor,
  blendSrcAlpha: T.ZeroFactor,
  blendDstAlpha: T.OneFactor,
} as const

function geometry({ kind, dims: [a, b, c] }) {
  switch (kind) {
    case 'PLANE':
      return new T.PlaneGeometry(a, b).rotateX(-Math.PI / 2)
    case 'CYLINDER':
      return new T.CylinderGeometry(a, b, c, 32, 1, true).rotateX(Math.PI / 2)
    case 'SPHERE':
      return new T.SphereGeometry(a, 24, 16)
    case 'DONUT':
      return new T.RingGeometry(a, b, 32)
  }
}

// Keep node transforms independent of the renderable scale. A 0-size
// attachment can still parent another light or a damaging shape.
class Layer {
  anchor = new T.Group()
  mesh?: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial> | T.Sprite
  particles: T.Sprite[] = []
  start: T.Object3D
  end?: T.Object3D
  active = false
  scale = new V()
  frames: T.Texture[]
  constructor(public track) {
    const { texture, kind } = track
    const file = data.fx.substitutes[texture] ?? texture
    this.frames = (data.fx.sequences[file] ?? [file]).map((n) => tex[n]).filter(Boolean)
    if (!this.frames.length) return
    const map = this.frames[0]
    if (kind === 'PARTICLE') {
      // The landing dust in the reaction clips is emitted in a single burst.
      const count = track.rate
        ? Math.min(track.count, Math.ceil(track.rate * track.life[1]))
        : track.count
      for (let j = 0; j < count; j++) {
        const sprite = new T.Sprite(new T.SpriteMaterial({ ...light, map }))
        this.particles.push(sprite)
        this.anchor.add(sprite)
      }
    } else if (kind === 'BILLBOARD') {
      this.mesh = new T.Sprite(new T.SpriteMaterial({ ...light, map }))
    } else {
      const g = geometry(track)
      if (g)
        this.mesh = new T.Mesh(g, new T.MeshBasicMaterial({ ...light, map, side: T.DoubleSide }))
    }
    if (this.mesh) this.anchor.add(this.mesh)
  }
  update(t: number) {
    const { keys, dims, kind } = this.track
    const k = sample(this.track, t)
    this.active = !!k
    const v = k ?? (t < keys[0][0] ? keys[0] : keys.at(-1))
    this.anchor.position.fromArray(v, 1)
    this.anchor.quaternion.fromArray(v, 4).normalize()
    this.scale.fromArray(v, 8)
    if (this.mesh) {
      this.mesh.visible = !!k && k[14] > 0
      if (!this.mesh.visible) return
      this.mesh.scale.copy(this.scale)
      if (kind === 'BILLBOARD') this.mesh.scale.multiply(new V(dims[0], dims[1], 1))
      const mat = this.mesh.material
      mat.map = this.frames[Math.floor((t - keys[0][0]) * 30) % this.frames.length]
      mat.color.fromArray(k, 11)
      mat.opacity = k[14] * (kind === 'BILLBOARD' ? 0.57 : 0.72)
    }
  }
  emit(t: number) {
    if (!this.particles.length) return
    const { keys, rate, speed, size, life, texture } = this.track
    const elapsed = t - keys[0][0]
    const count = this.particles.length
    const inv = this.anchor.matrixWorld.clone().invert()
    const from = new V().setFromMatrixPosition(this.start.matrixWorld).applyMatrix4(inv)
    const to = this.end
      ? new V().setFromMatrixPosition(this.end.matrixWorld).applyMatrix4(inv)
      : null
    for (let i = 0; i < count; i++) {
      const sprite = this.particles[i]
      const birth = rate ? (Math.floor((elapsed * rate - i) / count) * count + i) / rate : 0
      const seed = (i * 0.618034) % 1
      const age = elapsed - birth,
        lifeTime = T.MathUtils.lerp(life[0], life[1], seed)
      const k = birth < 0 ? null : sample(this.track, keys[0][0] + birth)
      sprite.visible = !!k && age >= 0 && age < lifeTime
      if (!sprite.visible) continue
      const u = age / lifeTime,
        a = i * 2.4
      const length = T.MathUtils.lerp(speed[0], speed[1], seed) * age
      const dir = to ? to.clone().sub(from) : new V(Math.cos(a), Math.sin(a), 1)
      sprite.position
        .copy(from)
        .addScaledVector(dir.normalize(), to ? Math.min(length, to.distanceTo(from)) : length)
      sprite.position.x += Math.cos(a) * size[0] * u
      sprite.position.y += Math.sin(a) * size[0] * u
      sprite.scale.setScalar(T.MathUtils.lerp(size[0], size[1], seed))
      sprite.material.map = this.frames[Math.floor(age * 30) % this.frames.length]
      sprite.material.color.fromArray(k, 11)
      // ZS4.TGA in the compact pack is a transparent 1×1 image.
      // Tint its neutral replacement to match the P07 hit mist.
      if (texture === 'zs4.tga') sprite.material.color.setRGB(0.8, 0.015, 0.01)
      sprite.material.opacity = k[14] * (1 - u) * (texture === 'zs2.tga' ? 0.12 : 0.65)
    }
  }
  // Use the same sampled EF transform for drawing and collision. Invisible
  // attack boxes have no material. Their lifetime is independent of alpha.
  touches(point: T.Vector3, r: number, groundWave = false) {
    if (!this.active) return false
    const p = point.clone().applyMatrix4(this.anchor.matrixWorld.clone().invert())
    const {
      kind,
      dims: [a, b, c],
    } = this.track
    const x = Math.abs(this.scale.x),
      y = Math.abs(this.scale.y),
      z = Math.abs(this.scale.z)
    if (kind === 'DONUT') {
      // 473 AttackDonut is a blast. P12 shows three contacts 200 ms
      // apart while the target stays inside the expanding visual ring.
      // Keep testing the EF's current height and outer radius each tick.
      const radial = Math.hypot(p.x, p.y)
      return (
        Math.abs(p.z) <= z + r &&
        radial <= Math.max(a, b) * Math.max(x, y) + r &&
        (this.track.name === 'AttackDonut' || radial + r >= Math.min(a, b) * Math.min(x, y))
      )
    }
    if (kind === 'SPHERE')
      return (p.x / (a * x + r)) ** 2 + (p.y / (a * y + r)) ** 2 + (p.z / (a * z + r)) ** 2 <= 1
    if (kind === 'CYLINDER') {
      const half = (c * z) / 2
      if (Math.abs(p.z) > half + r || !half) return false
      const radius = T.MathUtils.lerp(b, a, T.MathUtils.clamp(0.5 + p.z / (2 * half), 0, 1))
      return (p.x / (radius * x + r)) ** 2 + (p.y / (radius * y + r)) ** 2 <= 1
    }
    const dx = Math.max(0, Math.abs(p.x) - (a * x) / 2)
    // The original waves also catch fallen targets below the horizontal
    // sheet. Test the vertical leading edge in the same EF transform.
    // It moves with the wave and never outlives its POS strike interval.
    if (groundWave && kind === 'PLANE') {
      const edge = Math.max(0, Math.abs(p.y) - (b * y) / 2)
      if (dx * dx + edge * edge + p.z * p.z <= r * r) return true
    }
    const dy = Math.max(0, Math.abs(p.y) - (kind === 'BOX' ? (b * y) / 2 : 0))
    const dz = Math.max(0, Math.abs(p.z) - (kind === 'BOX' ? (c * z) / 2 : (b * y) / 2))
    return dx * dx + dy * dy + dz * dz <= r * r
  }
  dispose() {
    this.anchor.removeFromParent()
    this.mesh?.material.dispose()
    if (this.mesh instanceof T.Mesh) this.mesh.geometry.dispose()
    for (const p of this.particles) p.material.dispose()
  }
}
export class PoseFx {
  layers: Layer[]
  volumes: Layer[]
  constructor(
    public rig: Rig,
    readonly clip,
  ) {
    const sockets = new Map<string, T.Object3D>(rig.bones.map((b) => [b.name.toLowerCase(), b]))
    sockets.set('d_wpnrs', rig.blade)
    sockets.set('d_wpnre', rig.tip)
    sockets.set('d_wpnl', rig.leftBlade)
    sockets.set('d_wpnr', rig.blade)
    sockets.set('d_wpnlp', rig.leftSocket)
    sockets.set('d_wpnrp', rig.socket)
    sockets.set('d_wpnls', rig.leftBlade)
    sockets.set('d_wpnle', rig.leftTip)
    for (const b of rig.bones) sockets.set(b.name.toLowerCase().replaceAll(' ', '_'), b)
    sockets.set('d_base', rig.group)
    sockets.set('character', rig.group)
    sockets.set('d_top', rig.bones[13])
    this.layers = clip.layers.map((track) => new Layer(track))
    for (const layer of this.layers) sockets.set(layer.track.name.toLowerCase(), layer.anchor)
    // Names aren't unique for all visual layers. Keep every instance, and
    // resolve references only after collecting all parents (including forward refs).
    for (const layer of this.layers) {
      const { parent, source, target } = layer.track
      const node = (s: string) => sockets.get(s?.toLowerCase())
      ;(node(parent) ?? rig.group).add(layer.anchor)
      layer.start = node(source) ?? rig.group
      layer.end = node(target)
    }
    this.volumes = this.layers.filter((l) => /^attack/i.test(l.track.name))
  }
  update(t: number, visuals = true, lift = 0) {
    for (const layer of this.layers) {
      layer.update(t)
      // The 244 sphere stays over the takeoff point as its owner rises.
      if (lift && layer.track.name === 'AttackBall') layer.anchor.position.z -= lift
    }
    for (const layer of this.layers)
      if (
        layer.anchor.parent === this.rig.group ||
        !(layer.anchor.parent instanceof T.Group) ||
        [this.rig.blade, this.rig.tip, this.rig.leftBlade, this.rig.leftTip].includes(
          layer.anchor.parent as T.Group,
        )
      )
        layer.anchor.updateMatrixWorld(true)
    if (visuals) for (const layer of this.layers) layer.emit(t)
  }
  boxContact(sensor: WeaponSensor, victim: Rig) {
    for (const layer of this.volumes) {
      if (!layer.active || layer.track.kind !== 'BOX') continue
      const extent = new V().fromArray(layer.track.dims).multiply(layer.scale).multiplyScalar(0.5)
      extent.set(Math.abs(extent.x), Math.abs(extent.y), Math.abs(extent.z))
      // The sword's horizontal shockwave catches downed targets in
      // the 9.07 trials. Extend only its lower face to the arena floor.
      let matrix = layer.anchor.matrixWorld
      if (layer.track.name === 'AttackWaveBox') {
        const depth = Math.max(0, matrix.elements[14] - extent.z - this.rig.group.position.z)
        matrix = matrix.clone()
        matrix.elements[14] -= depth / 2
        extent.z += depth / 2
      }
      const point = sensor.effectBox(victim, matrix, extent)
      if (point) return point
    }
    return null
  }
  contact(p: T.Vector3, r: number, skipBoxes = false) {
    const groundWave = skipBoxes && edition === '9.07' && this.clip.start === data.moves[560]?.start
    return this.volumes.some(
      (layer) => (!skipBoxes || layer.track.kind !== 'BOX') && layer.touches(p, r, groundWave),
    )
  }
  dispose() {
    for (const layer of this.layers) layer.dispose()
  }
}
