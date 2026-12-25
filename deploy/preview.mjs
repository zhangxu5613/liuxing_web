import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

// Only the single-file build can run on an insecure origin. Keep the
// normal HTTPS boot loader, asset checks and WebSocket origin rules intact.
const html = readFileSync('流星蝴蝶剑.html', 'utf8')
const charset = '<meta charset="utf-8">'
assert.ok(!html.includes('<meta name="meteor-tox"') && html.includes(charset))
const probe = `<script>
{
  const probe = new AbortController()
  const stop = () => probe.abort()
  setTimeout(stop, 4000)
  addEventListener('pointerdown', stop, { once: true })
  addEventListener('keydown', stop, { once: true })
  fetch('https://lxmeng.top/', {
    mode: 'no-cors', credentials: 'omit', cache: 'no-store', signal: probe.signal
  }).then(() => {
    if (!probe.signal.aborted) location.replace('https://lxmeng.top/' + location.search + location.hash)
  }).catch(() => {})
}
</script>`
writeFileSync(
  'dist/liuxing/preview.html',
  html
    .replace(charset, () => charset + probe)
    .replace('联机对战<small>02', '联机需 HTTPS<small>02'),
)
