// Caption Studio in real Chromium against a loopback server with a temporary store and synthetic media.
import { chromium, expect } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, existsSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import net from 'node:net'
import {launch,stopServer,verifyOutput,saveDownload} from './desktop.mjs'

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
  browser = desktop?.app??await chromium.launch({ executablePath: binary, headless: !process.env.WEB_NATIVE_UI,
    args: process.env.WEB_NATIVE_UI ? ['--force-color-profile=srgb'] : [] })
  const page = desktop?.page??await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  if(desktop)await page.setViewportSize({width:1600,height:1000})
  const errors = desktop?.errors??[]
  const capturePanel = async name => {
    if(process.env.COMPARE_PANELS){
      await page.evaluate(()=>document.fonts.ready)
      await page.waitForTimeout(500)
      const boxes=await page.evaluate(()=>Array.from(document.querySelectorAll(
        'button,input,textarea,select,[role="button"],[role="slider"],video,canvas'
      )).filter(el=>el.checkVisibility()).map(el=>{
        const {x,y,width,height}=el.getBoundingClientRect()
        return [el.tagName,el.getAttribute('aria-label'),x,y,width,height]
      }))
      const {writeFileSync}=await import('node:fs')
      writeFileSync(join(shots,name+'.json'),JSON.stringify(boxes))
    }
    await page.screenshot({path:join(shots,name+'.png')})
  }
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
  if (process.env.DRAG_CASES) {
    const clock = ()=>page.locator('video').first().evaluate(v=>v.currentTime)
    const slider = page.getByLabel('Zoom timelinea',{exact:true})
    const scroll = page.locator('.cs-scroll')
    const zoom = Number(await slider.inputValue())
    const ruler = await scroll.boundingBox()
    const x = ruler.x+ruler.width/2
    const drag = async (left,y,dx)=>{
      await page.mouse.move(left,y)
      await page.mouse.down()
      await page.mouse.move(left+dx,y,{steps:8})
      await page.mouse.up()
    }
    const time=await clock()
    const y = async selector=>{
      const box=await page.locator(selector).first().boundingBox()
      return box.y+box.height/2
    }
    // The ruler moves the recording with the mouse: pulling left goes forward.
    await drag(x+22,await y('.cs-ruler'),-72)
    await expect.poll(clock).toBeGreaterThan(time+.1)
    await page.mouse.click(x+155,await y('.cs-track.film'))
    await expect.poll(clock).toBeGreaterThan(time+.3)
    const later=await clock()
    await page.mouse.click(x-90,await y('.cs-track.audio'))
    await expect.poll(clock).toBeLessThan(later)
    await page.keyboard.down('Control')
    const ratio = await page.evaluate(()=>window.devicePixelRatio)
    await page.mouse.wheel(0,-120)
    await page.keyboard.up('Control')
    await expect(slider).toHaveValue(String(zoom+1))
    expect(await page.evaluate(()=>window.devicePixelRatio)).toBe(ratio)
    // The zoom commit schedules recentering on the fixed playhead.
    // Wait for the new layout and its effect before testing manual scroll.
    await scroll.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
    await scroll.evaluate(el=>{el.scrollLeft=90})
    await expect.poll(()=>scroll.evaluate(el=>el.scrollLeft)).toBe(90)
    await scroll.evaluate(el=>{el.scrollLeft=0})
    await expect.poll(()=>scroll.evaluate(el=>el.scrollLeft)).toBe(0)
    console.log('PASS horizontal timeline scroll')
    await slider.fill(String(zoom))
    await page.getByRole('button',{name:'došli',exact:true}).click()
    await expect.poll(clock).toBeCloseTo(time,2)
    const block=page.locator('.cs-block').first()
    const geom=()=>block.evaluate(el=>[parseFloat(el.style.left),parseFloat(el.style.width)])
    const initial=await geom()
    for(const kind of ['.l','.r','move']){
      const grip=kind==='move'?block:block.locator('.h'+kind)
      const b=await grip.boundingBox()
      await drag(b.x+b.width/2,b.y+b.height/2,kind==='.r'?-25:25)
      await expect.poll(geom).not.toEqual(initial)
      const current=await geom()
      if(kind==='move')expect(current[1]).toBeCloseTo(initial[1],1)
      else expect(current[1]).toBeLessThan(initial[1])
      await page.locator('.cs-tools').getByRole('button',{name:'Poništi'}).click()
      await expect.poll(geom).toEqual(initial)
      await page.locator('.cs-tools').getByRole('button',{name:'Ponovi'}).click()
      await expect.poll(geom).toEqual(current)
      await page.locator('.cs-tools').getByRole('button',{name:'Poništi'}).click()
      await expect.poll(geom).toEqual(initial)
    }
    console.log('PASS ruler audio film wheel caption move trim toolbar history')
    const text=page.locator('.cs-caption')
    const position=()=>text.evaluate(el=>parseFloat(el.style.top))
    const old=await position()
    const rect=await text.boundingBox()
    const left=rect.x+rect.width/2, top=rect.y+rect.height/2
    await page.mouse.move(left,top)
    await page.mouse.down()
    await page.mouse.move(left,top-30,{steps:5})
    await page.mouse.up()
    await expect.poll(position).toBeLessThan(old-15)
    const timing=page.locator('.cs-card').first().locator('.cs-times input')
    await timing.first().click()
    await expect(timing.first()).toBeFocused()
    await timing.first().fill('0.15')
    await timing.last().fill('1.75')
    await expect(timing.first()).toHaveValue('0.15')
    await expect(timing.last()).toHaveValue('1.75')
    // Restore the exact word boundaries instead of rescaling rounded times.
    await page.locator('.cs-tools').getByRole('button',{name:'Poništi'}).click()
    await page.locator('.cs-tools').getByRole('button',{name:'Poništi'}).click()
    await expect(timing.first()).toHaveValue('0')
    await expect(timing.last()).toHaveValue('2')
    await page.getByRole('button',{name:'Cijeli ekran',exact:true}).click()
    const fullscreen=()=>page.evaluate(()=>Boolean(document.fullscreenElement))
    await expect.poll(fullscreen).toBe(true)
    await page.evaluate(()=>document.exitFullscreen())
    await expect.poll(fullscreen).toBe(false)
    console.log('PASS caption position timing and fullscreen')
  }
  if (process.env.KEY_CASES) {
    const key = k=>page.keyboard.press(k)
    const clock = ()=>page.locator('video').first().evaluate(v=>v.currentTime)
    const count = n=>expect(page.locator('.cs-block')).toHaveCount(n)
    const tool = name=>page.locator('.cs-tools').getByRole('button',{name,exact:true})
    const original=await clock()
    await key('ArrowRight')
    await expect.poll(clock).toBeCloseTo(original+.04,2)
    await key('ArrowLeft')
    await expect.poll(clock).toBeCloseTo(original,2)
    await key('s')
    await count(3)
    for (const [action,n] of [['Control+z',2],['Control+y',3],['Control+z',2],['Control+Shift+z',3],['Control+z',2]]) {
      await key(action)
      await count(n)
    }
    await page.locator('.cs-card').first().click()
    await tool('Spoji').click()
    await count(1)
    await expect(page.getByLabel('Tekst titla 1',{exact:true})).toHaveValue('Dobro došli u studio Ovo je drugi titl')
    await key('Control+z')
    await count(2)
    await key('Shift+ArrowRight')
    await expect.poll(clock).toBeGreaterThanOrEqual(5)
    await tool('Dodaj titl').click()
    await count(3)
    await tool('Obriši').click()
    await count(2)
    await tool('Dodaj titl').click()
    await count(3)
    await key('Delete')
    await count(2)
    await page.locator('.cs-card').first().click()
    await page.getByRole('button',{name:'studio',exact:true}).dblclick()
    await page.locator('.cs-chip-input').fill('Privremeno')
    await page.locator('.cs-chip-input').press('Escape')
    await expect(page.getByLabel('Tekst titla 1',{exact:true})).toHaveValue('Dobro došli u studio')
    await page.getByRole('button',{name:'došli',exact:true}).click()
    console.log('PASS keyboard timing undo redo merge delete and cancel word')
  }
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
    const zoom = page.getByLabel('Zoom timelinea',{exact:true})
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
  await capturePanel('studio-captions')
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
          const pill=pane.getByLabel('Tekst u piluli',{exact:true})
          if(await pill.count()){
            const original=await pill.inputValue()
            await pill.fill('#123abc')
            await expect(pill).toHaveValue('#123abc')
            await pill.fill(original)
            console.log('PASS pill text color')
          }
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
    await page.getByRole('tab',{name:'SRT'}).click()
    const limit=page.getByLabel('Najviše riječi po titlu',{exact:true})
    const initialLimit=await limit.inputValue()
    const initialCount=await page.locator('.cs-block').count()
    await limit.press('Home')
    await page.getByRole('button',{name:'Preformatiraj titlove'}).click()
    await expect.poll(()=>page.locator('.cs-block').count()).toBeGreaterThan(initialCount)
    await page.locator('.cs-tools').getByRole('button',{name:'Poništi'}).click()
    await expect(page.locator('.cs-block')).toHaveCount(initialCount)
    await limit.fill(initialLimit)
    console.log('PASS word regroup and undo')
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
      if(value==='color'){
        const color=page.getByLabel('Boja pozadine',{exact:true})
        const original=await color.inputValue()
        await color.fill('#123abc')
        await expect(color).toHaveValue('#123abc')
        await color.fill(original)
      }
    }
    console.log('PASS background modes')
  }
  await expect(page.locator('.pe-save.saved')).toBeVisible({ timeout: 10000 })
  await capturePanel('studio-style')

  // Render the final MP4 with captions.
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  if(desktop && process.env.STYLE_CONTROLS){
    const quality=page.locator('.cs-style select').first()
    await quality.selectOption('high')
    await quality.selectOption('standard')
    await expect(quality).toHaveValue('standard')
  }
  const render = performance.now()
  await page.getByRole('button', { name: 'Renderuj video' }).click()
  await expect(page.locator('.cs-export')).toHaveCount(1, { timeout: 180000 })
  console.log('renderMs',performance.now()-render)
  const exp = (await project()).export[0]
  verifyOutput(env.REELS_STORAGE,p.id)
  if (exp.meta.width !== 1080 || exp.meta.height !== 1920 || Math.abs(exp.meta.duration - 8) > 0.2)
    throw Error('Unexpected export ' + JSON.stringify(exp.meta))
  await capturePanel('studio-export')
  if(desktop && process.env.STYLE_CONTROLS){
    const media=page.locator('.cs-export video')
    await media.evaluate(v=>v.play())
    await expect.poll(()=>media.evaluate(v=>v.currentTime)).toBeGreaterThan(0)
    await media.evaluate(v=>v.pause())
    for(const ext of ['SRT','MP4']){
      const path=join(scratch,'copy.'+ext.toLowerCase())
      await saveDownload(browser,page.locator('.cs-links').getByRole('link',{name:ext,exact:true}),path)
      await expect.poll(()=>existsSync(path)).toBe(true)
      if(ext==='SRT')expect(readFileSync(path,'utf8')).toContain('-->')
      else execFileSync('ffmpeg',['-v','error','-xerror','-i',path,'-f','null','-'])
    }
    console.log('PASS standard choice playback and both studio downloads')
    if (process.env.REVEAL_CASE) {
      const folder=page.waitForResponse(r=>r.url().endsWith('/folder')&&r.request().method()==='POST')
      await page.getByRole('button',{name:'Otvori folder'}).click()
      const response=await folder
      expect(response.ok()).toBe(true)
      expect((await response.json()).opened).toBe(true)
      console.log('PASS export folder launch acknowledged by OS')
    }
  }
  if(process.env.ALL_PRESETS){
    for(const [quality,preview] of [['preview',false],['high',false],['preview',true]]){
      const prior=(await project()).export
      if(!preview)await page.locator('.cs-style select').first().selectOption(quality)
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
  try {
    await browser?.close()
  } finally {
    stopServer(server)
    // STUDIO_SHOTS points outside scratch. Only the screenshots should survive.
    for (let attempt = 0; ; attempt++) {
      try {
        rmSync(scratch, { recursive: true, force: true })
        break
      } catch (error) {
        if (attempt >= 40 || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error
        await new Promise(resolve => setTimeout(resolve, 250))
      }
    }
  }
}
