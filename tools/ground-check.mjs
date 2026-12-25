// Also runs in a browser worker with the same local assets and rig code.
export function checkGround(
  { data, Rig, floor, surfaceHeight, clipFor, drawGrounded },
  report,
  quick = false,
) {
  const verify = (ok, where) => {
    if (!ok) throw Error(where)
  }
  // Compare the spatial index to the gameplay query on edges AND interiors.
  for (const [x, y] of data.stage.v)
    verify(floor(x, y) === surfaceHeight(x, y), 'floor vertex ' + [x, y])
  for (let x = -500; x <= 500; x += 7.7)
    for (let y = -500; y <= 500; y += 6.3)
      verify(floor(x, y) === surfaceHeight(x, y), 'floor grid ' + [x, y])
  const ceiling =
    Math.max(...data.stage.groups['sn06mian5.jpg'].map((j) => data.stage.v[j][2])) + 0.1
  const poses = Object.keys(data.moves).map(Number)
  const results = []
  for (let actor = 0; actor < data.people.length; actor++) {
    const rig = new Rig(actor)
    const { group } = rig
    const mesh = rig.costume || rig.mesh
    const g = mesh.geometry
    const vertices = Uint32Array.from(new Set(g.index.array))
    const {
      position: { array: p },
      skinWeight: { array: weights },
      skinIndex: { array: bones },
    } = g.attributes
    const e = g.attributes.edgeVector?.array
    const delta = g.attributes.weightDelta?.array
    // Independent shader reference. Transform the point and edge direction
    // separately, without the packed coefficients used by groundLift().
    function clearance(rendered = false) {
      mesh.skeleton.update()
      const m = mesh.skeleton.boneMatrices
      let min = Infinity
      for (let i = 0; i < vertices.length; i++) {
        const v = vertices[i],
          a = v * 3,
          b = v * 4
        let x = 0,
          y = 0,
          z = 0
        for (let k = b; k < b + 4; k++) {
          const w = weights[k] / (g.attributes.skinWeight.normalized ? 255 : 1),
            d = delta?.[k] ?? 0
          if (!w && !d) continue
          const j = 16 * bones[k]
          x += w * (m[j] * p[a] + m[j + 4] * p[a + 1] + m[j + 8] * p[a + 2] + m[j + 12])
          y += w * (m[j + 1] * p[a] + m[j + 5] * p[a + 1] + m[j + 9] * p[a + 2] + m[j + 13])
          z += w * (m[j + 2] * p[a] + m[j + 6] * p[a + 1] + m[j + 10] * p[a + 2] + m[j + 14])
          if (d) {
            x += d * (m[j] * e[a] + m[j + 4] * e[a + 1] + m[j + 8] * e[a + 2])
            y += d * (m[j + 1] * e[a] + m[j + 5] * e[a + 1] + m[j + 9] * e[a + 2])
            z += d * (m[j + 2] * e[a] + m[j + 6] * e[a + 1] + m[j + 10] * e[a + 2])
          }
        }
        if (rendered && rig.costume) z += g.attributes.hemLift.array[v]
        if (!(z > ceiling + min)) min = Math.min(min, z - surfaceHeight(x, y))
      }
      return min
    }
    const row = {
      actor,
      name: data.names[actor],
      poses: poses.length,
      frames: 0,
      ramps: 0,
      min: Infinity,
      prone: [],
    }
    function place(x, y, yaw, lift = 0) {
      group.position.set(x, y, floor(x, y) + 0.35 + lift)
      group.rotation.set(0, 0, yaw)
    }
    function sample(id, frame, blend = false) {
      rig.pose(id, frame, 1 / 60, !blend)
      const z = group.position.z,
        yaw = group.rotation.z
      const prone = (id === 112 || id === 113) && !blend
      if (prone) row.prone.push(clearance())
      drawGrounded([rig], () => {
        const margin = clearance(true)
        if (prone && rig.costume) verify(group.position.z - z < 6, 'ornament lifted the body')
        if (!(margin >= 0) || (prone && !(margin < 0.1)))
          throw Error('ground contact ' + [actor, id, frame, margin])
        row.min = Math.min(row.min, margin)
      })
      verify(
        group.position.z === z &&
          group.rotation.z === yaw &&
          !group.rotation.x &&
          !group.rotation.y,
        'transform drift',
      )
    }
    place(0, 0, 0)
    for (const id of poses) {
      const clip = clipFor(actor, id)
      const end = clip.end - clip.start
      for (let f = 0; f <= end; f += quick ? Math.max(0.5, end / 2) : 0.5) {
        sample(id, f)
        row.frames++
      }
    }
    // Check the entire personal pose 0 now displayed during 401. The
    // shared data.moves[401] above has only 44 intervals and no sheath.
    const rest = data.people[actor].rest
    if (rest) {
      rig.equip(6, 0)
      for (let f = 0; f <= rest.end - rest.start; f += quick ? 8 : 0.5) {
        sample(401, f)
        verify(rig.leftBlade.children[0].visible, 'missing left scabbard')
        row.frames++
      }
      rig.equip(0)
    }
    // Knockback, both prone tracks, grounded hits, recovery, fatal fall.
    // Keep per-frame blends active and include uphill, sideways and downhill.
    for (const [x, y, yaw] of [
      [0, 390, 0],
      [405, 0, 0],
      [0, 390, Math.PI],
      [0, -371, 1.1],
      [-412, 0, -1.2],
    ]) {
      place(x, y, yaw)
      for (const id of [
        6, 95, 113, 115, 120, 6, 96, 112, 114, 119, 97, 99, 103, 104, 105, 106, 113, 176, 112, 177,
        113, 178, 112, 179, 98,
      ]) {
        const clip = clipFor(actor, id)
        for (let f = 0; f <= Math.max(2, clip.end - clip.start); f += quick ? 2 : 0.5) {
          sample(id, f, true)
          row.ramps++
        }
      }
    }
    place(0, 390, 1.1, 90)
    for (const id of [103, 112, 226, 298, 338]) {
      rig.pose(id, 0, 0, true)
      const before = group.matrixWorld.clone()
      drawGrounded([rig], () => verify(group.matrixWorld.equals(before), 'airborne adjustment'))
    }
    rig.dispose()
    results.push(row)
    report(row)
  }
  return results
}
