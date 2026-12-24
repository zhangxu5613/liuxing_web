import { durationLabel, openRooms, type OpenRoom, version, versionLabel } from './online'

// Stop periodic requests when the modal closes. Never let an older response
// replace a newer list, or replace the UI after a room has been selected.
export function watchRooms(
  list: HTMLElement,
  hint: HTMLElement,
  refresh: HTMLButtonElement,
  select: (room: OpenRoom) => void,
) {
  let pending: AbortController | undefined
  let closed = false
  let previous = ''
  function draw(rooms: OpenRoom[]) {
    const compatible = rooms.filter((room) => room.version === version)
    const other = rooms.filter((room) => room.version !== version)
    hint.textContent = !rooms.length
      ? '暂无等待中的房间，可以先创建一个。'
      : compatible.length
        ? compatible.length + ' 个房间可加入'
        : '版本不同，请在主菜单切换至房主的版本，或刷新页面。'
    const key = JSON.stringify(rooms)
    if (key === previous) return
    previous = key
    list.replaceChildren()
    for (const room of [...compatible, ...other]) {
      const button = document.createElement('button')
      button.className = 'room-entry'
      button.disabled = room.version !== version
      const info = document.createElement('span')
      const title = document.createElement('strong')
      const meta = document.createElement('small')
      const join = document.createElement('b')
      // Room names and versions are supplied by untrusted hosts.
      title.textContent = room.name
      meta.textContent =
        (room.player ? '房主 ' + room.player + '　·　' : '') +
        versionLabel(room.version) +
        '　·　' +
        durationLabel(room.seconds) +
        '　·　1 / 2'
      join.textContent = button.disabled ? '版本不同' : '加入　›'
      info.append(title, meta)
      button.append(info, join)
      button.onclick = () => {
        if (!closed && !button.disabled && button.isConnected) select(room)
      }
      list.append(button)
    }
  }
  async function update() {
    if (closed || pending) return
    const request = (pending = new AbortController())
    refresh.disabled = true
    const timeout = window.setTimeout(() => request.abort(), 8500)
    try {
      const rooms = await openRooms(request.signal)
      if (!closed) draw(rooms)
    } catch {
      if (!closed) {
        previous = ''
        list.replaceChildren()
        hint.textContent = '暂时无法获取房间，请检查网络后刷新。'
      }
    } finally {
      window.clearTimeout(timeout)
      pending = undefined
      refresh.disabled = false
    }
  }
  refresh.onclick = update
  void update()
  const timer = window.setInterval(() => {
    if (!document.hidden) void update()
  }, 5000)
  return () => {
    closed = true
    pending?.abort()
    window.clearInterval(timer)
  }
}
