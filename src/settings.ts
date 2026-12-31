import { actions, allowed, controls, defaultsMap, keyName, validPlayerName } from './bindings'

export const preferences = {
  nickname: '',
  bindings: defaultsMap(),
  sens: 50,
  invert: 0,
  lock: 2,
  quality: 1.5,
  music: 25,
  sfx: 65,
  mute: false,
}
const $ = (id: string) => document.getElementById(id)!
type Preferences = typeof preferences
type Field = 'sens' | 'music' | 'sfx' | 'lock' | 'invert' | 'quality'
export const normalizeKey = (key: string) =>
  key === 'ShiftRight' ? 'ShiftLeft' : key === 'AltRight' ? 'AltLeft' : key

export function settingsPage(
  opt: Preferences,
  actor: string,
  modal: (id: string, title: string, body: string, buttons: [string, () => void][]) => void,
  commit: (prefs: Preferences) => void,
  cancel: () => void,
) {
  let draft = {
    ...preferences,
    nickname: opt.nickname,
    mute: opt.mute,
    bindings: { ...opt.bindings },
  }
  const fields: Field[] = ['sens', 'music', 'sfx', 'invert', 'lock', 'quality']
  for (const field of fields) draft[field] = opt[field]
  let binding = ''
  const slider = (id: Field, title: string) =>
    '<label class="row setting-slider">' +
    title +
    '<input id="' +
    id +
    '" type="range" min="0" max="100"><output id="' +
    id +
    'Value"></output></label>'
  const choose = (id: Field, title: string, labels: string[], values = labels.map((_, i) => i)) =>
    '<label class="row">' +
    title +
    '<select id="' +
    id +
    '">' +
    labels.map((label, i) => '<option value="' + values[i] + '">' + label + '</option>').join('') +
    '</select></label>'
  const rows = controls
    .map(
      ([title, group]) =>
        '<h3>' +
        title +
        '</h3><div class="binding-grid">' +
        group
          .map(
            ([code, label]) =>
              '<button class="binding" id="bind' +
              code +
              '"><span>' +
              label +
              '</span><kbd></kbd></button>',
          )
          .join('') +
        '</div>',
    )
    .join('')
  const titles = ['个人与视角', '按键', '画面与声音']
  modal(
    'config',
    '游戏设置',
    '<div id="settingTabs">' +
      titles.map((title, i) => '<button id="tab' + i + '">' + title + '</button>').join('') +
      '</div>' +
      '<section id="settings0"><label class="room-field">玩家名<input id="playerName" autocomplete="off" maxlength="32" spellcheck="false"></label>' +
      '<p class="setting-note">最多 16 个字符，留空使用侠客名。公开房间会显示房主名。</p>' +
      slider('sens', '鼠标灵敏度') +
      choose('invert', '鼠标上下反转', ['关闭', '开启']) +
      choose('lock', '开局锁定对手', ['关闭', '开启', '仅对战']) +
      '</section>' +
      '<section id="settings1" hidden><p class="setting-note">点选动作后按新键，已有绑定会互换。Esc 取消。</p><div id="bindingList">' +
      rows +
      '</div></section>' +
      '<section id="settings2" hidden>' +
      choose('quality', '渲染精度', ['节能', '均衡', '高清'], [1, 1.5, 2]) +
      '<p class="setting-note">画面按浏览器与显示器刷新率渲染，支持 120Hz/120 FPS 设备。战斗仿真与联机输入仍固定 60Hz，以保持碰撞和回放一致。</p>' +
      slider('music', '音乐音量') +
      slider('sfx', '音效音量') +
      '</section>' +
      '<p id="settingStatus" role="status"></p><div id="bindPrompt" hidden role="status"></div>',
    [
      ['保存', save],
      ['恢复默认', reset],
      ['返回', cancel],
    ],
  )
  const name = $('playerName') as HTMLInputElement
  name.placeholder = actor
  const feedback = (message: string) => {
    $('settingStatus').textContent = message
  }
  function tab(index: number) {
    titles.forEach((_, i) => {
      $('settings' + i).hidden = i !== index
      $('tab' + i).setAttribute('aria-pressed', String(i === index))
    })
    feedback(index === 1 ? 'P 暂停　F 气爆　M 声音　F3 统计' : '设置保存在当前浏览器')
  }
  function renderBindings() {
    for (const [id] of actions)
      $('bind' + id).querySelector('kbd')!.textContent = keyName(draft.bindings[id])
  }
  function render() {
    name.value = draft.nickname
    for (const key of fields) {
      const input = $(key) as HTMLInputElement | HTMLSelectElement
      if (input.tagName === 'SELECT') {
        for (const option of input.querySelectorAll('option'))
          option.selected = Number(option.value) === draft[key]
      } else {
        input.value = String(draft[key])
        $(key + 'Value').textContent = input.value
      }
    }
    renderBindings()
  }
  function reset() {
    draft = { ...preferences, bindings: defaultsMap() }
    render()
    feedback('已恢复默认设置，点击保存生效')
  }
  function save() {
    if (binding) return
    draft.nickname = name.value.trim()
    if (draft.nickname && !validPlayerName(draft.nickname)) {
      tab(0)
      feedback('玩家名需为 1 至 16 个可见字符，或留空')
      name.focus()
      return
    }
    commit(draft)
  }
  for (const key of fields)
    $(key).oninput = (e) => {
      const value = Number((e.target as HTMLInputElement).value)
      draft[key] = value
      if ($(key + 'Value')) $(key + 'Value').textContent = String(value)
    }
  titles.forEach((_, i) => ($('tab' + i).onclick = () => tab(i)))
  for (const [id, label] of actions)
    $('bind' + id).onclick = () => {
      binding = id
      $('bindPrompt').textContent = label + '　·　请按键盘或鼠标按键，Esc 取消'
      $('bindPrompt').hidden = false
    }
  render()
  tab(0)
  return {
    get capturing() {
      return !!binding
    },
    input(physical: string) {
      if (!binding) {
        if (physical === 'Escape') cancel()
        return
      }
      const code = normalizeKey(physical)
      if (code !== 'Escape') {
        if (!allowed(code)) {
          $('bindPrompt').textContent = '此键不可设置，请换一个键或按 Esc 取消'
          return
        }
        const prior = actions.find(([id]) => id !== binding && draft.bindings[id] === code)
        if (prior) draft.bindings[prior[0]] = draft.bindings[binding]
        draft.bindings[binding] = code
        renderBindings()
        feedback(
          prior ? '已与「' + prior[1] + '」交换按键' : '已设为 ' + keyName(code) + '，点击保存生效',
        )
      }
      binding = ''
      $('bindPrompt').hidden = true
    },
  }
}
