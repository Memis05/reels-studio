// Preview decoder choice in Electron. SOURCE may name a real clip that the GPU decodes incorrectly;
// (up to 90 s). Without it, a wrong CPU reference simulates the mismatch. Uses a temporary store.
import { expect } from '@playwright/test'
import { launch } from './desktop.mjs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
process.env.DESKTOP ??= 'dev'
const repo = fileURLToPath(new URL('../../../', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'reels-decoder-'))
const env = { ...process.env, REELS_STORAGE: join(scratch, 'data') }
const real = process.env.SOURCE
const file = real || join(scratch, 'hevc.mp4')
if (!real)
  // Twelve bars show the frame number in binary, so any frame can be identified exactly.
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
    "color=black:s=384x216:r=30,format=yuv420p,geq=lum='if(bitand(floor(N/pow(2,floor(X/32))),1),235,16)':cb=128:cr=128",
    '-f', 'lavfi', '-i', 'sine=frequency=330', '-t', '60', '-c:v', 'libx265', '-preset', 'ultrafast',
    '-x265-params', 'log-level=0', '-tag:v', 'hvc1', '-c:a', 'aac', file])
const { app, page, errors } = await launch(repo, scratch, env)
const btn = (name) => page.getByRole('button', { name, exact: true })
const player = page.locator('video').first()
async function open(name) {
  await page.getByLabel('Naziv projekta').fill(name)
  await page.locator('input[type=file]').setInputFiles(file)
  await btn('Kreiraj projekat').click()
  await expect(player).toHaveAttribute('data-decoder', /gpu|cpu/, { timeout: 40000 })
  await expect.poll(() => player.evaluate((v) => v.readyState), { timeout: 20000 }).toBeGreaterThan(1)
  return player.getAttribute('data-decoder')
}
// Frame number (synthetic clip) and correlation with the CPU frame at the same time.
const inspect = (time) =>
  player.evaluate(async (v, time) => {
    const start = performance.now()
    const seeked = new Promise((r) => v.addEventListener('seeked', r, { once: true }))
    v.currentTime = time
    await seeked
    const ms = Math.round(performance.now() - start)
    const read = (image) => {
      const c = Object.assign(document.createElement('canvas'), { width: 384, height: 216 })
      const x = c.getContext('2d')
      x.drawImage(image, 0, 0, 384, 216)
      const { data } = x.getImageData(0, 0, 384, 216)
      return Array.from({ length: 384 * 216 }, (_, i) => data[i * 4 + 1])
    }
    const shown = read(v)
    const frame = Array.from({ length: 12 }, (_, i) => (shown[108 * 384 + i * 32 + 16] > 128 ? 2 ** i : 0)).reduce((a, b) => a + b)
    const id = location.hash.slice(1)
    const blob = await (await fetch(`/api/projects/${id}/playback/frame?time=${time}`)).blob()
    const expected = read(await createImageBitmap(blob))
    const mean = (l) => l.reduce((a, b) => a + b) / l.length
    const a = mean(shown), b = mean(expected)
    let ab = 0, aa = 0, bb = 0
    shown.forEach((x, i) => {
      ab += (x - a) * (expected[i] - b)
      aa += (x - a) ** 2
      bb += (expected[i] - b) ** 2
    })
    return { time, ms, frame, correlation: ab / Math.sqrt(aa * bb) }
  }, time)
function verify(result) {
  console.log(JSON.stringify(result))
  expect(result.correlation).toBeGreaterThan(0.9)
  if (!real) expect(result.frame).toBe(Math.floor(result.time * 30))
}
try {
  if (!real) {
    const chosen = await open('Ispravan GPU')
    console.log('decoder for ordinary HEVC:', chosen)
    if (chosen === 'gpu') verify(await inspect(20.01))
    await btn('Nazad na projekte').click()
    // A flat picture never matches the test pattern.
    const wrong = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
      'gradients=s=64x36:c0=black:c1=white:x0=0:y0=0:x1=63:y1=35', '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', '-'])
    await page.route('**/playback/frame?*', (r) => r.fulfill({ contentType: 'image/png', body: wrong }))
  }
  const start = Date.now()
  expect(await open('Neispravan GPU')).toBe('cpu')
  console.log('PASS mismatch selects CPU; import and first frame ms', Date.now() - start)
  await page.unroute('**/playback/frame?*')
  expect(await player.evaluate((v) => v.currentSrc)).toContain('/playback/index.m3u8')
  for (const time of [1.01, 50.01, 22.51, 23.98, 4.01, 41.01]) verify(await inspect(time))
  await btn('Reprodukuj').click()
  const from = await player.evaluate((v) => v.currentTime)
  await page.waitForTimeout(9000)
  const played = (await player.evaluate((v) => v.currentTime)) - from
  console.log('played seconds in 9 s:', played)
  expect(played).toBeGreaterThan(8)
  await btn('Pauza').click()
  await page.screenshot({ path: join(process.env.SHOT || scratch, 'decoder.png') })
  expect(errors).toEqual([])
  console.log('PASS CPU preview is accurate, seekable and continuous')
} finally {
  const closing = Date.now()
  await app.close()
  console.log('close ms', Date.now() - closing)
  await rm(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 })
}
