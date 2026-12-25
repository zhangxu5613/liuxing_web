import * as T from 'three'

// Insert curved edge midpoints in bind space. Original vertex numbers stay
// stable for foot heights and contact queries. Materials keep separate UVs.
export function refineSkin(g: T.BufferGeometry) {
  const attr = g.attributes,
    vertex = attr.position,
    normal = attr.normal
  const pos: T.Vector3[] = [],
    normals: T.Vector3[] = []
  const weld = new Map<string, number[]>()
  const indices = Array.from(g.index!.array)
  for (let i = 0; i < vertex.count; i++) {
    const p = new T.Vector3().fromBufferAttribute(vertex, i)
    const key = p
      .toArray()
      .map((v) => Math.round(v * 10000))
      .join('/')
    if (!weld.has(key)) weld.set(key, [])
    weld.get(key)!.push(i)
    pos.push(p)
    normals.push(new T.Vector3().fromBufferAttribute(normal, i))
  }
  const smooth = normals.map((n) => n.clone())
  const boundary = new Set<number>()
  for (const ids of weld.values()) {
    for (const i of ids) {
      for (const j of ids)
        if (i !== j) {
          if (normals[i].dot(normals[j]) > 0.5) smooth[i].add(normals[j])
          else boundary.add(i)
        }
      smooth[i].normalize()
    }
  }
  const uv = Array.from(attr.uv.array),
    bones = Array.from(attr.skinIndex.array),
    weights = Array.from(attr.skinWeight.array)
  // Build a one-ring on welded positions, keeping UV splits out of the
  // topology. Open boundaries and folded edges keep their authored shape.
  const root = new Int32Array(vertex.count)
  for (const ids of weld.values()) for (const i of ids) root[i] = ids[0]
  const ring = Array.from({ length: vertex.count }, () => new Map<number, number>())
  for (let i = 0; i < indices.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = root[indices[i + k]],
        b = root[indices[i + ((k + 1) % 3)]]
      if (a === b) continue
      ring[a].set(b, (ring[a].get(b) ?? 0) + 1)
      ring[b].set(a, (ring[b].get(a) ?? 0) + 1)
    }
  }
  // Area-weighted normals from long thin faces can make a cheek or a
  // shoulder look faceted. Diffuse within the welded one-ring, respecting
  // folds and the rim of a sleeve. Use the same normal at matching UVs.
  const original = smooth.map(n => n.clone())
  for (const ids of weld.values()) {
    const i = ids[0]
    if (ids.some(k => boundary.has(k))) continue
    const center = original[i]
    const sum = center.clone().multiplyScalar(2)
    for (const j of ring[i].keys()) {
      const w = T.MathUtils.smoothstep(center.dot(original[j]), 0.28, 0.94)
      if (w > 0) sum.addScaledVector(original[j], w)
    }
    for (const k of ids) smooth[k].copy(sum).normalize()
  }
  const display: number[] = []
  for (let i = 0; i < vertex.count; i++) {
    display.push(i)
    const around = ring[root[i]]
    if (around.size < 3 || boundary.has(i) || [...around.values()].some((n) => n !== 2)) continue
    const mean = new T.Vector3()
    for (const neighbor of around.keys()) mean.add(pos[neighbor])
    mean.multiplyScalar(1 / around.size).sub(pos[i])
    const shift = mean.dot(smooth[i])
    // Pin mixed-weight joints and hands to avoid opening a cuff or
    // moving fingers off their weapon. The new edges still interpolate.
    const bone = bones[i * 4]
    if (weights[i * 4] < 0.999 || (bone >= 17 && bone <= 21) || bone >= 25) continue
    const limit = Math.min(0.40, ...[...around.keys()].map((n) => pos[n].distanceTo(pos[i]) * 0.145))
    if (Math.abs(shift) < 1e-5) continue
    // Round the corner along its normal only. Keep the original vertex
    // for body contact, foot measurements and the unmodified model view.
    display[i] = pos.length
    pos.push(pos[i].clone().addScaledVector(smooth[i], T.MathUtils.clamp(0.45 * shift, -limit, limit)))
    smooth.push(smooth[i].clone())
    uv.push(uv[2 * i], uv[2 * i + 1])
    for (let j = 0; j < 4; j++) {
      bones.push(bones[i * 4 + j])
      weights.push(weights[i * 4 + j])
    }
  }
  const edgeVector: number[] = new Array(3 * pos.length).fill(0)
  const weightDelta: number[] = new Array(4 * pos.length).fill(0)
  const midpoints = new Map<number, number>()
  function edge(a: number, b: number) {
    const key = Math.min(a, b) * vertex.count + Math.max(a, b)
    const cached = midpoints.get(key)
    if (cached !== undefined) return cached
    const n = smooth[a],
      m = smooth[b],
      tangent = pos[b].clone().sub(pos[a])
    const point = pos[display[a]].clone().lerp(pos[display[b]], 0.5)
    if (!boundary.has(a) && !boundary.has(b) && n.dot(m) > 0.35) {
      // Cubic Hermite interpolation, with the end tangents projected
      // onto their tangent planes. Limit deviation on large fabric faces.
      const offset = m
        .clone()
        .multiplyScalar(tangent.dot(m))
        .addScaledVector(n, -tangent.dot(n))
        .multiplyScalar(0.125)
      point.add(offset.clampLength(0, Math.min(0.32, tangent.length() * 0.12)))
    }
    const i = pos.length
    midpoints.set(key, i)
    pos.push(point)
    smooth.push(n.clone().add(m).normalize())
    for (let j = 0; j < 2; j++) uv.push((uv[2 * a + j] + uv[2 * b + j]) / 2)
    const mix = new Map<number, number>()
    const difference = new Map<number, number>()
    for (const v of [a, b])
      for (let j = 0; j < 4; j++) {
        const k = 4 * v + j
        if (weights[k]) {
          mix.set(bones[k], (mix.get(bones[k]) || 0) + weights[k])
          difference.set(bones[k], (difference.get(bones[k]) ?? 0) + (v === a ? -1 : 1) * weights[k])
        }
      }
    const sorted = [...mix].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4)
    // For two differently weighted ends, transforming the midpoint with
    // average weights can fold a bent elbow. Add the missing cross term
    // (wb - wa)(b - a)/4, in the same bone order as the skin attributes.
    edgeVector.push(...pos[display[b]].clone().sub(pos[display[a]]).toArray())
    const sum = sorted.reduce((s, p) => s + p[1], 0)
    for (let j = 0; j < 4; j++) {
      weightDelta.push(sorted[j] && mix.size <= 4 ? difference.get(sorted[j][0])! * 0.25 : 0)
      bones.push(sorted[j]?.[0] ?? 0)
      weights.push((sorted[j]?.[1] ?? 0) / sum)
    }
    return i
  }
  const refined: number[] = []
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2],
      ab = edge(a, b),
      bc = edge(b, c),
      ca = edge(c, a)
    refined.push(display[a], ab, ca, ab, display[b], bc, ca, bc, display[c], ab, bc, ca)
  }
  g.userData.contact = { count: vertex.count, indices }
  for (const group of g.groups) {
    group.start *= 4
    group.count *= 4
  }
  // Split curved edges again on rigid areas. A shared edge is always
  // split by both neighbouring triangles, even across a material border.
  // Leave mixed-weight edges on the compensated skinning pass above.
  const fine: number[] = []
  const detail = new Map<number, number>()
  const count = pos.length
  const split = (a: number, b: number) => {
    if (weights[4*a] !== 1 || weights[4*b] !== 1 || bones[4*a] !== bones[4*b]) return -1
    const key = Math.min(a,b)*count + Math.max(a,b)
    if (detail.has(key)) return detail.get(key)!
    const n = smooth[a], m = smooth[b]
    if (n.dot(m) > 0.998 || n.dot(m) < 0.45 || pos[a].distanceToSquared(pos[b]) < 0.16) return -1
    const d = pos[b].clone().sub(pos[a])
    const offset = m.clone().multiplyScalar(d.dot(m)).addScaledVector(n, -d.dot(n))
      .multiplyScalar(0.125).clampLength(0, Math.min(0.09, d.length() * 0.07))
    const v = pos.length
    detail.set(key, v)
    pos.push(pos[a].clone().lerp(pos[b], 0.5).add(offset))
    smooth.push(n.clone().add(m).normalize())
    for (let j = 0; j < 2; j++) uv.push((uv[2*a+j]+uv[2*b+j])/2)
    bones.push(bones[4*a],0,0,0)
    weights.push(1,0,0,0)
    edgeVector.push(0,0,0)
    weightDelta.push(0,0,0,0)
    return v
  }
  for (const group of g.groups) {
    const begin = group.start, end = begin + group.count
    group.start = fine.length
    for (let i = begin; i < end; i += 3) {
      const t = refined.slice(i,i+3)
      const mid = t.map((v,j) => split(v,t[(j+1)%3]))
      const splits = mid.filter(v => v >= 0).length
      if (!splits) fine.push(...t)
      else if (splits === 3) {
        const [a,b,c] = t, [x,y,z] = mid
        fine.push(a,x,z, x,b,y, z,y,c, x,y,z)
      } else {
        const j = splits === 1 ? mid.findIndex(v => v >= 0) : (mid.indexOf(-1) + 1) % 3
        const a = t[j], b = t[(j+1)%3], c = t[(j+2)%3], x = mid[j], y = mid[(j+1)%3]
        fine.push(a,x,c)
        if (splits === 1) fine.push(x,b,c)
        else fine.push(x,b,y, x,y,c)
      }
    }
    group.count = fine.length - group.start
  }
  g.setIndex(fine)
  g.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      pos.flatMap((p) => p.toArray()),
      3,
    ),
  )
  g.setAttribute(
    'normal',
    new T.Float32BufferAttribute(
      smooth.flatMap((n) => n.toArray()),
      3,
    ),
  )
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('edgeVector', new T.Float32BufferAttribute(edgeVector, 3))
  g.setAttribute('weightDelta', new T.Float32BufferAttribute(weightDelta, 4))
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(bones, 4))
  g.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4))
}

// The correction is a direction, so bone translations must not affect it.
// Reuse Three.js's four matrices without adding any per-frame CPU work.
export function curvedSkin(shader: { vertexShader: string }) {
  shader.vertexShader =
    'attribute vec3 edgeVector;\nattribute vec4 weightDelta;\n' +
    shader.vertexShader.replace(
      '#include <skinning_vertex>',
      `
      #include <skinning_vertex>
      #ifdef USE_SKINNING
        vec4 dEdge = bindMatrix * vec4(edgeVector,0.0);
        vec4 bend = (boneMatX * dEdge) * weightDelta.x
                  + (boneMatY * dEdge) * weightDelta.y
                  + (boneMatZ * dEdge) * weightDelta.z
                  + (boneMatW * dEdge) * weightDelta.w;
        transformed += (bindMatrixInverse * bend).xyz;
      #endif
    `,
    )
}
