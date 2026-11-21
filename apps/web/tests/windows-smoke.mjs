// Real Chromium + loopback server. Synthetic media and suggestion fixtures live only in a temporary test store.
import { chromium, expect } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import net from 'node:net'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'reels-browser-'))
const py = join(repo, '.venv', 'Scripts', 'python.exe')
const env = {
  ...process.env,
  PYTHONPATH: join(repo, 'apps', 'api'),
  REELS_STORAGE: join(scratch, 'data'),
  PYTHONUTF8: '1',
}
const tempServer = net.createServer()
tempServer.listen(0, '127.0.0.1')
await once(tempServer, 'listening')
const port = tempServer.address().port
await new Promise((r) => tempServer.close(r))
const address = 'http://127.0.0.1:' + port
const fixture = join(scratch, 'snimak.mp4')
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-f',
  'lavfi',
  '-i',
  'color=red:s=320x180:r=12,drawbox=x=160:y=0:w=160:h=180:color=blue:t=fill',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=440',
  '-t',
  '7',
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-c:a',
  'aac',
  fixture,
])
const server = spawn(
  py,
  [
    '-m',
    'uvicorn',
    'studio.main:app',
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
  ],
  { cwd: repo, env, stdio: 'ignore', windowsHide: true },
)
let browser, activePage
try {
  await expect
    .poll(
      async () => {
        try {
          return (await fetch(address)).status
        } catch {
          return 0
        }
      },
      { timeout: 30000 },
    )
    .toBe(200)
  const binary = [
    process.env.REELS_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find((x) => x && existsSync(x))
  browser = await chromium.launch({ executablePath: binary, headless: true })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  activePage = page
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const label = (name) => page.getByLabel(name, { exact: true })
  await page.goto(address)
  await label('Početni modul').selectOption('Projekti')
  await label('Naziv projekta').fill('Provjera montaže')
  await page.locator('input[type=file]').setInputFiles(fixture)
  await btn('Kreiraj projekat').click()
  await btn('Postavke').click()
  await btn('Sistem').click()
  await expect(page.getByRole('heading', { name: 'Sistem' })).toBeVisible()
  await btn('Nazad na početnu').first().click()
  await page.getByRole('button', { name: /^Provjera montaže/ }).first().click()
  await btn('1 Titlovi').click()
  await expect(
    page.getByRole('combobox', { name: 'Jezik', exact: true }),
  ).toHaveValue('bs')
  await page
    .getByRole('combobox', { name: 'Model', exact: true })
    .selectOption('original')
  await btn('Sačuvaj izbor').click()
  await btn('2 Revizija titlova').click()
  await label('Uvezi SRT').setInputFiles({
    name: 'govor.srt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      '1\n00:00:00,000 --> 00:00:03,000\nVažan korak.\n\n2\n00:00:03,000 --> 00:00:06,000\nSačuvajte sadržaj.\n',
    ),
  })
  await label('Tekst titla 1').fill('Čuvaj izvorni snimak.')
  await btn('Sačuvaj titlove').click()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'SRT', exact: true }).click()
  await expect((await download).suggestedFilename()).toBe('titlovi.srt')
  console.log(
    'PASS project, real upload, Bosnian, profile selection and edited subtitle download',
  )
  const pid = new URL(page.url()).hash.slice(1)
  execFileSync(
    py,
    [
      '-c',
      `from studio import db
import sys
with db.tx(True) as c:
 db.put(c,sys.argv[1],"revision",dict(id="r1",segment=2,start=3,end=6,original="Sačuvajte sadržaj.",proposed="Sačuvajte cijeli sadržaj.",reason="Test"))`,
      pid,
    ],
    { env },
  )
  await page.reload()
  await btn('2 Revizija titlova').click()
  await expect(page.locator('.review-diff .d-add')).toHaveText('cijeli ')
  await btn('Prihvati sve').click()
  await expect(label('Tekst titla 2')).toHaveValue('Sačuvajte cijeli sadržaj.')
  console.log('PASS settings sub-navigation and AI subtitle review accept')
  execFileSync(
    py,
    [
      '-c',
      `from studio import db, subtitles
import sys, time
with db.tx(True) as c:
 rows = [dict(r, text=r["text"].replace("cijeli", "čitav")) for r in subtitles.active(sys.argv[1], c)["segments"]]
 db.put(c,sys.argv[1],"transcript",dict(id="codex-v",source="codex",label="Codex · test-model · high",changes=1,created=time.time(),segments=rows))`,
      pid,
    ],
    { env },
  )
  await page.reload()
  await btn('2 Revizija titlova').click()
  await expect(page.getByText('Codex · test-model · high').first()).toBeVisible()
  await page.getByLabel('Druga verzija').selectOption('edited')
  await expect(page.locator('.compare-list .d-add')).toHaveText('cijeli ')
  page.once('dialog', (d) => d.accept())
  await btn('Nastavi s ovom').click()
  await expect(label('Tekst titla 2')).toHaveValue('Sačuvajte čitav sadržaj.')
  await btn('1 Titlovi').click()
  await expect(page.locator('.made-by')).toContainText('Poboljšao: Codex · test-model · high')
  console.log('PASS transcript versions: compare, continue with chosen version, origin label')
  // Exercise candidate review independently from the separately gated real Codex call.
  execFileSync(
    py,
    [
      '-c',
      `from studio import db
import sys
with db.tx(True) as c:
 for i in range(2):
  db.put(c,sys.argv[1],"suggestion",dict(id=str(i),title="Testni prijedlog "+str(i+1),start=i,end=i+5,duration=5,reason="Test prikaza",description="Opis",category="Test",relevance_score=80+i))`,
      pid,
    ],
    { env },
  )
  await page.reload()
  await btn('3 Transkript i prijedlozi').click()
  await expect(btn('Predloži dijelove')).toBeDisabled()
  await label('Pretraži prijedloge').fill('prijedlog 1')
  await expect(page.locator('article')).toHaveCount(1)
  await btn('Reprodukuj').click()
  await expect(page.locator('video')).toBeVisible()
  await label('Pretraži prijedloge').fill('')
  await label('Testni prijedlog 1').check()
  await label('Testni prijedlog 2').check()
  await btn('Dodaj odabrane u montažu (2)').click()
  await expect(label('Odabrani isječak').locator('option')).toHaveCount(2)
  console.log(
    'PASS suggestion review, filtering, playback and multiple selection (fixture)',
  )
  await label('Horizontalni kadar').fill('1')
  await label('Početak isječka (s)').fill('0.5')
  await label('Kraj isječka (s)').fill('3.5')
  await expect
    .poll(() =>
      page.locator('canvas').evaluate((c) => {
        const a = c
          .getContext('2d')
          .getImageData(c.width / 2, c.height / 2, 1, 1).data
        return a[2] > 190 && a[0] < 70
      }),
    )
    .toBe(true)
  await label('Horizontalni kadar').fill('0')
  await expect
    .poll(() =>
      page.locator('canvas').evaluate((c) => {
        const a = c
          .getContext('2d')
          .getImageData(c.width / 2, c.height / 2, 1, 1).data
        return a[0] > 190 && a[2] < 70
      }),
    )
    .toBe(true)
  await btn('Dodaj layer').click()
  await page
    .getByRole('textbox', { name: 'Sadržaj layera', exact: true })
    .fill('Montaža uživo')
  await btn('Sačuvaj montažu').click()
  await page.locator('img.overlay').waitFor()
  await expect
    .poll(() =>
      page
        .locator('.overlay')
        .evaluate((img) => img.complete && img.naturalWidth > 0),
    )
    .toBe(true)
  const entry = page.locator('.handle.selected')
  const box = await entry.boundingBox()
  await page.mouse.move(box.x + 8, box.y + 8)
  await page.mouse.down()
  await page.mouse.move(box.x + 24, box.y + 20, { steps: 4 })
  await page.mouse.up()
  await expect
    .poll(async () => Number(await label('X').inputValue()))
    .toBeGreaterThan(0.08)
  await btn('Sačuvaj montažu').click()
  await btn('Reprodukuj isječak').click()
  await expect
    .poll(() =>
      page.locator('video.engineVideo').evaluate((v) => v.currentTime),
    )
    .toBeGreaterThan(0.65)
  await btn('Pauza').click()
  mkdirSync(join(repo, 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    path: join(repo, 'output', 'playwright', 'editor-windows.png'),
  })
  await btn('Renderuj testni preview').click()
  await expect(page.locator('article video')).toHaveCount(1, { timeout: 90000 })
  await expect
    .poll(() => page.locator('article video').evaluate((v) => v.videoWidth))
    .toBe(1080)
  await expect
    .poll(() => page.locator('article video').evaluate((v) => v.videoHeight))
    .toBe(1920)
  await btn('4 Reels editor').click()
  await btn('Generiši Reels').click()
  await expect(page.locator('article video')).toHaveCount(2, { timeout: 90000 })
  const final = await page.locator('article video').first().getAttribute('src')
  const mp4 = join(scratch, 'result.mp4')
  const { writeFileSync } = await import('node:fs')
  writeFileSync(
    mp4,
    Buffer.from(await (await fetch(address + final)).arrayBuffer()),
  )
  const rgb = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-ss',
    '1',
    '-i',
    mp4,
    '-frames:v',
    '1',
    '-vf',
    'crop=2:2:540:960,scale=1:1',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    '-',
  ])
  if (!(rgb[0] > 190 && rgb[2] < 70))
    throw Error('Rendered crop disagrees with preview: ' + rgb.toString('hex'))
  const metadata = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_streams',
      '-show_format',
      '-of',
      'json',
      mp4,
    ]),
  )
  const [v, a] = metadata.streams
  if (
    v.width !== 1080 ||
    v.height !== 1920 ||
    v.codec_name !== 'h264' ||
    a.codec_name !== 'aac' ||
    Math.abs(Number(metadata.format.duration) - 3) > 0.08
  )
    throw Error('Pogrešan format')
  await page.reload()
  await btn('4 Reels editor').click()
  await expect(label('Horizontalni kadar')).toHaveValue('0')
  await expect(label('Početak isječka (s)')).toHaveValue('0.5')
  await expect(
    page.getByRole('button', { name: /Montaža uživo/ }),
  ).toBeVisible()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await expect(page.locator('.stage')).toBeVisible()
  if (errors.length) throw Error(errors.join('\n'))
  console.log(
    'PASS interactive crop pixels, overlay drag, timed playback, persistence, 1080×1920 preview & final MP4, decoded frame matches preview',
  )
} catch (error) {
  if (activePage)
    console.error(
      await activePage
        .locator('main')
        .innerText()
        .catch(() => ''),
    )
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  if (
    dirname(resolve(scratch)) !== resolve(tmpdir()) ||
    !basename(scratch).startsWith('reels-browser-')
  )
    throw Error('Neispravan testni direktorij')
  rmSync(scratch, {
    recursive: true,
    force: true,
    maxRetries: 4,
    retryDelay: 200,
  })
}
