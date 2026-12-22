// Explicit one-run consent only. No shared profile, hub, temp or model storage.
import { expect } from '@playwright/test'
import { launch } from './desktop.mjs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { mkdtempSync, existsSync, statSync, mkdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
if (process.env.REELS_TEST_MEDIUM !== 'download-isolated-medium')
  throw Error('Requires approval for Medium download')
const repo = fileURLToPath(new URL('../../../', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'reels-medium-'))
const data = join(scratch, 'data'),
  temp = join(scratch, 'temp')
mkdirSync(temp)
const env = {
  ...process.env,
  TMP: temp,
  TEMP: temp,
  REELS_STORAGE: data,
  REELS_MODEL_LIBRARY: join(scratch, 'empty'),
  HF_HOME: join(scratch, 'hf'),
  HF_HUB_CACHE: join(scratch, 'hub'),
  HF_HUB_DISABLE_IMPLICIT_TOKEN: '1',
  HF_HUB_DISABLE_TELEMETRY: '1',
  HF_HUB_DISABLE_XET: '1',
}
for (const key of [
  'HF_TOKEN',
  'HF_HUB_OFFLINE',
  'HF_ENDPOINT',
  'HUGGING_FACE_HUB_TOKEN',
])
  delete env[key]
let app, page, errors
const btn = (name) => page.getByRole('button', { name, exact: true })
const row = () =>
  page.locator('.set-row').filter({ hasText: 'Faster-Whisper Medium' })
const model = join(data, 'models', 'medium', 'model.bin')
async function boot() {
  ;({ app, page, errors } = await launch(repo, scratch, env))
  await btn('Postavke').click()
  await btn('Modeli').click()
  await row().waitFor({ timeout: 60000 })
}
async function close() {
  if (!app) return
  const t = setTimeout(() => app.process().kill('SIGKILL'), 12000)
  try {
    await app.close()
  } finally {
    clearTimeout(t)
    app = null
  }
}
try {
  await boot()
  const start = row().getByRole('button', { name: 'Preuzmi model' })
  const jobs = () =>
    page.evaluate(async () =>
      (await (await fetch('/api/jobs?all=true')).json()).filter(
        (j) => j.kind === 'download',
      ),
    )
  page.once('dialog', (d) => d.dismiss())
  await start.click()
  expect(await jobs()).toHaveLength(0)
  page.once('dialog', (d) => d.accept())
  await start.click()
  await btn('Poslovi').click()
  await expect.poll(async () => (await jobs())[0]?.status).toBe('running')
  await page.waitForTimeout(2300)
  console.log('started', (await jobs())[0].log)
  await btn('Prekini posao').click({ timeout: 8000 })
  await expect.poll(async () => (await jobs())[0].status).toBe('cancelled')
  expect(existsSync(model)).toBe(false)
  console.log('PASS cancel Medium')
  await btn('Pokušaj ponovo').click()
  await expect.poll(async () => (await jobs()).length).toBe(2)
  for (let i = 0; i < 300; i++) {
    const job = (await jobs()).find((j) => j.status !== 'cancelled')
    if (i % 5 === 0 || job.status === 'error')
      console.log(job.status, job.log?.slice(-160))
    if (job.status === 'done' || job.status === 'error') {
      expect(job.status).toBe('done')
      break
    }
    await page.waitForTimeout(2000)
  }
  expect(statSync(model).size).toBeGreaterThan(1e9)
  expect(await jobs()).toHaveLength(2)
  expect(errors).toEqual([])
  console.log('PASS retry Medium', statSync(model).size)
  await close()
  env.HF_HUB_OFFLINE = '1'
  const result = await promisify(execFile)(
    process.execPath,
    [join(repo, 'apps/web/tests/asr-desktop.mjs')],
    {
      env: { ...env, REELS_MODEL_LIBRARY: join(data, 'models') },
      timeout: 360000,
    },
  )
  console.log(result.stdout)
  await boot()
  const remove = row().getByRole('button', { name: 'Ukloni model' })
  page.once('dialog', (d) => d.dismiss())
  await remove.click()
  expect(existsSync(model)).toBe(true)
  page.once('dialog', (d) => d.accept())
  await remove.click()
  await expect.poll(() => existsSync(model)).toBe(false)
  await expect(
    row().getByRole('button', { name: 'Preuzmi model' }),
  ).toBeEnabled()
  expect(errors).toEqual([])
  console.log('PASS offline reuse and removal')
} finally {
  await close()
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 30,
    retryDelay: 500,
  })
}
