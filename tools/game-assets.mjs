import { readFileSync, existsSync } from 'node:fs'

// Use the same locally converted resources in both builds and the test clients.
export function gameAssets() {
  const read = name => JSON.parse(readFileSync('assets/' + name + '.json'))
  const data = read('data')
  // Story missions and the enhanced edition lighting profiles stay as small
  // metadata files in the initial page. Their binary scene resources are
  // fetched only after a player selects a mission from the single-player menu.
  if (existsSync('assets/tasks.json')) data.tasks = read('tasks')
  if (existsSync('assets/lighting.json')) data.lighting = read('lighting')
  const burst = read('burst')
  data.moves[367] = burst.clip
  Object.assign(data.textures, burst.textures)
  Object.assign(data.sounds, burst.sounds)
  read('rest').forEach((clip, i) => { data.people[i].rest = clip })
  if (existsSync('assets/nezha.json')) {
    const { mesh, texture } = read('nezha')
    // Reuse gameplay proportions and collision, never weaponize costume volume.
    const base = structuredClone(data.people[0])
    data.people.push({ ...base, costume: mesh })
    data.names.push('哪吒')
    data.textures['nezha.webp'] = texture
    if (existsSync('assets/nezha-white.json')) {
      const white = read('nezha-white')
      data.people.push({ ...structuredClone(data.people[0]), costume: white.mesh })
      data.names.push('哪吒.白')
      Object.assign(data.textures, white.textures)
    }
  }
  return data
}
