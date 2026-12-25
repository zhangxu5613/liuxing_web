import * as T from 'three'
import { data, tex, Rig, V } from './assets'
import { sample } from './effect'

const charge = data.moves[310].fx
const rise = data.moves[314].fx
const slam = data.moves[331].fx

// The compact pack has an empty LIGHTD00 and a visible LIGHTD01.
// The two lightning sets each contain four texture frames.
function component(track, parent: T.Object3D, intensity: number) {
  const plane = track.dims.length === 2
  const cylinder = track === charge.AttackWave01
  const geometry = cylinder
    ? new T.CylinderGeometry(track.dims[0], track.dims[1], track.dims[2], 48, 16, true).rotateX(
        Math.PI / 2,
      )
    : plane
      ? new T.PlaneGeometry(...track.dims).rotateX(-Math.PI / 2)
      : new T.SphereGeometry(track.dims[0], 32, 20)
  if (cylinder) {
    // Feather the replacement texture so the cylinder rim cannot obscure
    // the blade or the opponent at the peak of the flash.
    const uv = geometry.getAttribute('uv')
    const rgba = []
    for (let i = 0; i < uv.count; i++) {
      const y = uv.getY(i)
      rgba.push(1, 1, 1, Math.sin(Math.PI * y) ** 2)
    }
    geometry.setAttribute('color', new T.Float32BufferAttribute(rgba, 4))
  }
  // FF80600 is a black placeholder in the compact archive.
  const textures = cylinder
    ? [tex['ff80101.bmp']]
    : plane
      ? [tex[track === slam.Rectangle_7 ? 'lightd01.bmp' : track.texture]]
      : [0, 1, 2, 3].map((i) => tex[track.texture.replace('00.bmp', '0' + i + '.bmp')])
  const material = new T.MeshBasicMaterial({
    map: textures[0] ?? null,
    vertexColors: cylinder,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    fog: false,
    blending: T.CustomBlending,
    blendSrc: T.SrcAlphaFactor,
    blendDst: T.OneFactor,
    blendSrcAlpha: T.ZeroFactor,
    blendDstAlpha: T.OneFactor,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.visible = false
  parent.add(mesh)
  return {
    mesh,
    update(t: number) {
      const k = sample(track, t)
      mesh.visible = !!k && k[14] > 0
      if (!mesh.visible) return
      mesh.position.fromArray(k, 1)
      mesh.quaternion.fromArray(k, 4).normalize()
      mesh.scale.fromArray(k, 8)
      material.map = textures[Math.floor((t - track.keys[0][0]) * 30) % textures.length] ?? null
      material.color.setRGB(k[11], k[12], k[13])
      material.opacity = (k[14] * intensity) / (track === charge.AttackBall ? Math.max(1, k[8]) : 1)
    },
    dispose() {
      mesh.removeFromParent()
      geometry.dispose()
      material.dispose()
    },
  }
}

// pos310 Particle_8 emits from Sphere_7 towards the animated right-hand
// weapon. Keep the particle path local to the fighter even while turning.
function gatheringLight(rig: Rig) {
  const particles = charge.Particle_8
  const source = charge[particles.source]
  const target = charge[particles.target]
  const makeMaterial = (map: T.Texture) =>
    new T.SpriteMaterial({
      map: map ?? null,
      depthWrite: false,
      fog: false,
      transparent: true,
      blending: T.CustomBlending,
      blendSrc: T.SrcAlphaFactor,
      blendDst: T.OneFactor,
      blendSrcAlpha: T.ZeroFactor,
      blendDstAlpha: T.OneFactor,
    })
  const material = makeMaterial(tex[particles.texture])
  const cloud = new T.Group()
  rig.group.add(cloud)
  // Same-name TGA contains the flare; the BMP in this pack is blank.
  const glint = new T.Sprite(makeMaterial(tex['zs07.tga']))
  const core = new T.Sprite(makeMaterial(tex[particles.texture]))
  rig.blade.add(glint, core)
  const spread = (range: number[], u: number) => T.MathUtils.lerp(range[0], range[1], u)
  const points = Array.from({ length: particles.count }, (_, i) => {
    const sprite = new T.Sprite(material)
    const h = ((i + 0.5) * 2) / particles.count - 1
    const theta = i * Math.PI * (3 - Math.sqrt(5))
    const r = Math.sqrt(1 - h * h)
    const axis = new V(Math.cos(theta) * r, Math.sin(theta) * r, h)
    cloud.add(sprite)
    return {
      sprite,
      axis,
      offset: i / particles.rate,
      size: spread(particles.size, (i * 0.73) % 1),
      speed: spread(particles.speed, (i * 0.37) % 1),
    }
  })
  const center = new V(),
    dest = new V(),
    origin = new V()
  return {
    update(t: number) {
      const k = sample(particles, t),
        ball = sample(target, t),
        shell = sample(source, t),
        flash = sample(charge.Board_6, t)
      glint.visible = !!flash && flash[14] > 0
      if (glint.visible) {
        glint.position.fromArray(flash, 1)
        glint.scale.set(charge.Board_6.dims[0] * flash[8], charge.Board_6.dims[1] * flash[10], 1)
        glint.material.color.setRGB(flash[11], flash[12], flash[13])
        glint.material.opacity = flash[14]
      }
      core.visible = !!ball && ball[14] > 0
      if (core.visible) {
        core.position.fromArray(ball, 1)
        core.scale.setScalar(target.dims[0] * 2 * (1 + ball[14]))
        core.material.color.setRGB(ball[11], ball[12], ball[13])
        core.material.opacity = ball[14] * 0.61
      }
      cloud.visible = !!(k && ball && shell)
      if (!cloud.visible) return
      center.fromArray(shell, 1)
      dest.fromArray(ball, 1).applyMatrix4(rig.blade.matrixWorld)
      rig.group.worldToLocal(dest)
      material.color.setRGB(k[11], k[12], k[13])
      material.opacity = k[14]
      for (const { sprite, axis, offset, size, speed } of points) {
        const elapsed = t - particles.keys[0][0] - offset
        sprite.visible = elapsed >= 0
        if (!sprite.visible) continue
        origin.copy(center).addScaledVector(axis, source.dims[0] * shell[8])
        const travel = T.MathUtils.clamp(
          origin.distanceTo(dest) / speed,
          ...(particles.life as [number, number]),
        )
        const u = (elapsed / travel) % 1
        sprite.position.lerpVectors(origin, dest, u)
        sprite.scale.setScalar(size * Math.min(1, u * 6, (1 - u) * 12))
      }
    },
    dispose() {
      cloud.removeFromParent()
      material.dispose()
      for (const m of [glint, core]) {
        m.removeFromParent()
        m.material.dispose()
      }
    },
  }
}

// The wave plane inherits the invisible Board_6 pivot, not the weapon.
// The last charge in 313 is parented directly to bone b.
export class BladeFinisher {
  private parts: { id: number; effect: ReturnType<typeof component> }[] = []
  private pivot = new T.Group()
  private gathering?: ReturnType<typeof gatheringLight>
  constructor(rig: Rig) {
    rig.group.add(this.pivot)
    const add = (id: number, track, parent: T.Object3D, intensity: number) => {
      this.parts.push({ id, effect: component(track, parent, intensity) })
    }
    this.gathering = gatheringLight(rig)
    add(310, charge.AttackBall, rig.blade, 0.95)
    add(310, charge.AttackWave01, rig.group, 0.15)
    add(310, charge.Rectangle_15, rig.group, 0.47)
    add(312, data.moves[312].fx.AttackWave, this.pivot, 0.48)
    add(313, data.moves[313].fx.AttackWave, this.pivot, 0.48)
    add(313, data.moves[313].fx.Sphere_7, rig.bones[0], 0.55)
    add(314, rise.Sphere_7, rig.group, 0.55)
    add(314, rise.Sphere_8, rig.blade, 0.95)
    add(331, slam.AttackThunder, rig.blade, 0.24)
    add(331, slam.Rectangle_7, rig.group, 0.78)
  }
  update(id: number, time: number, visuals = true) {
    if (id === 310) {
      if (visuals) this.gathering?.update(time)
    }
    else if (this.gathering) {
      this.gathering.dispose()
      this.gathering = undefined
    }
    if (id === 312 || id === 313) {
      const k = sample(data.moves[id].fx.Board_6, time)
      if (k) this.pivot.position.fromArray(k, 1)
    }
    for (const part of this.parts) part.effect.update(id === part.id ? time : -1)
  }
  // The two attack components in pos310 expand independently. The
  // invisible particle emitter and the floor flash never apply damage.
  chargeContact(point: T.Vector3, radius: number) {
    for (const {
      id,
      effect: { mesh },
    } of this.parts) {
      if (id !== 310 || !mesh.visible) continue
      const p = mesh.worldToLocal(point.clone())
      if (mesh.geometry.type === 'SphereGeometry') {
        const r = charge.AttackBall.dims[0]
        if (
          Math.hypot(
            (p.x * mesh.scale.x) / (r * mesh.scale.x + radius),
            (p.y * mesh.scale.y) / (r * mesh.scale.y + radius),
            (p.z * mesh.scale.z) / (r * mesh.scale.z + radius),
          ) <= 1
        )
          return true
      } else if (mesh.geometry.type === 'CylinderGeometry') {
        const [top, bottom, height] = charge.AttackWave01.dims
        const z = T.MathUtils.clamp(p.z, -height / 2, height / 2)
        const r = T.MathUtils.lerp(bottom, top, z / height + 0.5)
        if (
          Math.hypot(Math.max(0, Math.hypot(p.x, p.y) - r) * mesh.scale.x, (p.z - z) * mesh.scale.z) <=
          radius
        )
          return true
      }
    }
    return false
  }
  // AttackWave is drawn on a rotating card. Test the swept volume of the
  // wave, not its paper-thin render plane. A prone victim is still eligible
  // only while their bones overlap the active wave in three dimensions.
  waveContact(point: T.Vector3, radius: number) {
    for (const {
      id,
      effect: { mesh },
    } of this.parts) {
      if (!mesh.visible || mesh.parent !== this.pivot) continue
      const center = mesh.getWorldPosition(new V())
      const reach = (data.moves[id].fx.AttackWave.dims[0] * mesh.scale.x) / 2
      if (point.distanceToSquared(center) <= (reach + radius) ** 2) return true
    }
    return false
  }
  dispose() {
    for (const { effect } of this.parts) effect.dispose()
    this.gathering?.dispose()
    this.pivot.removeFromParent()
  }
}

// AttackBoxWave has a separate collision track from the visible lightning.
// Its signed scales mirror geometry. Distances use the absolute half extents.
export function landingWave(time: number, root: T.Object3D) {
  const track = slam.AttackBoxWave
  const k = sample(track, time)
  if (!k) return null
  const center = new V().fromArray(k, 1)
  const half = new V().fromArray(track.dims).multiply(new V().fromArray(k, 8)).multiplyScalar(0.5)
  const rotation = new T.Quaternion().fromArray(k, 4).normalize().invert()
  return (point: T.Vector3, radius: number) => {
    const local = root.worldToLocal(point.clone()).sub(center).applyQuaternion(rotation)
    const dx = Math.max(0, Math.abs(local.x) - Math.abs(half.x))
    const dy = Math.max(0, Math.abs(local.y) - Math.abs(half.y))
    const dz = Math.max(0, Math.abs(local.z) - Math.abs(half.z))
    return dx * dx + dy * dy + dz * dz <= radius * radius
  }
}
