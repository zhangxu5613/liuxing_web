// The website stripes each track by byte position before gzip compression.
// Reuse equal tracks, including the alternative walk clips of some actors.
export function unpackBattle(battle: any, parts: Uint8Array[]) {
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) {
    bytes.set(part, offset)
    offset += part.length
  }
  const tracks = new Map<number, Float32Array>()
  for (const clip of [...Object.values<any>(battle.moves), ...battle.walks.flatMap(Object.values)]) {
    for (const field of ['frames', 'left']) {
      if (!clip[field]) continue
      const [start, size] = clip[field]
      const width = field === 'frames' ? 560 : 56
      if (!tracks.has(start)) {
        if (size % width || start < 0 || start + size > bytes.length) throw Error('动作数据不完整')
        const raw = new Uint8Array(size)
        let i = start
        for (let c = 0; c < width; c++) for (let j = c; j < size; j += width) raw[j] = bytes[i++]
        tracks.set(start, new Float32Array(raw.buffer))
      }
      clip[field] = tracks.get(start)
    }
  }
  return battle
}
