// UI-only contract tests. Never start a provider CLI or grant real account access.
import { expect } from '@playwright/test'
import { launch } from './desktop.mjs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'reels-provider-'))
const env = {
  ...process.env,
  REELS_STORAGE: join(scratch, 'data'),
  CODEX_HOME: join(scratch, 'empty'),
  HF_HUB_OFFLINE: '1',
}
for (const k of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN'])
  delete env[k]
const file = join(scratch, 'Video.mp4')
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=s=320x180:r=25',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=300',
  '-t',
  '8',
  '-c:v',
  'libx264',
  '-c:a',
  'aac',
  file,
])
const { page, app, errors } = await launch(repo, scratch, env)
const pid = await app.evaluate(() => process.pid)
const btn = (name) => page.getByRole('button', { name, exact: true })
const loginURL = 'https://auth.openai.com/qa-simulated'
const mutations = []
let pending = false,
  logged = false
try {
  await app.evaluate(({ shell }) => {
    globalThis.qaLinks = []
    shell.openExternal = async (url) => {
      globalThis.qaLinks.push(url)
    }
  })
  // Catch requests before they reach even the local Python server.
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const reply = (json) => route.fulfill({ json })
    if (req.method() === 'POST' && /\/(review|analysis)$/.test(path)) {
      mutations.push([path, req.postDataJSON()])
      return reply({ id: 'intercepted' })
    }
    if (!path.startsWith('/api/codex')) return route.continue()
    if (req.method() === 'POST') {
      mutations.push([path, req.postData()])
      if (path === '/api/codex/login') pending = true
      if (path === '/api/codex/logout') logged = false
    }
    if (path === '/api/codex/models') return reply({ models: [] })
    if (path === '/api/codex/login')
      return reply({ pending, url: pending ? loginURL : null })
    return reply({
      installed: true,
      logged_in: logged,
      message: logged ? 'QA prijava' : 'QA odjava',
    })
  })
  await btn('Postavke').click()
  await btn('AI nalog').click()
  await btn('Prijavi se').click()
  await expect(btn('Čeka prijavu…')).toBeDisabled()
  await page.getByRole('link', { name: 'Otvori prijavu' }).click()
  await expect
    .poll(() => app.evaluate(() => globalThis.qaLinks))
    .toEqual([loginURL])
  expect(mutations).toEqual([['/api/codex/login', null]])
  console.log(
    'PASS simulated login pending and single external URL intercepted',
  )
  logged = true
  pending = false
  await expect(btn('Odjavi se')).toBeVisible({ timeout: 12000 })
  page.once('dialog', (d) => d.dismiss())
  await btn('Odjavi se').click()
  expect(mutations).toHaveLength(1)
  page.once('dialog', (d) => d.accept())
  await btn('Odjavi se').click()
  await expect(btn('Prijavi se')).toBeEnabled()
  expect(mutations.slice(1)).toEqual([['/api/codex/logout', null]])
  console.log('PASS simulated logout decline and accept')
  logged = true
  await btn('Nazad na početnu').first().click()
  await page.reload()
  await page.locator('input[type=file]').setInputFiles(file)
  await btn('Kreiraj projekat').click()
  await page.locator('.pe').waitFor()
  const project = new URL(page.url()).hash.slice(1)
  await btn('Postavke titlova').click()
  await page.getByRole('tab', { name: 'SRT' }).click()
  await page
    .getByLabel('Uvezi SRT')
    .setInputFiles(join(repo, 'apps/api/tests/fixtures/editing-example.srt'))
  await expect(page.locator('.cs-block')).toHaveCount(3)
  for (const [step, label, action, path, payload] of [
    [
      '3 · AI dorada',
      /Pristajem da se tekst/,
      'Pošalji na AI doradu',
      'review',
      { consent: true, ids: null },
    ],
    [
      '4 · Highlights i reels',
      /Odobravam slanje/,
      'Predloži highlights',
      'analysis',
      { consent: true, minimum: 30, maximum: 60 },
    ],
  ]) {
    await btn(step).click()
    const checkbox = page.getByRole('checkbox', { name: label })
    const send = btn(action)
    const count = mutations.length
    await expect(checkbox).not.toBeChecked()
    await expect(send).toBeDisabled()
    await checkbox.check()
    await expect(send).toBeEnabled()
    await checkbox.press('Space')
    await expect(send).toBeDisabled()
    await send.click({ force: true })
    await checkbox.check()
    await expect(send).toBeEnabled()
    expect(mutations).toHaveLength(count)
    await send.click()
    await expect
      .poll(() => mutations.slice(count))
      .toEqual([['/api/projects/' + project + '/' + path, payload]])
    await expect(page.locator('.notice')).toContainText(/je pokrenut/)
    await btn('Zatvori obavijest').click()
    console.log(
      'PASS simulated consent toggle disabled and single request',
      path,
    )
  }
  await btn('Nazad na projekte').click()
  await expect(btn('Kreiraj projekat')).toBeVisible()
  expect(mutations).toHaveLength(4)
  expect(
    await page.evaluate(async () =>
      (await (await fetch('/api/jobs?all=true')).json()).filter((j) =>
        ['analysis', 'review'].includes(j.kind),
      ),
    ),
  ).toEqual([])
  expect(errors).toEqual([])
  console.log('PASS no provider jobs')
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
