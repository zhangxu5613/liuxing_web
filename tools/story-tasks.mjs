import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'

const root = path.resolve(new URL('..', import.meta.url).pathname)
const resourceCandidates = [
  process.env.METEOR_TASK_ROOT,
  path.resolve(root, 'work', 'task-publish'),
  '/srv/liuxing/tasks',
].filter(Boolean)
const sourceRoot = resourceCandidates.find((candidate) => fs.existsSync(candidate))
assert.ok(sourceRoot, '9.07 task resource root missing')
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'assets/tasks.json'), 'utf8'))
assert.equal(catalog.edition, '9.07')
assert.equal(catalog.tasks.length, 9)

function firstGmb(file) {
  const b = fs.readFileSync(file)
  let at = 0
  const i32 = () => { const v = b.readInt32LE(at); at += 4; return v }
  const skipString = () => { const n = i32(); at += n }
  assert.equal(b.subarray(0, 10).toString('latin1'), 'GMDL V1.00')
  at = 10
  const textureCount = i32()
  for (let n = 0; n < textureCount; n++) skipString()
  const materialCount = i32()
  for (let n = 0; n < materialCount; n++) { i32(); skipString(); at++; skipString(); at += 4 }
  const objects = i32(); i32(); i32(); i32()
  assert.ok(objects > 0)
  skipString()
  const vertices = i32(), faces = i32()
  at += vertices * 36 + faces * 28
  return { vertices, faces }
}

for (const task of catalog.tasks) {
  const story = task.story
  assert.equal(task.status, 'converted', task.id)
  assert.ok(story, task.id + ' missing story runtime')
  assert.ok(story.map && story.level.waypoints.length > 0, task.id + ' missing level data')
  assert.equal(story.objective.target, story.onStart.length, task.id + ' objective count')
  assert.ok(story.script.triggers >= 0 && story.script.say >= 0, task.id + ' script metrics')
  assert.equal(new Set(story.onStart).size, story.onStart.length, task.id + ' duplicate start NPC')
  for (const id of story.onStart) {
    const npc = story.npcs.find((entry) => entry.id === id)
    assert.ok(npc, task.id + ' missing NPC ' + id)
    assert.ok(npc.hp > 0 && npc.model >= 0 && npc.weapon >= 0 && npc.weapon < 9, id)
  }
  const local = path.join(sourceRoot, task.id)
  assert.ok(fs.existsSync(local), task.id + ' local resource package missing')
  const mesh = firstGmb(path.join(local, task.id, task.id + '.gmb'))
  assert.ok(mesh.vertices > 0 && mesh.faces > 0, task.id + ' scene geometry')
  for (const file of task.files) {
    const target = path.join(local, file.path)
    if (!fs.existsSync(target)) continue
    const bytes = fs.readFileSync(target)
    assert.equal(bytes.length, file.size, task.id + '/' + file.path + ' size')
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), file.sha256, task.id + '/' + file.path + ' sha256')
  }
  console.log(
    task.id,
    story.map,
    'NPC流程', story.onStart.length,
    '触发器', story.script.triggers,
    '对白', story.script.say,
    '关卡航点', story.level.waypoints.length,
  )
}
console.log('9.07 单机任务 manifest and resource checks passed')
