import { expect } from '@playwright/test'
import { launch } from './desktop.mjs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'reels-worker-'))
const file = join(scratch, 'Samo čitanje.mp4')
const storage = join(scratch, 'data')
const python = join(repo, '.venv/Scripts/python.exe')
const run = (cmd, args) =>
  execFileSync(cmd, args, { windowsHide: true, maxBuffer: 8000000 })
const ff = (args) => run('ffmpeg', ['-v', 'error', '-xerror', ...args])
const markers = [1, 15, 28]
const cycles = Number(process.env.RENDER_CYCLES || 3)
if (!Number.isInteger(cycles) || cycles < 3 || cycles > 30)
  throw Error('Expected 3 to 30 render cycles')
const pulses = markers
  .map((t) => 'between(t,' + t + ',' + (t + 0.2) + ')')
  .join('+')
let app, mainPid
try {
  ff([
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=1920x1080:r=25',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000',
    '-vf',
    "drawbox=color=white:t=fill:enable='" + pulses + "'",
    '-af',
    "volume=eval=frame:volume='" + pulses + "'",
    '-t',
    '30',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-c:a',
    'aac',
    file,
  ])
  chmodSync(file, 0o444)
  const original = readFileSync(file)
  const session = await launch(repo, scratch, {
    ...process.env,
    REELS_STORAGE: storage,
    HF_HUB_OFFLINE: '1',
  })
  app = session.app
  const { page, errors } = session
  const pid = await app.evaluate(() => process.pid)
  mainPid = pid
  const btn = (name) => page.getByRole('button', { name, exact: true })
  {
    await btn('Postavke').click()
    await btn('Sistem').click()
    const encoder=page.getByLabel('Video enkoder',{exact:true})
    await expect(encoder).toBeEnabled({timeout:60000})
    await expect(encoder).toHaveValue('auto')
    if (process.env.AMF_SYNC) {
      await expect(page.getByText(/Izvoz H.264: AMD AMF/)).toBeVisible({timeout:60000})
    } else {
      await encoder.selectOption('cpu')
      await expect(encoder).toHaveValue('cpu')
      await expect(page.getByText(/Izvoz H.264: CPU/)).toBeVisible({timeout:60000})
    }
    await btn('Nazad na početnu').first().click()
  }
  const title = 'Provjera radnika'
  await page.locator('input[type=file]').setInputFiles(file)
  await page.getByLabel('Naziv projekta').fill(title)
  await btn('Kreiraj projekat').click()
  await page.locator('.pe').waitFor({ timeout: 60000 })
  const id = new URL(page.url()).hash.slice(1)
  const dir = join(storage, 'projects', id)
  const api = (url) =>
    page.evaluate(async (url) => (await fetch('/api/' + url)).json(), url)
  const jobs = async () =>
    (await api('jobs?pid=' + id)).filter((j) => j.kind === 'render')
  const detail = () => api('projects/' + id)
  expect(
    readFileSync(join(dir, (await detail()).media.file)).equals(original),
  ).toBe(true)
  console.log('PASS read-only 1080p import', original.length)
  await btn('Postavke titlova').click()
  await page.getByRole('tab', { name: 'SRT' }).click()
  await page.getByLabel('Uvezi SRT').setInputFiles({
    name: 'test.srt',
    mimeType: 'text/plain',
    buffer: Buffer.from('1\n00:00:03,000 --> 00:00:06,000\nPrvi\n'),
  })
  await expect(page.locator('.cs-block')).toHaveCount(1)
  const profiles = ['optimized','high','standard','preview']
  let rendered = 0
  const render = async () => {
    await btn('Download').click()
    if (process.env.AMF_SYNC) {
      const select = page.locator('.cs-style select')
      const profile = profiles[rendered++ % profiles.length]
      if (rendered === 1) await expect(select).toHaveValue('optimized')
      else await select.selectOption(profile)
    }
    await btn('Renderuj video').click()
  }
  await render()
  await expect.poll(async () => (await jobs())[0]?.status).toBe('running')
  const job = (await jobs())[0].id
  // Target only a worker under this test's Electron PID and matching the exact temporary job ID.
  console.log(
    run(python, [
      '-c',
      `
import sys,time,psutil
app=psutil.Process(int(sys.argv[1]))
for _ in range(100):
    for p in app.children(recursive=True):
        try:
            if p.cmdline()[-3:] != ['-m','studio.worker',sys.argv[2]]: continue
            enc=[c for c in p.children(recursive=True) if c.name().lower()=='ffmpeg.exe']
            if not enc: continue
            p.kill()
            p.wait(10)
            assert not psutil.wait_procs(enc,timeout=10)[1], 'orphan encoder'
            print('PASS worker terminated and encoder exited')
            sys.exit()
        except psutil.NoSuchProcess: pass
    time.sleep(.1)
raise RuntimeError('No active render worker')
`,
      String(pid),
      job,
    ]).toString(),
  )
  await expect.poll(async () => (await jobs())[0].status).toBe('error')
  expect((await jobs())[0].log.trim()).toMatch(/Radnik je prekinut\.$/)
  expect((await detail()).export).toHaveLength(0)
  await expect.poll(() => existsSync(join(storage, '.work', job))).toBe(false)
  const exports = join(dir, 'exports')
  if (existsSync(exports)) expect(readdirSync(exports)).toEqual([])
  await btn('Nazad na projekte').click()
  await btn('Postavke').click()
  await btn('Poslovi').click()
  const row = page.locator('.job-error').filter({ hasText: title })
  await expect(row).toContainText('Radnik je prekinut.')
  await row.getByRole('button', { name: 'Pokušaj ponovo' }).click()
  console.log('PASS visible failure, empty exports and retry')
  for (let i = 1; i <= cycles; i++) {
    const start = performance.now()
    await expect
      .poll(async () => (await jobs()).length, { timeout: 15000 })
      .toBe(i + 1)
    const current = (await jobs())[0].id
    await expect
      .poll(async () => (await jobs()).find((j) => j.id === current)?.status, {
        timeout: 120000,
      })
      .toBe('done')
    const project = await detail()
    expect(project.export).toHaveLength(i)
    if (!process.env.AMF_SYNC) expect(project.export.find(e=>e.id===current).encoder).toBe('cpu')
    if (process.env.AMF_SYNC) {
      const item=project.export.find(e=>e.id===current)
      expect(item.encoder).toBe('amf')
      expect(item.quality).toBe(profiles[(i-1)%profiles.length])
      console.log('AMF encoder verified',item.quality)
    }
    const rows = await jobs()
    expect(rows).toHaveLength(i + 1)
    const output = join(exports, rows[0].id + '.mp4')
    expect(readFileSync(join(exports, current + '.srt'), 'utf8')).toContain(
      i === 1 ? 'Prvi' : 'Izmjena ' + (i - 1),
    )
    const info = JSON.parse(
      run('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', output]),
    )
    const video = info.streams.find((s) => s.codec_type === 'video')
    const audio = info.streams.find((s) => s.codec_type === 'audio')
    expect([
      video.width,
      video.height,
      video.avg_frame_rate,
      audio.codec_name,
    ]).toEqual([1920, 1080, '25/1', 'aac'])
    if (process.env.AMF_SYNC) {
      expect(video.codec_name).toBe('h264')
      expect(video.pix_fmt).toBe('yuv420p')
      const profile = profiles[(i - 1) % profiles.length]
      if (profile === 'optimized') expect(rows[0].log).toContain('VBR 5586k')
      if (profile === 'high') expect(rows[0].log).toContain('QP 12')
      console.log('AMF streams', profile, video.bit_rate, audio.bit_rate)
    }
    for (const stream of [video, audio])
      expect(Math.abs(Number(stream.duration) - 30)).toBeLessThan(0.1)
    const pixels = ff([
      '-i',
      output,
      '-vf',
      'crop=100:100,scale=1:1,format=gray',
      '-f',
      'rawvideo',
      '-',
    ])
    const sound = ff([
      '-i',
      output,
      '-ac',
      '1',
      '-ar',
      '8000',
      '-f',
      's16le',
      '-',
    ])
    const offsets = markers.map((t) => {
      const v = pixels.findIndex((x, k) => k >= (t - 0.3) * 25 && x > 245) / 25
      let a = Math.round((t - 0.3) * 8000)
      while (a < sound.length / 2 && Math.abs(sound.readInt16LE(2 * a)) < 1000)
        a++
      expect(Math.abs(v - t)).toBeLessThan(0.06)
      expect(Math.abs(a / 8000 - v)).toBeLessThan(0.05)
      return Math.round((a / 8000 - v) * 1000)
    })
    if (i === 1) await btn('Nazad na početnu').first().click()
    else await btn('Nazad na projekte').click()
    await expect(btn('Kreiraj projekat')).toBeVisible()
    console.log(
      'PASS cycle',
      i,
      'elapsedMs',
      Math.round(performance.now() - start),
      'audioMinusVideoMs',
      offsets,
      'rssMiB',
      run(python, [
        '-c',
        `
import psutil,sys
p=psutil.Process(int(sys.argv[1]))
print(round(sum(q.memory_info().rss for q in [p,*p.children(recursive=True)])/2**20,1))
`,
        String(pid),
      ])
        .toString()
        .trim(),
    )
    expect(errors).toEqual([])
    if (i === cycles) break
    await page
      .getByRole('list', { name: 'Svi projekti' })
      .getByText(title)
      .click()
    const captions = btn('2 · Titlovi')
    if ((await captions.getAttribute('aria-pressed')) !== 'true')
      await captions.click()
    const field = page.getByLabel('Tekst titla 1', { exact: true })
    await expect(field).toHaveValue(i === 1 ? 'Prvi' : 'Izmjena ' + (i - 1))
    await field.fill('Izmjena ' + i)
    await page.keyboard.press('Control+s')
    await expect(page.locator('.notice')).toContainText('Projekat je sačuvan.')
    await render()
  }
  expect(readFileSync(file).equals(original)).toBe(true)
  expect(
    readFileSync(join(dir, (await detail()).media.file)).equals(original),
  ).toBe(true)
  console.log('PASS both originals preserved')
  if (process.env.MEMORY_PROBE) {
    // Separately from the natural RSS measurement, compare reachable state
    // after collection across repeated opens of an unchanged project.
    page.on('requestfailed', req=>{
      if(req.failure()?.errorText!=='net::ERR_ABORTED')
        console.log('Request failure', new URL(req.url()).pathname, req.failure()?.errorText)
    })
    const cdp = await page.context().newCDPSession(page)
    const turns=Number(process.env.REOPEN_COUNT || 30)
    if(!Number.isInteger(turns) || turns<5 || turns>120 || turns%5!==0)
      throw Error('Use a multiple of 5 from 5 to 120 project reopens')
    for (let turn=0;turn<=turns;turn++){
      if(turn){
        await page.getByRole('list',{name:'Svi projekti'}).getByText(title).click()
        await page.locator('.pe').waitFor()
        await expect.poll(()=>page.locator('.pe video').first().evaluate(v=>v.readyState)).toBeGreaterThan(1)
        if(process.env.TEST_RELEASE_MEDIA){
          await page.locator('.pe video').evaluateAll(players=>players.forEach(player=>{
            player.pause()
            player.removeAttribute('src')
            player.load()
          }))
        }
        await btn('Nazad na projekte').click()
        await expect(btn('Kreiraj projekat')).toBeVisible()
      }
      if(turn%5===0){
        await page.waitForTimeout(800)
        await cdp.send('HeapProfiler.collectGarbage')
        const {usedSize}=await cdp.send('Runtime.getHeapUsage')
        const dom=await cdp.send('Memory.getDOMCounters')
        const memory=await app.evaluate(({app})=>app.getAppMetrics().map(p=>[p.type,Math.round(p.memory.workingSetSize/1024)]))
        console.log('MEMORY', JSON.stringify({turn,usedSize,dom,memory}))
        expect(await page.locator('.pe video').count()).toBe(0)
      }
    }
    await page.waitForTimeout(30000)
    await cdp.send('HeapProfiler.collectGarbage')
    console.log('After 30s idle',JSON.stringify({
      heap:await cdp.send('Runtime.getHeapUsage'),
      dom:await cdp.send('Memory.getDOMCounters'),
      memory:await app.evaluate(({app})=>app.getAppMetrics().map(p=>[p.type,Math.round(p.memory.workingSetSize/1024)]))
    }))
    if(process.env.EXTENDED_IDLE){
      for(const seconds of [60,90,120]){
        await page.waitForTimeout(30000)
        const metrics=await app.evaluate(({app})=>app.getAppMetrics().map(p=>[p.type,p.memory]))
        console.log('Idle seconds',seconds,JSON.stringify(metrics))
      }
    }
    await cdp.detach()
    console.log('PASS',turns,'project reopens')
  }
  const tracked = JSON.parse(
    run(python, [
      '-c',
      `
import psutil,json,sys
p=psutil.Process(int(sys.argv[1]))
print(json.dumps([[q.pid,q.create_time()] for q in [p,*p.children(recursive=True)]]))
`,
      String(pid),
    ]),
  )
  await app.close()
  app = null
  expect(errors).toEqual([])
  console.log(
    run(python, [
      '-c',
      `
import psutil,json,sys
tracked=[]
for pid,created in json.loads(sys.argv[1]):
    try:
        p=psutil.Process(pid)
        if p.create_time()==created: tracked.append(p)
    except psutil.NoSuchProcess: pass
assert not psutil.wait_procs(tracked,timeout=10)[1], 'remaining application processes'
print('PASS process shutdown')
`,
      JSON.stringify(tracked),
    ]).toString(),
  )
} finally {
  if (app) {
    const timer = setTimeout(() => {
      if (mainPid && app.process().exitCode === null)
        process.kill(mainPid, 'SIGKILL')
    }, 12000)
    try {
      await app.close()
    } finally {
      clearTimeout(timer)
    }
  }
  if (existsSync(file)) chmodSync(file, 0o600)
  rmSync(scratch, {
    recursive: true,
    force: true,
    maxRetries: 20,
    retryDelay: 400,
  })
}
