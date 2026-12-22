import { _electron, expect } from '@playwright/test'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
export async function saveDownload(app, link, path) {
  await app.evaluate(({session}, target) => {
    globalThis.qaDownloadState = 'waiting'
    session.defaultSession.once('will-download', (_, item) => {
      item.setSavePath(target)
      item.once('done', (_, state) => { globalThis.qaDownloadState = state })
    })
  }, path)
  await link.click()
  await expect.poll(() => app.evaluate(() => globalThis.qaDownloadState), {
    timeout: 30000,
  }).toBe('completed')
}
export async function launch(repo, scratch, env, scale) {
  const packaged = process.env.DESKTOP !== 'dev'
  const executablePath = packaged ? process.env.DESKTOP : undefined
  const args = [
    ...(packaged ? [] : [join(repo, 'apps/web/desktop')]),
    ...(process.env.QA_SRGB ? ['--force-color-profile=srgb'] : []),
    ...(scale ? ['--force-device-scale-factor=' + scale] : []),
    '--user-data-dir=' + join(scratch, 'profile'),
  ]
  const clean = { ...env }
  if (packaged)
    clean.PATH =
      process.platform === 'win32'
        ? process.env.SystemRoot + '\\System32'
        : '/usr/bin:/bin'
  const start = performance.now()
  const app = await _electron.launch({
    executablePath,
    args,
    env: clean,
    chromiumSandbox: true,
    timeout: 45000,
  })
  const errors = []
  app
    .process()
    .stderr.on('data', (data) =>
      console.log(
        'stderr',
        String(data).replaceAll(repo, '[repo]').replaceAll(scratch, '[tmp]'),
      ),
    )
  app.on('window', (page) => {
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
      if (m.type() === 'warning') console.warn(m.text())
    })
    page.on('response', (r) => {
      if (r.status() >= 400)
        errors.push('HTTP ' + r.status() + ' ' + new URL(r.url()).pathname)
    })
    page.on('requestfailed', (r) => {
      if (r.failure()?.errorText !== 'net::ERR_ABORTED')
        errors.push(r.failure()?.errorText)
    })
    page.on('crash', () => errors.push('crash'))
  })
  try {
    const page = await app.firstWindow({ timeout: 40000 })
    await page
      .getByRole('button', { name: 'Postavke', exact: true })
      .waitFor({ timeout: 20000 })
    console.log('desktopLaunchMs', performance.now() - start)
    const state = await app.evaluate(({ BrowserWindow }) => {
      const { nodeIntegration, sandbox, contextIsolation } =
        BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
      return { nodeIntegration, sandbox, contextIsolation }
    })
    expect(state).toEqual({
      nodeIntegration: false,
      sandbox: true,
      contextIsolation: true,
    })
    expect(await page.evaluate(() => typeof window.require)).toBe('undefined')
    expect(
      await page.evaluate(() =>
        window.studioDesktop.updates('status').then((x) => x.configured),
      ),
    ).toBe(false)
    expect((await fetch(new URL('/api/session', page.url()))).status).toBe(403)
    return { app, page, errors }
  } catch (e) {
    await app.close()
    throw e
  }
}
export function stopServer(server) {
  if (server.exitCode !== null) return
  if (process.platform === 'win32')
    execFileSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], {
      stdio: 'ignore',
    })
  else server.kill()
}
export function verifyOutput(storage, id) {
  const dir = join(storage, 'projects', id, 'exports')
  const file = join(
    dir,
    readdirSync(dir).find((x) => x.endsWith('.mp4')),
  )
  const info = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_streams',
      '-of',
      'json',
      file,
    ]),
  )
  const video = info.streams.find((s) => s.codec_type === 'video'),
    audio = info.streams.find((s) => s.codec_type === 'audio')
  console.log(
    'probe',
    video.width,
    video.height,
    video.avg_frame_rate,
    video.duration,
    audio.codec_name,
    audio.duration,
  )
  expect(video.width).toBe(1080)
  expect(video.height).toBe(1920)
  expect(Math.abs(video.duration - audio.duration)).toBeLessThan(0.15)
  expect(audio.codec_name).toBe('aac')
}
