// Real Chromium + loopback server. Synthetic media and suggestion fixtures live only in a temporary test store.
import { chromium, expect } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import net from 'node:net'
import {launch,stopServer,saveDownload} from './desktop.mjs'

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
  if(process.env.DESKTOP)stopServer(server)
  const desktop=process.env.DESKTOP?await launch(repo,scratch,env):null
  browser = desktop?.app??await chromium.launch({ executablePath: binary, headless: true })
  const page = desktop?.page??await browser.newPage({ viewport: { width: 1366, height: 768 } })
  if(desktop)await page.setViewportSize({width:1366,height:768})
  activePage = page
  const errors = desktop?.errors??[]
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true })
  async function dragX(locator, offset) {
    const box = await locator.boundingBox()
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x+offset,y,{steps:6})
    await page.mouse.up()
  }
  const label = (name) => page.getByLabel(name, { exact: true })
  // Range edges are typed as minutes, seconds and milliseconds, then confirmed with Enter.
  const setTime = async (edge, m, s, ms = 0) => {
    await label(edge+' · minute').fill(String(m))
    await label(edge+' · sekunde').fill(String(s))
    await label(edge+' · milisekunde').fill(String(ms))
    await label(edge+' · milisekunde').press('Enter')
  }
  const readTime = async (edge) => Number(await label(edge+' · minute').inputValue())*60+
    Number(await label(edge+' · sekunde').inputValue())+Number(await label(edge+' · milisekunde').inputValue())/1000
  // Rail buttons toggle their panel; open it only if it is not open yet.
  const step = async (name) => {
    if ((await btn(name).getAttribute('aria-pressed')) !== 'true') await btn(name).click()
  }
  if(!desktop)await page.goto(address)
  await label('Početni modul').selectOption('Projekti')
  await label('Naziv projekta').fill('Provjera montaže')
  await page.locator('input[type=file]').setInputFiles(fixture)
  await btn('Kreiraj projekat').click()
  // A new project opens straight in the full-screen editor, without the app sidebar.
  await expect(page.locator('.pe')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('aside.sb')).toHaveCount(0)
  await btn('Nazad na projekte').click()
  await btn('Postavke').click()
  const diagnostic = page.waitForResponse(r=>r.url().endsWith('/api/system/gpu'),{timeout:65000})
  await btn('Sistem').click()
  const hw = await (await diagnostic).json()
  await expect(page.getByText(hw.encoders.h264_amf ? /Izvoz H.264: AMD AMF/ : /Izvoz H.264: CPU/)).toBeVisible()
  for (const name of hw.adapters) await expect(page.getByText(name,{exact:false}).first()).toBeVisible()
  const encoder = label('Video enkoder')
  const setEncoder = async choice => {
    const saved = page.waitForResponse(r=>r.url().endsWith('/api/settings/encoder') && r.request().method()==='PUT')
    await encoder.selectOption(choice)
    expect((await saved).ok()).toBe(true)
    await expect(encoder).toHaveValue(choice)
    await expect(encoder).toBeEnabled()
  }
  await expect(encoder).toHaveValue('auto')
  if(process.env.AMF_CASE){
    expect(hw.encoders.h264_amf).toBe(true)
    await setEncoder('amf')
    await expect(page.getByText(/Izvoz H.264: AMD AMF/)).toBeVisible()
    await setEncoder('auto')
    console.log('PASS AMD AMF preference and detected device')
  } else if (hw.encoders.h264_amf) await setEncoder('cpu')
  if(desktop){
    const display=await desktop.app.evaluate(({app})=>app.getGPUFeatureStatus())
    const bridge=await page.evaluate(()=>window.studioDesktop.graphics())
    console.log('Chromium GPU features',JSON.stringify(display))
    expect(bridge).toEqual({compositing:display.gpu_compositing || 'unknown',
      decoding:display.video_decode || 'unknown', canvas:display['2d_canvas'] || display.canvas || 'unknown'})
    console.log('GPU',JSON.stringify({hw,bridge}))
  }
  await expect(page.getByRole('heading', { name: 'Sistem' })).toBeVisible()
  await btn('Nazad na početnu').first().click()
  await page.getByRole('button', { name: /^Provjera montaže/ }).first().click()
  // New project editor: no subtitles yet, so step 1 (generate) opens first.
  await expect(page.locator('.sb-modules')).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Jezik', exact: true })).toHaveValue('bs')
  if(process.env.PUBLISH_CASES){
    await step('2 · Titlovi')
    await btn('Auto titlovanje').click()
    await expect(label('Jezik')).toBeVisible()
    await step('2 · Titlovi')
    await btn('Dodaj titl ručno').click()
    await expect(label('Tekst titla 1')).toHaveValue('Novi titl')
    await btn('Poništi').first().click()
    await expect(btn('Auto titlovanje')).toBeVisible()
    await step('1 · Generiši titlove')
    console.log('PASS empty caption buttons and undo')
  }
  if (process.env.GALLERY_CASES) {
    const language = label('Jezik')
    for (const value of ['hr','sr','auto','en','bs']) {
      await language.selectOption(value)
      await expect(language).toHaveValue(value)
    }
    await page.getByText('Napredno', {exact:true}).click()
    for (const value of ['cuda','cpu','auto']) {
      await page.getByLabel('Uređaj').selectOption(value)
      await expect(page.getByLabel('Uređaj')).toHaveValue(value)
    }
    for (const value of ['1','20','5']) {
      await label('Beam size').fill(value)
      await expect(label('Beam size')).toHaveValue(value)
    }
    await label('Imena i stručni termini').fill('Probna riječ')
    await expect(label('Imena i stručni termini')).toHaveValue('Probna riječ')
    console.log('PASS language beam device option values')
  }
  await page.getByRole('radio', { name: /OpenAI Whisper/ }).click()
  await expect(page.getByRole('radio', { name: /OpenAI Whisper/ })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('radio', { name: 'Odabrani raspon' }).click()
  await expect(page.locator('.pe-range-box')).toBeVisible()
  if(process.env.TRIM_CASES){
    const range = page.locator('.pe-range-box')
    await setTime('Od',0,1)
    await setTime('Do',0,2)
    await dragX(label('Početak raspona'),-40)
    await expect.poll(()=>readTime('Od')).toBeLessThan(1)
    await dragX(label('Kraj raspona'),40)
    await expect.poll(()=>readTime('Do')).toBeGreaterThan(2)
    const before=await readTime('Od')
    await dragX(range,30)
    await expect.poll(()=>readTime('Od')).toBeGreaterThan(before)
    await page.getByRole('radio',{name:'Cijeli video'}).click()
    await expect(range).toHaveCount(0)
    console.log('PASS range handles and move')
  }
  {
    // The test storage has no model; report one as ready so the generate button can be checked.
    // Read in the page: Electron authorizes only its own requests, not those Playwright sends.
    const system=await page.evaluate(async()=>(await fetch('/api/system')).json())
    await page.route('**/api/system',route=>route.fulfill({
      json:{...system,profiles:system.profiles.map(m=>({...m,available:true}))}}))
    await page.reload()
    await page.getByRole('radio',{name:'Odabrani raspon'}).click()
    // Later than the current end, so the end moves along and both edges can be typed in any order.
    await setTime('Do',0,2,500)
    await setTime('Od',0,3,250)
    expect([await readTime('Od'),await readTime('Do')]).toEqual([3.25,5.75])
    await setTime('Do',0,90)
    expect(await readTime('Do')).toBeLessThan(7.2)
    // Typing moves through the parts; leaving the field confirms it.
    await label('Od · minute').click()
    await page.keyboard.type('0001125')
    await label('Od · milisekunde').blur()
    expect(await readTime('Od')).toBe(1.125)
    await label('Od · sekunde').press('ArrowUp')
    expect(await readTime('Od')).toBe(2.125)
    await page.getByRole('radio',{name:'Cijeli video'}).click()

    // Right click on the timeline sets the start, then the end, and offers the expected edge first.
    const item=(name)=>page.getByRole('menuitem',{name,exact:true})
    const film=page.locator('.cs-track.film')
    const rightClick=async(dx)=>{
      const head=await page.locator('.cs-playhead').boundingBox(), track=await film.boundingBox()
      await page.mouse.click(head.x+dx,track.y+track.height/2,{button:'right'})
    }
    const playhead=await page.locator('.cs-playhead .pe-pill').innerText()
    await rightClick(20)
    await expect(item('Postavi raspon od')).toBeFocused()
    await item('Postavi raspon od').click()
    await expect(page.getByRole('radio',{name:'Odabrani raspon'})).toHaveAttribute('aria-checked','true')
    const from=await readTime('Od')
    expect(from).toBeGreaterThan(0)
    await rightClick(50)
    await expect(item('Postavi raspon do')).toBeFocused()
    if(process.env.SHOT)await page.screenshot({path:process.env.SHOT,animations:'disabled'})
    await item('Postavi raspon do').click()
    expect(await readTime('Od')).toBe(from)
    expect((await readTime('Do'))/from).toBeCloseTo(50/20,0)
    expect(await page.locator('.cs-playhead .pe-pill').innerText()).toBe(playhead)
    const wanted=[await readTime('Od'),await readTime('Do')]
    await rightClick(30)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    // The request carries exactly the range on screen. It is answered here, so no model runs.
    let sent
    await page.route(/\/speech(\/transcribe)?$/,async(route)=>{
      const request=route.request()
      await route.fulfill({json:{id:'qa'}})
      // The settings are saved first; the second request starts the transcription.
      if(request.method()==='POST')sent=request.postDataJSON()
    })
    await btn('Generiši titlove').click()
    await expect.poll(()=>sent&&[sent.range_start,sent.range_end]).toEqual(wanted)
    await page.unroute(/\/speech(\/transcribe)?$/)
    // From another step the menu opens step 1; removing the range returns to the whole video.
    await step('2 · Titlovi')
    await rightClick(20)
    await item('Postavi raspon od').click()
    await expect(page.locator('.pe-range')).toBeVisible()
    await rightClick(20)
    await item('Ukloni raspon').click()
    await expect(page.getByRole('radio',{name:'Cijeli video'})).toHaveAttribute('aria-checked','true')
    await page.unrouteAll({behavior:'wait'})
    await page.reload()
    console.log('PASS typed range, timeline range menu and generate request')
  }
  await step('Postavke titlova')
  await page.getByRole('tab', { name: 'SRT' }).click()
  await label('Uvezi SRT').setInputFiles({
    name: 'govor.srt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      '1\n00:00:00,000 --> 00:00:03,000\nVažan korak.\n\n2\n00:00:03,000 --> 00:00:06,000\nSačuvajte sadržaj.\n',
    ),
  })
  await expect(page.locator('.cs-block')).toHaveCount(2)
  await step('2 · Titlovi')
  await label('Tekst titla 1').fill('Čuvaj izvorni snimak.')
  await label('Tekst titla 1').press('Enter')
  await expect(page.locator('.pe-save.saved')).toBeVisible({ timeout: 10000 })
  await expect.poll(()=>page.evaluate(async()=>{
    const id=location.hash.slice(1)
    const p=await(await fetch('/api/projects/'+id)).json()
    const draft=window.studioDesktop?await window.studioDesktop.recover():null
    return [p.transcript.find(t=>t.id==='edited')?.segments[0].text,draft===null]
  }),{timeout:10000}).toEqual(['Čuvaj izvorni snimak.',true])
  await step('Postavke titlova')
  const download = desktop?null:page.waitForEvent('download')
  const srtLink=page.getByRole('link', { name: 'SRT', exact: true })
  if(desktop)await saveDownload(browser,srtLink,join(scratch,'titlovi.srt'))
  else await srtLink.click()
  if(desktop){
    const {readFileSync}=await import('node:fs')
    await expect.poll(()=>existsSync(join(scratch,'titlovi.srt'))&&readFileSync(join(scratch,'titlovi.srt'),'utf8')).toContain('-->')
  }else await expect((await download).suggestedFilename()).toBe('titlovi.srt')
  console.log(
    'PASS project editor, real upload, Bosnian, model + range selection, SRT import, edit and download',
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
  await step('2 · Titlovi')
  await expect(page.locator('.pe-inline-ai .d-add')).toHaveText('cijeli ')
  await expect(page.locator('.cs-block.ai')).toHaveCount(1)
  await btn('Samo s prijedlogom').click()
  await expect(page.locator('.cs-card')).toHaveCount(1)
  await page.locator('.pe-inline-ai .pe-time').click()
  await expect.poll(()=>page.locator('.pe-stage video').first().evaluate(v=>v.currentTime)).toBeCloseTo(3,1)
  await btn('Prikaži sve').click()
  await expect(page.locator('.cs-card')).toHaveCount(2)
  if(process.env.PUBLISH_CASES){
    await step('3 · AI dorada')
    await page.locator('.pe-proposals .pe-time').click()
    page.once('dialog',d=>d.dismiss())
    await btn('Odbaci sve').click()
    await expect(page.locator('.pe-proposals li')).toHaveCount(1)
    await btn('Prihvati sve').click()
    await expect(page.locator('.pe-proposals')).toHaveCount(0)
    await step('2 · Titlovi')
    console.log('PASS proposal time cancel bulk reject and accept')
  }else await btn('Prihvati sve').click()
  await expect(label('Tekst titla 2')).toHaveValue('Sačuvajte cijeli sadržaj.')
  await expect(page.locator('.pe-inline-ai')).toHaveCount(0)
  console.log('PASS AI improvements shown on captions and timeline, bulk approve')
  execFileSync(
    py,
    [
      '-c',
      `from studio import db, subtitles
import sys, time
with db.tx(True) as c:
 rows = [dict(r, text=r["text"].replace("cijeli", "čitav")) for r in subtitles.active(sys.argv[1], c)["segments"]]
 db.put(c,sys.argv[1],"transcript",dict(id="codex-v",source="codex",label="Codex · test-model · high",changes=1,created=time.time(),segments=rows))
 db.put(c,sys.argv[1],"revision",dict(id="r2",segment=1,start=0,end=3,original="Čuvaj izvorni snimak.",proposed="Čuvajte izvorni snimak.",reason="Test"))`,
      pid,
    ],
    { env },
  )
  await page.reload()
  await step('3 · AI dorada')
  if (process.env.PUBLISH_CASES) {
    const model=label('Codex model')
    await page.locator('.model-picker').locator('option:not([value=""]),small').first().waitFor({state:'attached'})
    await expect.poll(()=>page.locator('.model-picker select').first().locator('option').count().then(async count=>count>1||Boolean(await page.locator('.model-picker small').count())),{timeout:30000}).toBe(true)
    if(await model.locator('option').count()>1){
      for(const index of [1,0]){
        const pending=page.waitForResponse(r=>r.url().endsWith('/ai')&&r.request().method()==='PUT')
        await model.selectOption({index})
        expect((await pending).ok()).toBe(true)
        await expect(model).toHaveValue(await model.locator('option').nth(index).getAttribute('value'))
      }
      console.log('PASS project model and reset')
    }
    const effort=label('Reasoning effort')
    for(const choice of ['high','low','']){
      const pending=page.waitForResponse(r=>r.url().endsWith('/ai')&&r.request().method()==='PUT')
      await effort.selectOption(choice)
      expect((await pending).ok()).toBe(true)
      await expect(effort).toHaveValue(choice)
    }
    console.log('PASS project effort and inheritance')
  }
  await expect(page.getByRole('radio', { name: 'Odabrani titlovi' })).toBeVisible()
  if (process.env.GALLERY_CASES) {
    await page.getByRole('radio', {name:'Odabrani titlovi'}).click()
    const search = label('Pretraži titlove za doradu')
    const rows = page.locator('.pe-pick li')
    await search.fill('izvorni')
    await expect(rows).toHaveCount(1)
    await btn('Sve').click()
    await search.clear()
    await expect(rows).toHaveCount(2)
    await expect(page.locator('.pe-pick li.on')).toHaveCount(1)
    await btn('Očisti').click()
    await expect(page.locator('.pe-pick li.on')).toHaveCount(0)
    await rows.last().locator('label').click()
    await expect(rows.last().locator('input')).toBeChecked()
    await rows.first().locator('label').click({modifiers:['Shift']})
    await expect(page.locator('.pe-pick li.on')).toHaveCount(2)
    await page.getByRole('radio',{name:'Sve',exact:true}).click()
    await expect(rows).toHaveCount(0)
    console.log('PASS local AI selection without sending')
  }
  await expect(btn('Pošalji na AI doradu')).toBeDisabled()
  await expect(page.locator('.pe-proposals .d-add')).toHaveText('Čuvajte ')
  await page.locator('.pe-proposals').getByRole('button', { name: 'Odbaci' }).click()
  await expect(page.locator('.pe-proposals')).toHaveCount(0)
  await page.getByText(/Verzije transkripta/).click()
  await expect(page.getByText('Codex · test-model · high').first()).toBeVisible()
  page.once('dialog', (d) => d.accept())
  await btn('Koristi').click()
  await step('2 · Titlovi')
  await expect(label('Tekst titla 2')).toHaveValue('Sačuvajte čitav sadržaj.')
  if(process.env.PUBLISH_CASES){
    await step('4 · Highlights i reels')
    await btn('Generiši prijedloge').click()
    await expect(label('Codex model')).toBeFocused()
    await btn('Zatvori panel').click()
    await expect(page.locator('.pe-panel')).toHaveCount(0)
    console.log('PASS empty gallery focus and panel close')
  }
  console.log('PASS step 3: model/scope UI, single reject, transcript version activation')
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
  await step('4 · Highlights i reels')
  await expect(btn('Predloži highlights')).toBeDisabled()
  if (process.env.PUBLISH_CASES) {
    for(const choice of await page.getByRole('radiogroup',{name:'Dužina novih isječaka'}).getByRole('radio').all()){
      await choice.click()
      await expect(choice).toHaveAttribute('aria-checked','true')
    }
    if(await label('Do · sekunde').count())await page.getByText('Poništi',{exact:true}).click()
    await btn('Označi raspon').click()
    await setTime('Do',0,3)
    await setTime('Od',0,1)
    expect(await readTime('Od')).toBe(1)
    await page.getByText('Poništi',{exact:true}).click()
    await expect(btn('Označi raspon')).toBeVisible()
    console.log('PASS lengths and manual range cancel')
  }
  // Step 4 shows every suggestion as a card instead of the video stage; the panel only generates.
  await expect(page.locator('.pe-stage')).toBeHidden()
  await expect(page.locator('.pe-hcard')).toHaveCount(2)
  await expect(page.locator('.pe-panel .pe-hcard, .pe-panel .pe-highlights')).toHaveCount(0)
  // The gallery works from its cards alone: no timeline under step 4.
  await expect(page.locator('.cs-timeline')).toHaveCount(0)
  await expect(page.getByRole('radio', { name: /^30–60 s/ })).toBeDisabled()
  await page.getByRole('radio', { name: /^do 30 s/ }).click()
  await expect(page.locator('.pe-hcard')).toHaveCount(2)
  if (process.env.GALLERY_CASES) {
    const cards = page.locator('.pe-hcard')
    const find = label('Pretraži prijedloge')
    for (const [q, count] of [['nema', 0], ['PRIJEDLOG 1', 1], ['', 2]]) {
      await find.fill(q)
      await expect(cards).toHaveCount(count)
    }
    for (const [value, count] of [['made', 0], ['new', 2], ['all', 2]]) {
      await label('Status').selectOption(value)
      await expect(cards).toHaveCount(count)
    }
    for (const value of ['time', 'new', 'score']) {
      await label('Poredaj').selectOption(value)
      await expect(cards.first().locator('h3')).toHaveText('Testni prijedlog ' + (value === 'time' ? 1 : 2))
    }
    await btn('Odaberi').click()
    await expect(btn('Napravi reelse')).toBeDisabled()
    await cards.first().locator('h3').click()
    await expect(page.locator('.pe-hcard.picked')).toHaveCount(1)
    await label('Odaberi Testni prijedlog 2').uncheck()
    await expect(page.locator('.pe-hcard.picked')).toHaveCount(0)
    await btn('Odaberi sve').click()
    await expect(page.locator('.pe-hcard.picked')).toHaveCount(2)
    page.once('dialog', d => d.dismiss())
    await btn('Ukloni odabrane').click()
    await expect(page.locator('.pe-hcard.picked')).toHaveCount(2)
    await btn('Gotovo').click()
    await expect(page.locator('.pe-pickbar')).toHaveCount(0)
    for (const close of ['Zatvori pregled','Zatvori']) {
      await btn('Pogledaj').first().click()
      const modal = page.locator('.pe-modal')
      await modal.getByRole('button',{name:'Pauza'}).click({timeout:7000})
      const video = modal.locator('video')
      await expect.poll(()=>video.evaluate(v=>v.paused)).toBe(true)
      const seek = label('Pozicija u isječku')
      await seek.fill('2')
      await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeCloseTo(3,1)
      await seek.press('Home')
      for (let i = 0; i < 4; ++i) await seek.press('ArrowRight')
      await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeCloseTo(1.2,2)
      await modal.locator('.pe-modal-video').click()
      await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(1.3)
      await modal.getByRole('button',{name:close,exact:true}).click()
      await expect(modal).toHaveCount(0)
    }
    for (const close of ['escape','backdrop']) {
      await btn('Pogledaj').first().click()
      const modal = page.locator('.pe-modal')
      await expect(modal).toBeVisible()
      if (close === 'escape') await page.keyboard.press('Escape')
      else await modal.click({position:{x:5,y:5}})
      await expect(modal).toHaveCount(0)
    }
    console.log('PASS gallery search sort select preview controls')
  }
  page.once('dialog', (d) => d.accept())
  await btn('Ukloni prijedlog Testni prijedlog 1').click()
  await expect(page.locator('.pe-hcard')).toHaveCount(1)
  await btn('Pogledaj Testni prijedlog 2').click()
  const preview = page.getByRole('dialog', { name: /Pregled reelsa/ })
  await expect(preview).toBeVisible()
  await expect
    .poll(() => preview.locator('video').evaluate((v) => v.currentTime))
    .toBeGreaterThanOrEqual(1)
  await preview.getByRole('button', { name: 'Napravi reels' }).click()
  // The reels editor opens inside the same editor shell: step rail, reel tools and the shared timeline.
  await expect(page.getByRole('region', { name: 'Reels editor' })).toBeVisible()
  await expect(btn('1 · Generiši titlove')).toBeVisible()
  await expect(page.locator('.pe-rtrack .pe-reel-block')).toBeVisible()
  await expect(label('Početak reelsa (s)')).toHaveValue('1')
  if (process.env.PUBLISH_CASES) {
    const engine = page.locator('video.engineVideo')
    await expect.poll(() => engine.evaluate(v => v.readyState)).toBeGreaterThan(0)
    await expect.poll(() => engine.evaluate(v => v.currentTime)).toBeCloseTo(1, 1)
  }
  console.log('PASS step 4 gallery: length filters, remove suggestion, range preview modal, reel editor in the same shell')
  if (process.env.LAYER_CASES) {
    const name = label('Naziv reelsa')
    const title = await name.inputValue()
    await name.fill('Izmijenjen naziv')
    await expect(name).toHaveValue('Izmijenjen naziv')
    await name.fill(title)
    await btn('Počni 5 s ranije').click()
    await expect(label('Početak reelsa (s)')).toHaveValue('0')
    await expect(btn('Počni 5 s ranije')).toBeDisabled()
    await btn('Završi 5 s kasnije').click()
    await expect(btn('Završi 5 s kasnije')).toBeDisabled()
    await page.getByRole('button',{name:/Vrati na prijedlog/}).click()
    await expect(label('Početak reelsa (s)')).toHaveValue('1')
    await expect(label('Kraj reelsa (s)')).toHaveValue('6')
    for(const group of ['Format reelsa','Kadriranje']){
      const items=page.getByRole('radiogroup',{name:group}).getByRole('radio')
      const initial=await items.evaluateAll(nodes=>nodes.findIndex(n=>n.ariaChecked==='true'))
      expect(initial).toBeGreaterThanOrEqual(0)
      for(const item of await items.all()){
        await item.click()
        await expect(item).toHaveAttribute('aria-checked','true')
      }
      if(group==='Kadriranje'){
        await label('Boja pozadine').fill('#1122aa')
        await expect(page.locator('.st-color code')).toHaveText('#1122aa')
      }
      await items.nth(initial).click()
    }
    for(const name of ['Horizontalni kadar','Vertikalni kadar','Zoom']){
      await label(name).press('End')
      await expect(label(name)).toHaveValue(await label(name).getAttribute('max'))
    }
    await btn('Centriraj kadar').click()
    await expect(label('Horizontalni kadar')).toHaveValue('50')
    await expect(label('Vertikalni kadar')).toHaveValue('50')
    await expect(label('Zoom')).toHaveValue('1')
    const presetName=label('Naziv predloška')
    const savePreset=btn('Sačuvaj')
    await expect(savePreset).toBeDisabled()
    await presetName.fill('Kadar 01')
    await savePreset.click()
    await expect(presetName).toHaveValue('')
    await expect(label('Primijeni predložak')).toBeVisible()
    await label('Zoom').press('End')
    await expect(label('Zoom')).toHaveValue('4')
    await label('Primijeni predložak').selectOption({label:'Kadar 01'})
    await expect(label('Zoom')).toHaveValue('1')
    await expect(label('Primijeni predložak')).toHaveValue('')
    console.log('PASS reel timing limits formats framing and reset')
  }
  // Extend the reel before the suggestion and shorten its end.
  await label('Početak reelsa (s)').fill('0.5')
  await label('Kraj reelsa (s)').fill('3.5')
  await expect(page.locator('.pe-reel-block')).toContainText('00:03')
  if(process.env.TRIM_CASES){
    const safe=btn('Sigurne zone')
    const was=await safe.getAttribute('aria-pressed')
    await safe.click()
    await expect(page.locator('.pe-safe')).toHaveCount(was==='true'?0:1)
    await safe.click()
    await expect(safe).toHaveAttribute('aria-pressed',was)
    const start=label('Početak reelsa (s)'), end=label('Kraj reelsa (s)')
    const block=page.locator('.pe-reel-block')
    for(const [locator,field,dx,prior] of [[block.locator('.h.l'),start,36,'0.5'],[block.locator('.h.r'),end,-36,'3.5'],[block,start,36,'0.5']]){
      await dragX(locator,dx)
      await expect(field).not.toHaveValue(prior)
      const changed=await field.inputValue()
      await btn('Poništi').first().click()
      await expect(field).toHaveValue(prior)
      await btn('Ponovi').first().click()
      await expect(field).toHaveValue(changed)
      await btn('Poništi').first().click()
      await expect(field).toHaveValue(prior)
    }
    await page.locator('.cs-tools').getByRole('button',{name:'Naslov'}).click()
    await expect(page.locator('.pe-lblock')).toHaveCount(1)
    await page.locator('.cs-tools').getByRole('button',{name:'Obriši'}).click()
    await expect(page.locator('.pe-lblock')).toHaveCount(0)
    await btn('Reels: Isječak').click()
    await expect(label('Horizontalni kadar')).toBeVisible()
    console.log('PASS reel drag trim history guides and title')
  }
  const canvasRGB = () =>
    page.getByLabel('Interaktivni video preview').evaluate((c) => {
      const a = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data
      return [a[0], a[2]]
    })
  // Drag the picture to pan the crop: right half (blue), then left half (red).
  const stage = await page.locator('.pe-reel-stage').boundingBox()
  if(process.env.PUBLISH_CASES){
    // Trimming may move the playhead. Check the initial position before editing.
    if (process.env.TRIM_CASES) {
      const engine = page.locator('video.engineVideo')
      await engine.evaluate(v => { v.currentTime = 1 })
      await expect.poll(() => engine.evaluate(v => v.currentTime)).toBeCloseTo(1, 1)
    }
    const scene=page.locator('.pe-reel-stage')
    const position=label('Horizontalni kadar')
    const original=await position.inputValue()
    const x=stage.x+stage.width/2,y=stage.y+stage.height*.3
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x+20,y,{steps:4})
    await expect(position).not.toHaveValue(original)
    await scene.dispatchEvent('pointercancel',{pointerId:1,pointerType:'mouse'})
    const stopped=await position.inputValue()
    await page.mouse.move(x-35,y,{steps:4})
    await page.mouse.up()
    await expect(position).toHaveValue(stopped)
    await btn('Poništi').first().click()
    await expect(position).toHaveValue(original)
    console.log('PASS reel metadata start and cancelled pointer')
  }
  const idle = await label('Interaktivni video preview').evaluate(async canvas => {
    const ctx = canvas.getContext('2d')
    const draw = ctx.drawImage
    let draws = 0
    ctx.drawImage = function(...args){ draws++; return draw.apply(this,args) }
    await new Promise(resolve=>setTimeout(resolve,350))
    draws = 0
    await new Promise(resolve=>setTimeout(resolve,800))
    ctx.drawImage = draw
    return draws
  })
  console.log('Idle video draws over 800ms',idle)
  expect(idle).toBe(0)
  const pan = async (dx) => {
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height * 0.3)
    await page.mouse.down()
    await page.mouse.move(stage.x + stage.width / 2 + dx, stage.y + stage.height * 0.3, { steps: 6 })
    await page.mouse.up()
  }
  await pan(-stage.width * 1.3)
  await pan(-stage.width * 1.3)
  await expect(label('Horizontalni kadar')).toHaveValue('100')
  await expect.poll(async () => { const [r, b] = await canvasRGB(); return b > 190 && r < 70 }).toBe(true)
  await pan(stage.width * 1.3)
  await pan(stage.width * 1.3)
  await expect(label('Horizontalni kadar')).toHaveValue('0')
  await expect.poll(async () => { const [r, b] = await canvasRGB(); return r > 190 && b < 70 }).toBe(true)
  await page.locator('.cs-tools').getByRole('button', { name: 'Tekst' }).click()
  await label('Sadržaj layera').fill('Montaža uživo')
  await expect(page.locator('.pe-lblock')).toHaveCount(1)
  await page.locator('img.overlay').waitFor()
  await expect
    .poll(() => page.locator('img.overlay').evaluate((img) => img.complete && img.naturalWidth > 0))
    .toBe(true)
  const entry = page.locator('.handle.selected')
  const box = await entry.boundingBox()
  await page.mouse.move(box.x + 8, box.y + 8)
  await page.mouse.down()
  await page.mouse.move(box.x + 24, box.y + 20, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => Number(await label('X').inputValue())).toBeGreaterThan(8)
  if (process.env.LAYER_CASES) {
    const grip=entry.locator('.grip')
    const startWidth=(await entry.boundingBox()).width
    await dragX(grip,-16)
    await expect.poll(async()=>(await entry.boundingBox()).width).toBeLessThan(startWidth-5)
    await btn('Poništi').first().click()
    await expect.poll(async()=>(await entry.boundingBox()).width).toBeCloseTo(startWidth,0)
    console.log('PASS resize handle and undo')
    await btn('Dupliciraj layer').click()
    await expect(page.locator('.pe-lblock')).toHaveCount(2)
    await label('Sadržaj layera').fill('Kopija')
    for (const [name,value] of [['Pojavljivanje (s)','0.4'],['Nestajanje (s)','2.5']]) {
      await label(name).fill(value)
      await expect(label(name)).toHaveValue(value)
    }
    await btn('Cijeli reels').click()
    await expect(label('Pojavljivanje (s)')).toHaveValue('0')
    await expect(label('Nestajanje (s)')).toHaveValue('3')
    await btn('Cijeli kadar').click()
    for (const name of ['Širina','Visina']) {
      await expect(label(name)).toHaveValue('100')
      await label(name).fill('40')
      await expect(label(name)).toHaveValue('40')
    }
    await btn('Centriraj').click()
    await expect(label('X')).toHaveValue('30')
    await expect(label('Y')).toHaveValue('30')
    await btn('Gore').click()
    await expect(label('Y')).toHaveValue('4')
    await btn('Dole').click()
    await expect(label('Y')).toHaveValue('56')
    for(const name of ['Rotacija','Prozirnost','Veličina fonta','Prozirnost pozadine','Obrub','Sjena']){
      const slider=label(name)
      for(const [key,edge] of [['Home','min'],['End','max']]){
        await slider.press(key)
        await expect(slider).toHaveValue(await slider.getAttribute(edge))
      }
    }
    for(const name of ['Lijevo','Centar','Desno']){
      const option=page.getByRole('radio',{name,exact:true})
      await option.click()
      await expect(option).toHaveAttribute('aria-checked','true')
    }
    for(const font of ['Georgia','Arial','Blinker']){
      const fontPicker = page.getByRole('combobox',{name:'Font',exact:true})
      await fontPicker.selectOption(font)
      await expect(fontPicker).toHaveValue(font)
    }
    for(const name of ['Boja teksta','Pozadina','Boja obruba']){
      await label(name).fill('#1122aa')
      await expect(page.locator('.st-color').filter({hasText:name}).locator('code')).toHaveText('#1122aa')
    }
    await btn('Obriši layer').click()
    await expect(page.locator('.pe-lblock')).toHaveCount(1)
    await expect(page.locator('.pe-stack')).not.toContainText('Kopija')
    console.log('PASS layer copy timing bounds positions styles delete')
  }
  // Layer stack (top = front): a new gradient goes on top and covers the whole reel;
  // moving it back puts it under the text, the same order the renderer uses.
  await page.getByRole('button', { name: 'Gradijent', exact: true }).click()
  const order = () => page.locator('.pe-stack .pe-lname > span').allTextContents()
  await expect.poll(order).toEqual(['Titlovi', 'Gradijent', 'Montaža uživo', 'Video'])
  await expect(page.locator('.pe-lblock')).toHaveCount(2)
  await btn('Pomjeri nazad Gradijent').click()
  await expect.poll(order).toEqual(['Titlovi', 'Montaža uživo', 'Gradijent', 'Video'])
  if (process.env.TRIM_CASES) {
    await btn('Pomjeri naprijed Gradijent').click()
    await expect.poll(order).toEqual(['Titlovi', 'Gradijent', 'Montaža uživo', 'Video'])
    const stack=page.locator('.pe-stack li[draggable=true]')
    await stack.first().dragTo(stack.last())
    await expect.poll(order).toEqual(['Titlovi', 'Montaža uživo', 'Gradijent', 'Video'])
    const captions=page.getByRole('button',{name:/^(Sakrij|Prikaži) titlove$/})
    const old=await captions.getAttribute('aria-label')
    await captions.click()
    await expect(captions).not.toHaveAttribute('aria-label',old)
    await captions.click()
    await expect(captions).toHaveAttribute('aria-label',old)
    console.log('PASS drag reorder layers and caption visibility')
  }
  await btn('Sakrij Gradijent').click()
  await expect(page.locator('.pe-stack li.muted')).toHaveCount(1)
  // "As rendered" view hides every frame and handle on the picture.
  await btn('Prikaz kao u renderu').click()
  await expect(page.locator('.pe-reel-stage .handle')).toHaveCount(0)
  await btn('Prikaz kao u renderu').click()
  await expect(page.locator('.pe-reel-stage .handle')).not.toHaveCount(0)
  await page.locator('.pe-layer-name', { hasText: 'Montaža uživo' }).click()
  await expect(page.locator('.pe-save.saved')).toBeVisible({ timeout: 10000 })
  await btn('Reprodukuj reels').click()
  await expect
    .poll(() => page.locator('video.engineVideo').evaluate((v) => v.currentTime))
    .toBeGreaterThan(0.65)
  await btn('Pauza').click()
  await expect(btn('Reprodukuj reels')).toBeVisible()
  if(process.env.PUBLISH_CASES){
    const media=page.locator('video.engineVideo')
    const current=()=>media.evaluate(v=>v.currentTime)
    const move=async t=>{
      await media.evaluate((v,t)=>new Promise(resolve=>{
        v.addEventListener('seeked',()=>resolve(true),{once:true})
        v.currentTime=t
      }),t)
      await expect.poll(current).toBeCloseTo(t,2)
    }
    await move(1.5)
    await page.keyboard.press('ArrowRight')
    await expect.poll(current).toBeCloseTo(1.54,2)
    await page.keyboard.press('ArrowLeft')
    await expect.poll(current).toBeCloseTo(1.5,2)
    await btn('Od playheada').click()
    await expect(label('Pojavljivanje (s)')).toHaveValue('1')
    await move(2.5)
    await btn('Do playheada').click()
    await expect(label('Nestajanje (s)')).toHaveValue('2')
    await btn('Cijeli reels').click()
    await page.locator('.pe-stack-fixed .pe-layer-name').first().click()
    await expect(page.locator('.pe-stack-fixed').first()).toHaveClass(/ on/)
    await btn('Reels: Stil titlova').click()
    await btn('Preuzmi stil iz glavnog editora').click()
    await expect(btn('Prikazani')).toBeVisible()
    await btn('Reels: Layeri').click()
    await btn('Slika / logo').click()
    await expect(page.getByRole('tab',{name:'Outro'})).toBeVisible()
    await btn('Reels: Layeri').click()
    await page.locator('.pe-stack-fixed .pe-layer-name').last().click()
    await expect(page.locator('.pe-stack-fixed').last()).toHaveClass(/ on/)
    await btn('Reels: Isječak').click()
    await expect(label('Početak reelsa (s)')).toBeVisible()
    for(const [key,field,t,old] of [['Početak','Početak reelsa (s)',1.25,'0.5'],['Kraj','Kraj reelsa (s)',2.75,'3.5']]){
      for(const control of [btn(key+' na playheadu'),page.locator('.cs-tools').getByRole('button',{name:key,exact:true})]){
        await move(t)
        await control.click()
        await expect(label(field)).toHaveValue(String(t))
        await btn('Poništi').first().click()
        await expect(label(field)).toHaveValue(old)
      }
    }
    console.log('PASS frame arrows playhead bounds stack library and caption style')
  }
  mkdirSync(join(repo, 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    path: join(repo, 'output', 'playwright', 'editor-windows.png'),
  })
  await btn('Testni preview').click()
  // Rendering from the reels editor closes it and opens step 5 (publish).
  await expect(page.locator('.pe-render video')).toHaveCount(1, { timeout: 90000 })
  await expect
    .poll(() => page.locator('.pe-render video').evaluate((v) => v.videoWidth))
    .toBe(1080)
  await expect
    .poll(() => page.locator('.pe-render video').evaluate((v) => v.videoHeight))
    .toBe(1920)
  if(process.env.AMF_CASE){
    await expect(page.locator('.pe-render').first()).toContainText('AMD AMF')
    await expect(encoder).toHaveValue('auto')
    const profile = page.locator('.pe-panel select').first()
    await expect(profile).toHaveValue('optimized')
    await setEncoder('cpu')
    await expect(profile).toHaveValue('high')
    await expect(profile.locator('option[value=optimized]')).toHaveCount(0)
    await setEncoder('auto')
    await expect(profile).toHaveValue('optimized')
    await profile.selectOption('high')
    console.log('PASS publish encoder CPU and AMD AMF selection')
  }
  await page.locator('.pe-reels').getByRole('button', { name: 'Generiši' }).click()
  await expect(page.locator('.pe-render video')).toHaveCount(2, { timeout: 90000 })
  if(process.env.AMF_CASE){
    await expect(page.locator('.pe-render').first()).toContainText('AMD AMF')
    await expect(page.locator('.pe-render').first()).toContainText('Visoki')
    console.log('PASS AMF preview and high quality individual export')
  }
  await page.locator('.pe-render').first().getByRole('button', { name: 'TikTok' }).click()
  await expect(page.getByRole('link', { name: 'Objavi na TikTok' })).toHaveAttribute('href', /tiktok/)
  if (process.env.ASSET_CASES) {
    const item=page.locator('.pe-render').first()
    for(const platform of await item.locator('.pe-platforms button').all()){
      if(await platform.getAttribute('aria-pressed')==='true')await platform.click()
      await platform.click()
      await expect(platform).toHaveAttribute('aria-pressed','true')
      await expect(item.locator('.pe-post a')).toHaveAttribute('href',/^https:\/\//)
      await platform.click()
      await expect(item.locator('.pe-post')).toHaveCount(0)
    }
    for(const ext of ['SRT','MP4']){
      const target=join(scratch,'download.'+ext.toLowerCase())
      const link = item.getByRole('link', { name: ext, exact: true })
      if (desktop) await saveDownload(browser, link, target)
      else {
        const download = page.waitForEvent('download')
        await link.click()
        await (await download).saveAs(target)
      }
      await expect.poll(()=>existsSync(target)).toBe(true)
      if(ext==='SRT')expect((await import('node:fs')).readFileSync(target,'utf8')).toContain('-->')
      else execFileSync('ffmpeg',['-v','error','-xerror','-i',target,'-f','null','-'])
    }
    const quality=page.locator('.pe-panel select').first()
    await expect(quality).toHaveValue('high')
    for(const value of ['preview','high','standard']){
      await quality.selectOption(value,{timeout:5000})
      await expect(quality).toHaveValue(value)
    }
    console.log('PASS local publish options SRT and MP4 links')
  }
  const final = await page.locator('.pe-render video').first().getAttribute('src')
  const mp4 = join(scratch, 'result.mp4')
  const { writeFileSync } = await import('node:fs')
  writeFileSync(
    mp4,
    desktop?(await import('node:fs')).readFileSync(join(env.REELS_STORAGE,'projects',pid,'exports',final.split('/').at(-1).split('?')[0]+'.mp4')):Buffer.from(await (await fetch(address + final)).arrayBuffer()),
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
  await step('4 · Highlights i reels')
  await expect(page.locator('.pe-made')).toHaveCount(1)
  await btn('Uredi reels').click()
  await expect(label('Horizontalni kadar')).toHaveValue('0')
  await expect(label('Početak reelsa (s)')).toHaveValue('0.5')
  await btn('Reels: Layeri').click()
  await expect(page.locator('.pe-layer-name', { hasText: 'Montaža uživo' })).toBeVisible()
  // Shared library: the bundled outro is added after the reel and shown on the timeline.
  await btn('Reels: Biblioteka').click()
  await page.getByRole('tab', { name: 'Outro' }).click()
  await btn('Dodaj Hvala na gledanju').click()
  await expect(page.locator('.pe-bumper')).toHaveText('Outro')
  if (process.env.ASSET_CASES) {
    await btn('Ukloni outro').click()
    await expect(page.locator('.pe-bumper')).toHaveCount(0)
    for(const tab of await page.locator('.pe-panel .st-tabs [role=tab]').all()){
      await tab.click()
      await expect(tab).toHaveAttribute('aria-selected','true')
    }
    await page.getByTitle('Odaberi intro iz biblioteke').click()
    const upload=label('Dodaj u biblioteku: intro')
    await upload.setInputFiles(fixture)
    const add=page.getByRole('button',{name:/^Dodaj snimak/})
    await add.click({timeout:12000})
    await expect(page.locator('.pe-bumper')).toHaveText('Intro')
    await btn('Ukloni intro').click()
    await expect(page.locator('.pe-bumper')).toHaveCount(0)
    const remove=page.getByRole('button',{name:/^Obriši iz biblioteke snimak/})
    page.once('dialog',d=>d.dismiss())
    await remove.click()
    await expect(add).toHaveCount(1)
    page.once('dialog',d=>d.accept())
    await remove.click()
    await expect(add).toHaveCount(0)
    console.log('PASS asset tabs intro import attach remove delete')
  }
  await expect(page.locator('.pe-save.saved')).toBeVisible({ timeout: 10000 })
  {
    const engine=page.locator('video.engineVideo')
    const current=()=>engine.evaluate(v=>v.currentTime)
    const caption=page.locator('.pe-reel-stage .cs-caption')
    const text=label('Tekst titla 1')
    const saved=()=>page.evaluate(async()=>{
      const p=await(await fetch('/api/projects/'+location.hash.slice(1))).json()
      return p.transcript.find(t=>t.id==='edited').segments[0]
    })
    // A caption clicked on the timeline opens its text next to the reel.
    await page.locator('.cs-track.captions .cs-block').first().click()
    await expect(page.getByRole('complementary',{name:'Reels · Tekst titlova'})).toBeVisible()
    await expect(text).toHaveValue('Čuvaj izvorni snimak.')
    await expect(page.locator('.cs-card.selected')).toHaveCount(1)
    const chips=()=>page.locator('.cs-card.selected .cs-chip:not(.add)').allInnerTexts()
    const before=(await saved()).words
    // Edit, add, reorder and delete single words.
    await btn('izvorni').dblclick()
    await page.locator('.cs-chip-input').fill('originalni')
    await page.locator('.cs-chip-input').press('Enter')
    await expect(text).toHaveValue('Čuvaj originalni snimak.')
    await btn('originalni').click()
    await btn('Dodaj riječ iza').click()
    await label('Nova riječ').fill('video')
    await label('Nova riječ').press('Enter')
    expect(await chips()).toEqual(['Čuvaj','originalni','video','snimak.'])
    await btn('Pomjeri riječ lijevo').click()
    expect(await chips()).toEqual(['Čuvaj','video','originalni','snimak.'])
    await btn('Dodaj riječ na kraj').click()
    await label('Nova riječ').fill('Odmah')
    await label('Nova riječ').press('Enter')
    await btn('originalni').click()
    if(process.env.SHOT_DIR)await page.screenshot({path:join(process.env.SHOT_DIR,'reel-text.png'),animations:'disabled'})
    await page.keyboard.press('Delete')
    await expect(text).toHaveValue('Čuvaj video snimak. Odmah')
    await expect(page.locator('.pe-save.saved')).toBeVisible({timeout:10000})
    await expect.poll(async()=>(await saved()).text).toBe('Čuvaj video snimak. Odmah')
    const words=(await saved()).words
    expect(words.map(w=>w.word.trim())).toEqual(['Čuvaj','video','snimak.','Odmah'])
    // A new word shares time with its neighbours only; the others keep the time at which they are spoken.
    expect([words[0].start,words[0].end,words[3].end]).toEqual([before[0].start,before[0].end,before[2].end])
    for(const [i,w] of words.entries())expect(w.end>w.start&&(!i||w.start>=words[i-1].end)).toBe(true)
    // The caption on the picture follows the corrected words.
    for(const w of words.filter(w=>w.start>=0.5)){
      await btn(w.word.trim()).click()
      await expect.poll(current).toBeCloseTo(w.start,1)
      await expect(caption).toContainText(w.word.trim())
      await expect(page.locator('.cs-chip.live')).toHaveText(w.word.trim())
    }
    // Undo follows the order of edits across the caption text and the reel.
    await btn('Reels: Isječak').click()
    const zoom=label('Zoom'), zoomField=label('Zoom, vrijednost')
    await zoomField.fill('1,37')
    await zoomField.press('Enter')
    await expect(zoomField).toHaveValue('1.37')
    await zoomField.blur()
    await btn('Poništi').first().click()
    await expect(zoomField).toHaveValue('1')
    await btn('Reels: Tekst titlova').click()
    await expect(text).toHaveValue('Čuvaj video snimak. Odmah')
    await btn('Poništi').first().click()
    await expect(text).toHaveValue('Čuvaj video originalni snimak. Odmah')
    await btn('Ponovi').first().click()
    await expect(text).toHaveValue('Čuvaj video snimak. Odmah')
    await btn('Ponovi').first().click()
    await btn('Reels: Isječak').click()
    await expect(zoomField).toHaveValue('1.37')
    for(let i=0;i<6;i++)await btn('Poništi').first().click()
    await expect(zoom).toHaveValue('1')
    console.log('PASS caption words edited, added, moved and deleted inside a reel, shared undo')

    // Typed slider values are more precise than dragging and stay inside the limits.
    const field=label('Horizontalni kadar, vrijednost')
    for(const [typed,shown] of [['33.4','33.4'],['900','100'],['-5','0'],['abc','0']]){
      await field.fill(typed)
      await field.press('Enter')
      await expect(field).toHaveValue(shown)
    }
    await field.fill('12')
    await field.press('ArrowUp')
    await expect(field).toHaveValue('12.1')
    await field.fill('0')
    await field.blur()
    await expect(label('Horizontalni kadar')).toHaveValue('0')
    // The field keeps its place and width whatever value the slider shows.
    for(const [name,values] of [['Horizontalni kadar',['7','100','0']],['Zoom',['1.05','4','1']]]){
      const box=()=>label(name+', vrijednost').evaluate(el=>{const r=el.getBoundingClientRect();return [r.left,r.width,el.scrollWidth<=el.clientWidth]})
      const initial=await box()
      expect(initial[2]).toBe(true)
      for(const value of values){
        await label(name).fill(value)
        await expect(label(name+', vrijednost')).toHaveValue(value)
        expect(await box()).toEqual(initial)
      }
    }
    console.log('PASS typed slider values and steady field width')

    // Pulling the timeline moves the recording under the playhead by the same distance.
    const film=await page.locator('.cs-track.film').boundingBox(), head=await page.locator('.cs-playhead').boundingBox()
    const y=film.y+film.height/2
    const block=page.locator('.pe-reel-block')
    await page.mouse.click(head.x+40,y)
    await expect.poll(current).toBeGreaterThan(0.6)
    const from=await current(), left=(await block.boundingBox()).x
    await page.mouse.move(head.x+30,y)
    await page.mouse.down()
    await page.mouse.move(head.x+20,y)
    await page.mouse.move(head.x-60,y,{steps:8})
    await expect(page.locator('.cs-inner.panning')).toHaveCount(1)
    expect(Math.abs(left-(await block.boundingBox()).x-80)).toBeLessThan(3)
    await page.mouse.up()
    const later=await current()
    expect(later).toBeGreaterThan(from)
    await page.mouse.move(head.x-60,y)
    await page.mouse.down()
    await page.mouse.move(head.x-50,y)
    await page.mouse.move(head.x+30,y,{steps:8})
    await page.mouse.up()
    await expect.poll(current).toBeCloseTo(from,1)
    console.log('PASS timeline drag scroll')

    // One speed for all players, kept while the source is reloaded.
    const speed=page.locator('button.pe-speed').first()
    const menu=page.getByRole('menu',{name:'Brzina reprodukcije'})
    const setSpeed=async rate=>{
      await speed.click()
      await menu.getByRole('menuitemradio',{name:'x'+rate,exact:true}).click()
      await expect(menu).toHaveCount(0)
      await expect(speed).toHaveText('x'+rate)
    }
    await speed.click()
    expect((await menu.getByRole('menuitemradio').allInnerTexts()).map(t=>t.trim())).toEqual(['x0.25','x0.5','x0.75','x1','x1.25','x1.5','x1.75','x2'])
    await expect(menu.getByRole('menuitemradio',{checked:true})).toBeFocused()
    if(process.env.SHOT_DIR)await page.screenshot({path:join(process.env.SHOT_DIR,'speed-menu.png'),animations:'disabled'})
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await speed.click()
    await page.mouse.click(head.x+200,5)
    await expect(menu).toHaveCount(0)
    for(const rate of ['0.25','2']){
      await setSpeed(rate)
      expect(await engine.evaluate(v=>v.playbackRate)).toBe(Number(rate))
    }
    await btn('Reprodukuj reels').click()
    await expect(btn('Reprodukuj reels')).toBeVisible({timeout:10000})
    await expect.poll(current).toBeCloseTo(3.5,1)
    // A pull during playback continues it afterwards.
    await setSpeed('0.25')
    await btn('Reprodukuj reels').click()
    await page.mouse.move(head.x,y)
    await page.mouse.down()
    await page.mouse.move(head.x-10,y)
    await page.mouse.move(head.x-40,y,{steps:4})
    await page.mouse.up()
    await expect(btn('Pauza')).toBeVisible()
    await expect.poll(()=>engine.evaluate(v=>v.paused)).toBe(false)
    await btn('Pauza').click()
    await setSpeed('1.5')
    await page.reload()
    await expect(speed).toHaveText('x1.5')
    await expect.poll(()=>engine.evaluate(v=>v.playbackRate)).toBe(1.5)
    await expect(page.locator('.pe-save.saved')).toBeVisible({timeout:10000})
    await btn('Nazad na highlights').click()
    await btn('Pogledaj').first().click()
    const modal=page.locator('.pe-modal'), clip=modal.locator('video')
    expect(await clip.evaluate(v=>v.playbackRate)).toBe(1.5)
    await modal.getByRole('button',{name:'Pauza'}).click({timeout:7000})
    await label('Pozicija u sekundama').fill('1,25')
    await label('Pozicija u sekundama').press('Enter')
    await expect.poll(()=>clip.evaluate(v=>v.currentTime)).toBeCloseTo(2.25,1)
    if(process.env.SHOT_DIR)await page.screenshot({path:join(process.env.SHOT_DIR,'modal.png'),animations:'disabled'})
    // Escape closes only the speed menu, then the preview.
    await modal.locator('.pe-speed').click()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(modal).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(modal).toHaveCount(0)
    await step('5 · Objava')
    expect(await page.locator('.pe-render video').first().evaluate(v=>v.playbackRate)).toBe(1.5)
    if(process.env.SHOT_DIR)await page.screenshot({path:join(process.env.SHOT_DIR,'publish.png'),animations:'disabled'})
    await step('2 · Titlovi')
    if(process.env.SHOT_DIR)await page.screenshot({path:join(process.env.SHOT_DIR,'step2.png'),animations:'disabled'})
    expect(await page.locator('.pe-stage video').first().evaluate(v=>v.playbackRate)).toBe(1.5)
    await setSpeed('1')
    await expect.poll(async()=>(await saved()).text).toBe('Čuvaj izvorni snimak.')
    console.log('PASS playback speed in the editor, reel, preview and finished video')
    await step('4 · Highlights i reels')
    await btn('Uredi reels').click()
    await expect(label('Horizontalni kadar')).toBeVisible()
    if(process.env.SHOT_DIR)await label('Zoom').scrollIntoViewIfNeeded()
    if(process.env.SHOT_DIR)await page.screenshot({path:join(process.env.SHOT_DIR,'reel-clip.png'),animations:'disabled'})
  }
  // The step rail leaves the reel editor and returns to the project steps.
  await btn('5 · Objava').click()
  await expect(page.getByRole('region', { name: 'Reels editor' })).toHaveCount(0)
  await expect(page.locator('.pe-reels')).toBeVisible()
  if (desktop && process.env.PUBLISH_CASES) {
    const item=page.locator('.pe-render').first()
    const video=item.locator('video')
    await video.evaluate(v=>v.play())
    await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(0)
    await video.evaluate(v=>v.pause())
    await browser.evaluate(({shell})=>{
      globalThis.destinations=[]
      shell.openExternal=async url=>{globalThis.destinations.push(url)}
    })
    await page.evaluate(()=>{
      Object.defineProperty(navigator.clipboard,'writeText',{value:async text=>{window.qaText=text}})
    })
    for(const platform of ['Instagram','Facebook','TikTok','YouTube']){
      const option=item.getByRole('button',{name:platform,exact:true})
      await option.click()
      await expect(option).toHaveAttribute('aria-pressed','true')
      await expect(item.locator('pre')).not.toBeEmpty()
      const expected=await item.locator('pre').textContent()
      await page.evaluate(()=>{window.qaText=null})
      await item.getByRole('button',{name:'Kopiraj tekst'}).click()
      await expect.poll(()=>page.evaluate(()=>window.qaText)).toBe(expected)
      const link=item.locator('.pe-post a')
      const url=await link.getAttribute('href')
      await link.click()
      await expect.poll(()=>browser.evaluate(()=>globalThis.destinations.at(-1))).toBe(url)
      await option.click()
      await expect(item.locator('.pe-post')).toHaveCount(0)
    }
    expect(await browser.evaluate(()=>globalThis.destinations.length)).toBe(4)
    await page.locator('.pe-reels .pe-icon').first().click()
    await expect(page.getByRole('region',{name:'Reels editor'})).toBeVisible()
    console.log('PASS video playback intercepted links and edit')
    await btn('Nazad na highlights').click()
    await expect(page.locator('.pe-hcard').first()).toBeVisible()
    await expect(page.locator('.cs-timeline')).toHaveCount(0)
    await btn('5 · Objava').click()
    await page.locator('.pe-cblock').first().dblclick()
    await expect(btn('Nazad na highlights')).toBeVisible()
    await btn('Zatvori panel').click()
    await expect(page.locator('.pe-panel')).toHaveCount(0)
    await page.getByTitle('Intro, outro i overlay iz biblioteke').click()
    await expect(page.getByRole('tab',{name:'Outro'})).toBeVisible()
    console.log('PASS gallery without timeline, step 5 double click panel and library')
    await page.locator('.cs-tools').getByRole('button',{name:'Naslov'}).click()
    const titleLayer=page.locator('.pe-lblock.selected')
    await expect(titleLayer).toHaveCount(1)
    for(const [node,offset,prop] of [[titleLayer.locator('.h.l'),15,'left'],[titleLayer.locator('.h.r'),-15,'width'],[titleLayer,-8,'left']]){
      const read=()=>titleLayer.evaluate((el,k)=>el.style[k],prop)
      await node.evaluate(el=>el.scrollIntoView({block:'center',inline:'center',behavior:'instant'}))
      await expect(node).toBeInViewport()
      console.log('layer handle',prop,offset,await node.boundingBox())
      const before=await read()
      await dragX(node,offset)
      await expect.poll(read).not.toBe(before)
    }
    await page.keyboard.press('Delete')
    await expect(page.locator('.pe-lblock.t-title')).toHaveCount(0)
    console.log('PASS layer handles move and keyboard delete')
    await btn('Nazad na highlights').click()
    if(await btn('Označi raspon').count())await btn('Označi raspon').click()
    await setTime('Do',0,2)
    await btn('Napravi reels od raspona').click()
    await expect(label('Kraj reelsa (s)')).toHaveValue('2')
    const exportRequest = page.waitForRequest(r=>r.url().endsWith('/render') && r.method()==='POST')
    await btn('Generiši reels').click()
    expect((await exportRequest).postDataJSON().quality).toBe(process.env.AMF_CASE ? 'optimized' : 'high')
    await expect(page.locator('.pe-reels li')).toHaveCount(2)
    await expect(page.locator('.pe-render')).toHaveCount(3,{timeout:90000})
    await btn('Generiši sve (2)').click()
    await expect(page.locator('.pe-render')).toHaveCount(5,{timeout:120000})
    if(process.env.AMF_CASE){
      await expect(page.locator('.pe-render').filter({hasText:'Optimizovano'})).toHaveCount(3)
      await expect(page.locator('.pe-render').filter({hasText:'AMD AMF'})).toHaveCount(5)
      await setEncoder('cpu')
      console.log('PASS AMF persisted through reload, direct reel and batch')
    }
    console.log('PASS manual reel single and batch render')
    execFileSync(py,['-c',`from studio import db
import sys
with db.tx(True) as c:
 import time
 c.execute("INSERT INTO jobs(id,project,kind,args,status,created,log) VALUES(?,?,?,?,?,?,?)", (db.uid(),sys.argv[1],"review","{}","done",time.time(),"[reasoning] **Probni zapis** Provjera prikaza"))
 db.put(c,sys.argv[1],"revision",dict(id="r3",segment=1,start=0,end=3,original="Čuvaj izvorni snimak.",proposed="Sačuvaj izvorni snimak.",reason="Test"))
 for i in range(3):
  db.put(c,sys.argv[1],"suggestion",dict(id="extra-"+str(i),title="Dodatni "+str(i),start=i,end=i+3,duration=3,reason="Test",description="Opis",category="Test",relevance_score=75+i))`,pid],{env})
    await page.reload()
    await step('3 · AI dorada')
    const feed=page.locator('.pe-thought')
    await feed.locator('button').click({timeout:8000})
    await expect(feed.locator('p')).toHaveText('Provjera prikaza')
    await feed.locator('button').click()
    await expect(feed.locator('p')).toHaveCount(0)
    await page.locator('.pe-proposals .pe-ok').click()
    await expect(page.locator('.pe-proposals')).toHaveCount(0)
    await step('2 · Titlovi')
    await expect(label('Tekst titla 1')).toHaveValue('Sačuvaj izvorni snimak.')
    console.log('PASS synthetic job details and single approval')
    await step('4 · Highlights i reels')
    const added=page.locator('.pe-hcard').filter({hasText:'Dodatni 0'})
    await added.getByRole('button',{name:'Napravi reels',exact:true}).click()
    await expect(label('Naziv reelsa')).toHaveValue('Dodatni 0')
    const stageArea=page.locator('.pe-reel-stage')
    const caption=stageArea.locator('.cs-caption')
    await expect(caption).toBeVisible()
    const y=()=>caption.evaluate(el=>parseFloat(el.style.top))
    const initial=await y()
    const area=await caption.boundingBox()
    await page.mouse.move(area.x+area.width/2,area.y+area.height/2)
    await page.mouse.down()
    await page.mouse.move(area.x+area.width/2,area.y+area.height/2-24,{steps:6})
    await page.mouse.up()
    await expect(caption).toHaveClass(/selected/)
    await expect.poll(y).toBeLessThan(initial-12)
    await btn('Poništi').first().click()
    await expect.poll(y).toBeCloseTo(initial,0)
    console.log('PASS reel caption select move and undo')
    await page.route('**/overlay',route=>route.fulfill({status:200,contentType:'image/png',body:'invalid'}),{times:1})
    const addTitle=page.locator('.cs-tools').getByRole('button',{name:'Naslov'})
    await addTitle.click()
    await expect(stageArea.getByRole('alert')).toContainText('Pregled layera nije dostupan')
    await btn('Poništi').first().click()
    await expect(stageArea.getByRole('alert')).toHaveCount(0)
    await addTitle.click()
    await expect.poll(()=>stageArea.locator('img.overlay').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0)
    console.log('PASS reel overlay failure and recovery')
    await btn('Nazad na highlights').click()
    await btn('Odaberi').click()
    for(const index of [1,2])await label('Odaberi Dodatni '+index).check()
    await btn('Napravi reelse').click()
    await expect(btn('Nazad na highlights')).toBeVisible()
    await btn('Nazad na highlights').click()
    await expect(page.locator('.pe-hcard').filter({hasText:'Dodatni'}).locator('.pe-made')).toHaveCount(3)
    console.log('PASS single and batch gallery creation')
    execFileSync(py,['-c',`from studio import db
import sys
pid=sys.argv[1]
with db.tx(True) as c:
 clip=next(x for x in db.entries(pid,"clip",c) if x.get("social",{}).get("studio"))
 db.put(c,pid,"clip",dict(clip,width=800,height=600))
 db.put(c,pid,"preferences",dict(id="ai",model="qa-retired",effort=None))`,pid],{env})
    await page.reload()
    await step('3 · AI dorada')
    await expect(label('Codex model')).toHaveValue('qa-retired')
    await expect(label('Codex model').locator('option:checked')).toContainText('nije u katalogu')
    await step('Postavke titlova')
    await page.getByRole('tab',{name:'Video'}).click()
    await expect(page.getByRole('combobox',{name:/^Format/})).toHaveValue('custom')
    await expect(page.getByRole('combobox',{name:/^Format/}).locator('option:checked')).toHaveText('800×600')
    console.log('PASS restored custom dimensions and absent catalog option')
  }
  await page.setViewportSize({ width: 1920, height: 1080 })
  if (errors.length) throw Error(errors.join('\n'))
  console.log(
    'PASS interactive crop pixels, overlay drag, timed playback, persistence, 1080×1920 preview & final MP4, decoded frame matches preview',
  )
} catch (error) {
  console.error('FAIL', error?.message ?? error)
  if (activePage)
    console.error(
      await activePage
        .locator('body')
        .innerText()
        .catch(() => ''),
    )
  throw error
} finally {
  await browser?.close()
  if (!process.env.DESKTOP && server.exitCode === null) {
    const exited = once(server, 'exit')
    // The venv python.exe is a launcher: end the whole tree (real interpreter, ffmpeg) so
    // no child keeps a handle on the test storage.
    if (process.platform === 'win32')
      try {
        execFileSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' })
      } catch {
        server.kill()
      }
    else server.kill()
    await exited
  }
  if (
    dirname(resolve(scratch)) !== resolve(tmpdir()) ||
    !basename(scratch).startsWith('reels-browser-')
  )
    throw Error('Neispravan testni direktorij')
  // Windows releases the stopped server's file handles a moment later, and Node's own
  // rmSync retries do not cover that, so retry explicitly.
  for (let attempt = 1; ; attempt++)
    try {
      rmSync(scratch, { recursive: true, force: true })
      break
    } catch (error) {
      if (attempt >= 40 || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error
      await new Promise((r) => setTimeout(r, 500))
    }
}
