// Real Chromium + loopback server. Synthetic media and suggestion fixtures live only in a temporary test store.
import { chromium, expect } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import net from 'node:net'
import {launch,stopServer} from './desktop.mjs'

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
  const label = (name) => page.getByLabel(name, { exact: true })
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
  await btn('Sistem').click()
  await expect(page.getByRole('heading', { name: 'Sistem' })).toBeVisible()
  await btn('Nazad na početnu').first().click()
  await page.getByRole('button', { name: /^Provjera montaže/ }).first().click()
  // New project editor: no subtitles yet, so step 1 (generate) opens first.
  await expect(page.locator('.sb-modules')).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Jezik', exact: true })).toHaveValue('bs')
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
  if(desktop)await browser.evaluate(({session},folder)=>{
    session.defaultSession.once('will-download',(_,item)=>item.setSavePath(folder+'/'+item.getFilename()))
  },scratch)
  const download = desktop?null:page.waitForEvent('download')
  await page.getByRole('link', { name: 'SRT', exact: true }).click()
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
  await btn('Prihvati sve').click()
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
  // Step 4 shows every suggestion as a card instead of the video stage; the panel only generates.
  await expect(page.locator('.pe-stage')).toBeHidden()
  await expect(page.locator('.pe-hcard')).toHaveCount(2)
  await expect(page.locator('.pe-panel .pe-hcard, .pe-panel .pe-highlights')).toHaveCount(0)
  await expect(page.locator('.pe-hblock')).toHaveCount(2)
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
    console.log('PASS reel timing limits formats framing and reset')
  }
  // Extend the reel before the suggestion and shorten its end.
  await label('Početak reelsa (s)').fill('0.5')
  await label('Kraj reelsa (s)').fill('3.5')
  await expect(page.locator('.pe-reel-block')).toContainText('00:03')
  const canvasRGB = () =>
    page.getByLabel('Interaktivni video preview').evaluate((c) => {
      const a = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data
      return [a[0], a[2]]
    })
  // Drag the picture to pan the crop: right half (blue), then left half (red).
  const stage = await page.locator('.pe-reel-stage').boundingBox()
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
  await page.locator('.pe-reels').getByRole('button', { name: 'Generiši' }).click()
  await expect(page.locator('.pe-render video')).toHaveCount(2, { timeout: 90000 })
  await page.locator('.pe-render').first().getByRole('button', { name: 'TikTok' }).click()
  await expect(page.getByRole('link', { name: 'Objavi na TikTok' })).toHaveAttribute('href', /tiktok/)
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
  await btn('Dodaj ReelsPipeline outro').click()
  await expect(page.locator('.pe-bumper')).toHaveText('Outro')
  await expect(page.locator('.pe-save.saved')).toBeVisible({ timeout: 10000 })
  // The step rail leaves the reel editor and returns to the project steps.
  await btn('5 · Objava').click()
  await expect(page.getByRole('region', { name: 'Reels editor' })).toHaveCount(0)
  await expect(page.locator('.pe-reels')).toBeVisible()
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
