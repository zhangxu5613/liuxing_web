import * as T from 'three'
import { data, tex } from './assets'
import { scene } from './terrain'

import { sample } from './effect'

function layer(track, geometry: T.BufferGeometry) {
  const map = tex[track.texture]?.clone() || null
  if (map) map.needsUpdate = true
  const mat = new T.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    // Add light but preserve the alpha of the scene on top of the sky canvas.
    blending: T.CustomBlending,
    blendSrc: T.SrcAlphaFactor,
    blendDst: T.OneFactor,
    blendSrcAlpha: T.ZeroFactor,
    blendDstAlpha: T.OneFactor,
    fog: false,
  })
  // Retain the luminance pattern even for fire-coloured source textures.
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      '#include <map_fragment>\n#ifdef USE_MAP\n diffuseColor.rgb = diffuse * max(max(sampledDiffuseColor.r, sampledDiffuseColor.g), sampledDiffuseColor.b);\n#endif',
    )
  }
  return new T.Mesh(geometry, mat)
}
function cylinder(track, forward = false) {
  const [rt, rb, h] = track.dims
  const g = new T.CylinderGeometry(rt, rb, h, 64, 1, true)
  g.rotateX(Math.PI / 2)
  if (forward) g.translate(0, 0, h / 2)
  return layer(track, g)
}
function ball(track) {
  return layer(track, new T.SphereGeometry(track.dims[0], 36, 24))
}
function animate(m, track, t, intensity = 1) {
  const k = sample(track, t)
  m.visible = !!k
  if (!k) return
  m.position.fromArray(k, 1)
  m.quaternion.fromArray(k, 4).normalize()
  m.scale.fromArray(k, 8)
  // Additive textures use a black background. Keep their luminous edges against a bright arena.
  m.material.color.fromArray(k, 11)
  m.material.opacity = k[14] * intensity
}
const spin = data.moves[293].fx,
  thrust = data.moves[294].fx
