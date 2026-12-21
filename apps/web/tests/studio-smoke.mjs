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
  PYTHONPATH: process.env.REFERENCE_ROOT?join(process.env.REFERENCE_ROOT,'apps','api'):join(repo, 'apps', 'api'),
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
  if(process.env.MEASURE){await page.waitForTimeout(3500);console.log('editing')}
  await page.getByRole('list', { name: 'Svi projekti' }).getByText('Studio provjera').click()
  // The project opens straight in the editor with the captions panel (step 2).
  await expect(page.locator('.pe')).toBeVisible()
  await expect(page.getByLabel('Tekst titla 1', { exact: true })).toHaveValue('Dobro došli u studio')
  // Word chips appear on the selected caption card.
  await page.locator('.cs-card').first().click()

  // Seek into word 2 via its chip: karaoke overlay shows the group with the highlighted word.
  await page.getByRole('button', { name: 'došli', exact: true }).click()
  await expect(page.locator('.cs-caption')).toContainText('Dobro došli u')
  if (process.env.CHECK_OVERLAY) {
    const toggle = page.getByRole('button', {name:'Tačan render previewa'})
    const exact = page.locator('img.cs-exact')
    await page.route('**/overlay', route => route.fulfill({status:200, contentType:'image/png',body:'broken'}),{times:1})
    await toggle.click()
    await expect(page.getByRole('alert')).toContainText('Tačan prikaz nije dostupan')
    await toggle.click()
    await expect(exact).toHaveCount(0)
    await toggle.click()
    await expect.poll(()=>exact.evaluate(img=>img.naturalWidth)).toBeGreaterThan(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
    const url=await exact.getAttribute('src')
    await toggle.click()
    await expect(exact).toHaveCount(0)
    await expect(page.locator('.cs-caption')).toContainText('Dobro došli u')
    expect(url.startsWith('blob:')).toBe(true)
    console.log('PASS overlay invalid PNG message and successful retry')
  }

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
  if (process.env.EXTRA_CONTROLS) {
    const button = name => page.getByRole('button', { name, exact: true }).first()
    const blocks = page.locator('.cs-block')
    await button('Ponovi').click()
    await expect(blocks).toHaveCount(3)
    await button('Poništi').click()
    await expect(blocks).toHaveCount(2)
    const search = page.getByLabel('Pretraži titlove')
    for (const [text, count] of [['nema-123', 0], ['DOBRO', 1], ['', 2]]) {
      await search.fill(text)
      await expect(page.locator('.cs-card')).toHaveCount(count)
      await expect(blocks).toHaveCount(2)
    }
    const zoom = page.getByLabel('Zoom timelinea')
    const initial = await zoom.inputValue()
    for (const [key, label, edge, next] of [['Home', 'Umanji timeline', '0', '1'], ['End', 'Uvećaj timeline', '14', '13']]) {
      await zoom.press(key)
      await button(label).click()
      await expect(zoom).toHaveValue(edge)
      await button(edge === '0' ? 'Uvećaj timeline' : 'Umanji timeline').click()
      await expect(zoom).toHaveValue(next)
    }
    await zoom.fill(initial)
    await button('Obriši titl 2').click()
    await expect(blocks).toHaveCount(1)
    await button('Poništi').click()
    await expect(blocks).toHaveCount(2)
    console.log('PASS redo search zoom delete')
  }
  await page.screenshot({ path: join(shots, 'studio-captions.png') })
  if(process.env.MEASURE) await (await import('./measure.mjs')).sample(page,shots)

  // Style: apply a preset and switch to 9:16.
  await page.getByRole('button', { name: 'Postavke titlova' }).click()
  if (process.env.STYLE_CONTROLS) {
    for (const preset of await page.locator('.st-preset').all()) {
      await preset.click()
      await expect(preset).toHaveAttribute('aria-pressed', 'true')
      console.log('preset', await preset.innerText())
    }
    await page.getByRole('button', { name: /Bold žuti/ }).click()
    const pane = page.locator('.st-pane')
    for (const tab of await page.locator('.st-tabs button').all()) {
      await tab.click()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      await expect(pane).toHaveAttribute('aria-label', await tab.innerText())
      for (const group of await pane.getByRole('radiogroup').all()) {
        const items = group.getByRole('radio')
        const current = await items.evaluateAll(list => list.findIndex(el => el.ariaChecked === 'true'))
        for (const item of await items.all()) {
          await item.click()
          await expect(item).toHaveAttribute('aria-checked', 'true')
        }
        if (current >= 0) await items.nth(current).click()
      }
      for (const control of await pane.locator('.st-toggle').all()) {
        const before = await control.getAttribute('aria-pressed')
        await control.click()
        await expect(control).toHaveAttribute('aria-pressed', String(before !== 'true'))
        await control.click()
        await expect(control).toHaveAttribute('aria-pressed', before)
      }
      for (const select of await pane.locator('select').all()) {
        const before = await select.inputValue()
        for (const value of await select.locator('option').evaluateAll(list => list.map(el => el.value))) {
          await select.selectOption(value)
          await expect(select).toHaveValue(value)
          console.log('option', value)
        }
        await select.selectOption(before)
      }
      for (const slider of await pane.getByRole('slider').all()) {
        const before = await slider.inputValue()
        for (const key of ['Home', 'End']) {
          await slider.press(key)
          await expect(slider).toHaveValue(await slider.getAttribute(key === 'Home' ? 'min' : 'max'))
        }
        await slider.fill(before)
        await expect(slider).toHaveValue(before)
        console.log('slider', await slider.getAttribute('aria-label'))
      }
      for (const field of await pane.locator('.st-color').all()) {
        const input = field.locator('input')
        const before = await input.inputValue()
        await input.fill('#123abc')
        await expect(field.locator('code')).toHaveText('#123abc')
        await input.fill(before)
        await expect(field.locator('code')).toHaveText(before)
        console.log('color', await input.getAttribute('aria-label'))
      }
    }
    console.log('PASS caption style controls')
  }
  await page.getByRole('button', { name: /Bold žuti/ }).click()
  await page.getByRole('tab', { name: 'Video' }).click()
  await page.getByLabel('Format').selectOption('9:16')
  if (process.env.EXTRA_CONTROLS) {
    const mode = page.getByLabel('Popuna')
    for (const value of ['blur', 'color', 'crop']) {
      await mode.selectOption(value)
      await expect(mode).toHaveValue(value)
      await expect(page.getByText(/Horizontalni kadar/)).toHaveCount(value === 'crop' ? 1 : 0)
      await expect(page.getByText('Boja pozadine', {exact:true})).toHaveCount(value === 'color' ? 1 : 0)
    }
    console.log('PASS background modes')
  }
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
  if(process.env.ALL_PRESETS){
    for(const [quality,preview] of [['preview',false],['high',false],['preview',true]]){
      const prior=(await project()).export
      if(!preview)await page.locator('.cs-style select').selectOption(quality)
      await page.getByRole('button',{name:preview?'Testni preview prvih 5 s':'Renderuj video',exact:true}).click()
      await expect(page.locator('.cs-export')).toHaveCount(prior.length+1,{timeout:90000})
      const all=(await project()).export
      expect(all.length).toBe(prior.length+1)
      const result=all.find(e=>!prior.some(old=>old.id===e.id))
      expect(result.quality).toBe(quality)
      const path=join(env.REELS_STORAGE,'projects',p.id,'exports',result.file)
      const streams=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path])).streams
      const v=streams.find(s=>s.codec_type==='video'),a=streams.find(s=>s.codec_type==='audio')
      expect([v.width,v.height,v.avg_frame_rate,v.codec_name,a.codec_name]).toEqual([1080,1920,'25/1','h264','aac'])
      expect(Math.abs(Number(v.duration)-(preview?5:8))).toBeLessThan(.12)
      expect(Math.abs(v.duration-a.duration)).toBeLessThan(.12)
      execFileSync('ffmpeg',['-v','error','-xerror','-i',path,'-f','null','-'])
      console.log('PASS preset',quality,preview?'preview':'final',v.duration,a.duration)
    }
  }
  if (errors.length) throw Error(errors.join('\n'))
  console.log('PASS caption studio: list, karaoke preview, word edit autosave, split/undo, preset, 9:16 MP4 render')
} finally {
  await browser?.close()
  if(!process.env.DESKTOP)stopServer(server)
  await new Promise((r) => setTimeout(r, 800))
  if (!process.env.STUDIO_SHOTS) rmSync(scratch, { recursive: true, force: true })
}
