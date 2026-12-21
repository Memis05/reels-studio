// Forced Electron scale and simulated display removal, never changes OS settings.
import { expect } from '@playwright/test'
import { launch } from './desktop.mjs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
for (const scale of [1, 1.25, 1.5, 2]) {
  const scratch = mkdtempSync(join(tmpdir(), 'reels-scale-'))
  const env = {
    ...process.env,
    REELS_STORAGE: join(scratch, 'data'),
    HF_HUB_OFFLINE: '1',
  }
  mkdirSync(join(scratch, 'profile'))
  const outside = { x: -8000, y: 5000, width: 1280, height: 720 }
  writeFileSync(
    join(scratch, 'profile', 'window.json'),
    JSON.stringify({ bounds: outside }),
  )
  const file = join(scratch, 'Mjerilo.mp4')
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=640x360:r=25',
    '-t',
    '8',
    '-c:v',
    'libx264',
    file,
  ])
  const { app, page, errors } = await launch(repo, scratch, env, scale)
  const pid = await app.evaluate(() => process.pid)
  let diagnostics = ''
  app.process().stderr.on('data', (chunk) => {
    diagnostics += chunk.toString()
  })
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const bounds = () =>
    app.evaluate(({ BrowserWindow, screen }) => {
      const w = BrowserWindow.getAllWindows()[0]
      const a = screen.getPrimaryDisplay().workArea,
        b = w.getBounds()
      return {
        area: a,
        bounds: b,
        content: w.getContentBounds(),
        hwnd: w.getNativeWindowHandle().readUInt32LE(0),
        inside:
          b.x >= a.x - 1 &&
          b.y >= a.y - 1 &&
          b.x + b.width <= a.x + a.width + 1 &&
          b.y + b.height <= a.y + a.height + 1,
      }
    })
  try {
    const initial = await bounds()
    console.log('scale', scale, 'startup', initial)
    const c = initial.content,
      a = initial.area
    expect(c.x).toBeGreaterThanOrEqual(a.x)
    expect(c.y).toBeGreaterThanOrEqual(a.y)
    expect(c.x + c.width).toBeLessThanOrEqual(a.x + a.width)
    expect(c.y + c.height).toBeLessThanOrEqual(a.y + a.height)
    const verifyFrame = (info) => {
      const frame = JSON.parse(
        execFileSync(join(repo, '.venv/Scripts/python.exe'), [
          '-c',
          `
from ctypes import windll,byref,sizeof
from ctypes.wintypes import HWND,RECT
import json,sys
windll.user32.SetProcessDPIAware()
area=RECT()
assert windll.user32.SystemParametersInfoW(48,0,byref(area),0)
frame=RECT()
assert windll.dwmapi.DwmGetWindowAttribute(HWND(int(sys.argv[1])),9,byref(frame),sizeof(frame))==0
print(json.dumps([[v.left,v.top,v.right,v.bottom] for v in [area,frame]]))
`,
          String(info.hwnd),
        ]),
      )
      console.log('physical work area and DWM frame', frame)
      const [area, visible] = frame
      expect(visible[0]).toBeGreaterThanOrEqual(area[0] - 1)
      expect(visible[1]).toBeGreaterThanOrEqual(area[1] - 1)
      expect(visible[2]).toBeLessThanOrEqual(area[2] + 1)
      expect(visible[3]).toBeLessThanOrEqual(area[3] + 1)
    }
    verifyFrame(initial)
    expect(await page.evaluate(() => devicePixelRatio)).toBeCloseTo(scale, 2)
    await app.evaluate(({ BrowserWindow, screen }, outside) => {
      BrowserWindow.getAllWindows()[0].setBounds(outside)
      screen.emit('display-removed', {}, { id: -1 })
    }, outside)
    await page.waitForTimeout(300)
    verifyFrame(await bounds())
    await page.locator('input[type=file]').setInputFiles(file)
    await btn('Kreiraj projekat').click()
    await page.locator('.pe').waitFor()
    const video = page.locator('video').first()
    await expect
      .poll(() => video.evaluate((v) => v.readyState), { timeout: 15000 })
      .toBeGreaterThan(1)
    for (const width of [1100, 1250]) {
      await app.evaluate(
        ({ BrowserWindow }, width) =>
          BrowserWindow.getAllWindows()[0].setContentSize(width, 620),
        width,
      )
      await expect
        .poll(() => page.evaluate(() => innerWidth))
        .toBeCloseTo(width, -1)
      await page.waitForTimeout(300)
      const viewport = await page.evaluate(() => [
        innerWidth,
        innerHeight,
        document.documentElement.scrollWidth - innerWidth,
      ])
      expect(viewport[2]).toBe(0)
      const timeline = page.locator('.cs-scroll')
      const bar = await page.locator('.cs-ruler').boundingBox()
      const sc = await timeline.boundingBox()
      const before = await video.evaluate((v) => v.currentTime)
      const delta = width === 1100 ? 2 : -1
      await page.mouse.click(
        sc.x + sc.width / 2 + ((sc.width - 24) * delta) / 8,
        bar.y + bar.height / 2,
      )
      await expect
        .poll(() => video.evaluate((v) => v.currentTime))
        .toBeCloseTo(before + delta, 1)
      await expect(btn('Download')).toBeInViewport()
      await btn('Download').click()
      await expect(btn('Renderuj video')).toBeVisible()
      await btn('Renderuj video').scrollIntoViewIfNeeded()
      await expect(btn('Renderuj video')).toBeInViewport()
      await btn('Download').click()
      console.log(
        'PASS resize seek and export panel',
        scale,
        viewport,
        await video.evaluate((v) => v.currentTime),
      )
    }
    await btn('Nazad na projekte').click()
    await expect(btn('Kreiraj projekat')).toBeVisible()
    await expect(page.locator('.pe')).toHaveCount(0)
    await page.evaluate(async () => {
      await Promise.all([...document.images].map((img) => img.decode()))
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      )
    })
    expect(errors).toEqual([])
    console.log('PASS simulated scale and display restoration', scale)
  } finally {
    const timer = setTimeout(() => process.kill(pid, 'SIGKILL'), 12000)
    try {
      await app.close()
    } finally {
      clearTimeout(timer)
    }
    await rm(scratch, {
      recursive: true,
      force: true,
      maxRetries: 20,
      retryDelay: 400,
    })
  }
  expect(diagnostics).not.toMatch(/ERROR:|Error:|Traceback/)
  expect(errors).toEqual([])
}