export const fireTime = thrust.AttackShock.keys[0][0]
// The original particle textures in the compact pack are transparent placeholders.
// Use a feathered density field for the blue core and the pale billowing edges.
function mistMap() {
  const size = 96,
    rgba = new Uint8Array(size * size * 4)
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = (2 * (i + 0.5)) / size - 1,
        y = (2 * (j + 0.5)) / size - 1
      const u = x + 0.07 * Math.sin(8 * y + 3 * x) + 0.032 * Math.sin(17 * y - 7 * x)
      const v = y + 0.07 * Math.sin(9 * x - 4 * y) + 0.035 * Math.sin(15 * x + 17 * y)
      const edge = 1 - T.MathUtils.smoothstep(Math.hypot(x, y), 0.72, 1)
      const density = Math.exp(-3.6 * (u * u + v * v)) * (0.91 + 0.09 * Math.cos(25 * u + 12 * v))
      rgba.set([255, 255, 255, Math.round(255 * density * edge)], 4 * (j * size + i))
    }
  const map = new T.DataTexture(rgba, size, size)
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = map.needsUpdate = true
  return map
}
class SpearWake extends T.Group {
  map = mistMap()
  // One continuous band of fine blue mist, with denser pockets and a lighter outer wake.
  wisps = Array.from({ length: 108 }, (_, i) => {
    const layer = i % 3,
      n = Math.floor(i / 3),
      phase = 2.4 * n + layer * 1.5
    const sprite = new T.Sprite(
      new T.SpriteMaterial({
        map: this.map,
        color: [0x2070df, 0x084ad4, 0xc0ebff][layer],
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    )
    const offset = layer === 1 && n === 0 ? -17 : n * (8 + 0.16 * n) + Math.sin(phase) * 2
    this.add(sprite)
    return { sprite, layer, phase, offset }
  })
  update(t: number) {
    this.visible = t > fireTime && t < 2.103
    if (!this.visible) return
    const age = t - fireTime
    for (const { sprite, layer, phase, offset } of this.wisps) {
      const life = age - offset / 960
      sprite.visible = life > 0
      if (!sprite.visible) continue
      const smoke = layer === 2
      const fade =
        T.MathUtils.smoothstep(life, 0, 0.16) *
        (1 - T.MathUtils.smoothstep(t, 1.42 + 0.14 * Math.sin(phase), 2.103))
      const size = 1 + 0.15 * Math.sin(phase * 3) + 0.19 * life
      const drift = Math.sin(phase + life * 2)
      sprite.position.set(
        1.7 * Math.cos(phase + life),
        -6 - offset - 5 * life,
        27 + (smoke ? 8 * drift + life * 3 : 1.1 * drift),
      )
      sprite.scale.set((smoke ? 38 : layer ? 14 : 28) * size, (smoke ? 18 : layer ? 12 : 8) * size, 1)
      sprite.material.rotation = 0.13 * drift
      sprite.material.opacity = fade * (smoke ? 0.41 : layer ? 0.98 : 0.39)
    }
  }
}

export class SpearBurst {
  root = new T.Group()
  sphere = ball(spin.AttackBall01)
  skirt = cylinder(spin.Cylinder_10)
  charge = ball(thrust.AttackBall)
  shock = cylinder(thrust.AttackShock, true)
  burst = cylinder(thrust.AttackWave01, true)
  halo = layer(
    thrust.Rectangle_14,
    new T.PlaneGeometry(...thrust.Rectangle_14.dims).rotateX(-Math.PI / 2),
  )
  wake = new SpearWake()
  radius = 0
  beamLength = 0
  beams = [
    [this.shock, thrust.AttackShock],
    [this.burst, thrust.AttackWave01],
  ] as const
  constructor() {
    this.root.name = 'spear-ultimate'
    this.root.add(this.sphere, this.skirt, this.charge, this.shock, this.burst, this.halo, this.wake)
    scene.add(this.root)
  }
  update(id: number, t: number, base: T.Vector3, face: number, pelvis: T.Vector3) {
    this.root.visible = true
    this.root.position.copy(base)
    this.root.rotation.z = Math.PI - face
    const a = id === 293 ? t : -1,
      b = id === 294 ? t : -1
    animate(this.sphere, spin.AttackBall01, a, 0.42)
    animate(this.skirt, spin.Cylinder_10, a, 0.44)
    animate(this.charge, thrust.AttackBall, b, 0.38)
    animate(this.shock, thrust.AttackShock, b, 0.43)
    animate(this.burst, thrust.AttackWave01, b, 0.4)
    animate(this.halo, thrust.Rectangle_14, b, 0.95)
    this.root.updateMatrixWorld(true)
    const center = this.root.worldToLocal(pelvis.clone())
    for (const m of [this.sphere, this.charge])
      if (m.visible) {
        m.position.add(center)
        m.rotation.z += t * 3.8
        if (m.material.map) m.material.map.offset.x = t * 0.55
      }
    if (this.skirt.visible) {
      this.skirt.position.z += 5
      this.skirt.rotation.z -= t * 5
    }
    const source = sample(thrust.Sphere_11, b)
    for (const m of [this.shock, this.burst])
      if (m.visible) {
        m.position.add(new T.Vector3().fromArray(source, 1))
        if (m.material.map) m.material.map.offset.x = t * 1.8
      }
    this.wake.update(b)
    this.radius = this.sphere.visible ? spin.AttackBall01.dims[0] * this.sphere.scale.x : 0
    this.beamLength = 0
    for (const [m, track] of this.beams) {
      if (m.visible && m.material.opacity > 0 && m.scale.x > 0)
        this.beamLength = Math.max(this.beamLength, track.dims[2] * m.scale.z)
    }
  }
  contains(point: T.Vector3, radius: number) {
    const local = this.root.worldToLocal(point.clone())
    if (this.radius > 0)
      return local.distanceToSquared(this.sphere.position) < (this.radius + radius) ** 2
    // At the hand-off the contracting AttackBall can hit before launch.
    if (
      this.charge.visible &&
      this.charge.material.opacity > 0 &&
      local.distanceToSquared(this.charge.position) <
        (thrust.AttackBall.dims[0] * this.charge.scale.x + radius) ** 2
    )
      return true
    if (!this.beamLength) return false
    // Each EF cylinder has its own growing length, taper and decay.
    for (const [m, track] of this.beams) {
      if (!m.visible || m.material.opacity <= 0 || m.scale.x <= 0) continue
      const [tip, base, length] = track.dims
      const along = m.position.y - local.y,
        reach = length * m.scale.z
      const closest = T.MathUtils.clamp(along, 0, reach)
      if (Math.abs(along - closest) > radius) continue
      const width = T.MathUtils.lerp(base, tip, closest / reach) * m.scale.x
      const lateral = Math.hypot(local.x - m.position.x, local.z - m.position.z)
      if (Math.hypot(Math.max(0, lateral - width), along - closest) <= radius) return true
    }
    return false
  }
  dispose() {
    this.root.removeFromParent()
    this.wake.map.dispose()
    this.root.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose()
        o.material.map?.dispose()
      }
      if (o instanceof T.Mesh || o instanceof T.Sprite) o.material.dispose()
    })
  }
}
