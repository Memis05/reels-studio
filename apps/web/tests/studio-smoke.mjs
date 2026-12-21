// Caption Studio in real Chromium against a loopback server with a temporary store and synthetic media.
import { chromium, expect } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, existsSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import net from 'node:net'
import {launch,stopServer,verifyOutput} from './desktop.mjs'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'reels-studio-'))
const shots = process.env.STUDIO_SHOTS || scratch
const env = {
  ...process.env,
  PYTHONPATH: join(repo, 'apps', 'api'),
  REELS_STORAGE: join(scratch, 'data'),
  PYTHONUTF8: '1',
}
const probe = net.createServer().listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = probe.address().port
await new Promise((r) => probe.close(r))
const address = 'http://127.0.0.1:' + port
const fixture = join(scratch, 'govor.mp4')
execFileSync('ffmpeg', [
  '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25',
  '-f', 'lavfi', '-i', 'sine=frequency=330', '-t', '8',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', fixture,
])
const start = performance.now()
const server = spawn(
  join(repo, '.venv', 'Scripts', 'python.exe'),
  ['-m', 'uvicorn', 'studio.main:app', '--host', '127.0.0.1', '--port', String(port)],
  { cwd: repo, env, stdio: 'ignore', windowsHide: true },
)
let browser
try {
  await expect
    .poll(async () => (await fetch(address).catch(() => ({ status: 0 }))).status, { timeout: 30000 })
    .toBe(200)
  console.log('serverMs', performance.now()-start)
  const token = (await (await fetch(address + '/api/session')).json()).token
  const call = async (path, method, body, raw) => {
    const r = await fetch(address + '/api' + path, {
      method,
      headers: { 'X-Studio-Token': token, ...(raw ? {} : { 'Content-Type': 'application/json' }) },
      body: raw ? body : JSON.stringify(body),
    })
    if (!r.ok) throw Error(await r.text())
    return r.json()
  }
  const p = await call('/projects', 'POST', { name: 'Studio provjera' })
  await call('/projects/' + p.id + '/media?name=govor.mp4', 'PUT', readFileSync(fixture), true)
  const w = (s, e, word) => ({ start: s, end: e, word: ' ' + word })
  await call('/projects/' + p.id + '/subtitles', 'PUT', {
    segments: [
      { id: 1, start: 0, end: 2, text: 'Dobro došli u studio', words: [w(0, 0.5, 'Dobro'), w(0.5, 1, 'došli'), w(1, 1.5, 'u'), w(1.5, 2, 'studio')] },
      { id: 2, start: 2.5, end: 4.5, text: 'Ovo je drugi titl', words: [w(2.5, 3, 'Ovo'), w(3, 3.5, 'je'), w(3.5, 4, 'drugi'), w(4, 4.5, 'titl')] },
    ],
  })

  const binary = [process.env.REELS_BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((x) => x && existsSync(x))
  const launchTime = performance.now()
  if(process.env.DESKTOP)stopServer(server)
  const desktop=process.env.DESKTOP?await launch(repo,scratch,env):null
  browser = desktop?.app??await chromium.launch({ executablePath: binary, headless: true })
  const page = desktop?.page??await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  if(desktop)await page.setViewportSize({width:1600,height:1000})
  const errors = desktop?.errors??[]
  const project=async()=>desktop?await page.evaluate(async id=>(await fetch('/api/projects/'+id)).json(),p.id):await (await fetch(address + '/api/projects/' + p.id)).json()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => r.status() >= 400 && console.log('HTTP', r.status(), r.url()))
  if (process.env.STUDIO_DEBUG) { page.on('console', (m) => console.log('console', m.text())); page.on('request', (r) => r.method() !== 'GET' && console.log('req', r.method(), r.url())); page.on('response', (r) => r.request().method() !== 'GET' && console.log('res', r.status(), r.url())) }
  if(!desktop)await page.goto(address)
  await expect(page.getByRole('list', { name: 'Svi projekti' })).toBeVisible()
  console.log('launchMs',performance.now()-launchTime)
  await page.getByRole('list', { name: 'Svi projekti' }).getByText('Studio provjera').click()
  // The project opens straight in the editor with the captions panel (step 2).
  await expect(page.locator('.pe')).toBeVisible()
  await expect(page.getByLabel('Tekst titla 1', { exact: true })).toHaveValue('Dobro došli u studio')
  // Word chips appear on the selected caption card.
  await page.locator('.cs-card').first().click()

  // Seek into word 2 via its chip: karaoke overlay shows the group with the highlighted word.
  await page.getByRole('button', { name: 'došli', exact: true }).click()
  await expect(page.locator('.cs-caption')).toContainText('Dobro došli u')

  // Edit a word chip; timings are preserved and the text autosaves.
  await page.getByRole('button', { name: 'studio', exact: true }).dblclick()
  await page.locator('.cs-chip-input').fill('Studio!')
  await page.locator('.cs-chip-input').press('Enter')
  await expect(page.getByLabel('Tekst titla 1', { exact: true })).toHaveValue('Dobro došli u Studio!')
  await expect(page.locator('.pe-save.saved')).toBeVisible({ timeout: 10000 })
  const first = async () =>
    (await project()).transcript.find((d) => d.id === 'edited').segments[0]
  await expect.poll(async () => (await first()).text, { timeout: 10000 }).toBe('Dobro došli u Studio!')
  if ((await first()).words[3].start !== 1.5) throw Error('Word timing not preserved')

  // Split at the playhead from the timeline toolbar, then undo.
  await page.getByRole('button', { name: 'došli', exact: true }).click()
  await page.getByRole('button', { name: 'Split' }).click()
  await expect(page.locator('.cs-block')).toHaveCount(3)
  await page.getByRole('button', { name: 'Poništi' }).first().click()
  await expect(page.locator('.cs-block')).toHaveCount(2)
  await page.screenshot({ path: join(shots, 'studio-captions.png') })
  if(process.env.MEASURE) await (await import('./measure.mjs')).sample(page,shots)

  // Style: apply a preset and switch to 9:16.
  await page.getByRole('button', { name: 'Postavke titlova' }).click()
  await page.getByRole('button', { name: /Bold žuti/ }).click()
  await page.getByRole('tab', { name: 'Video' }).click()
  await page.getByLabel('Format').selectOption('9:16')
  await expect(page.locator('.pe-save.saved')).toBeVisible({ timeout: 10000 })
  await page.screenshot({ path: join(shots, 'studio-style.png') })

  // Render the final MP4 with captions.
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  const render = performance.now()
  await page.getByRole('button', { name: 'Renderuj video' }).click()
  await expect(page.locator('.cs-export')).toHaveCount(1, { timeout: 180000 })
  console.log('renderMs',performance.now()-render)
  const exp = (await project()).export[0]
  verifyOutput(env.REELS_STORAGE,p.id)
  if (exp.meta.width !== 1080 || exp.meta.height !== 1920 || Math.abs(exp.meta.duration - 8) > 0.2)
    throw Error('Unexpected export ' + JSON.stringify(exp.meta))
  await page.screenshot({ path: join(shots, 'studio-export.png') })
  if (errors.length) throw Error(errors.join('\n'))
  console.log('PASS caption studio: list, karaoke preview, word edit autosave, split/undo, preset, 9:16 MP4 render')
} finally {
  await browser?.close()
  if(!process.env.DESKTOP)stopServer(server)
  await new Promise((r) => setTimeout(r, 800))
  if (!process.env.STUDIO_SHOTS) rmSync(scratch, { recursive: true, force: true })
}
