// Local HF-compatible fixture. No external download, writable shared cache or provider tokens.
import { expect } from '@playwright/test'
import { launch } from './desktop.mjs'
import { createServer } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, existsSync, statSync, mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
const source = join(
  process.env.LOCALAPPDATA,
  'ReelsStudioAI',
  'models',
  'medium',
)
const digest = async (path) => {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}
const siblings = []
for (const name of [
  'config.json',
  'tokenizer.json',
  'vocabulary.txt',
  'model.bin',
]) {
  const file = join(source, name),
    size = statSync(file).size
  const sha256 = await digest(file)
  siblings.push({
    rfilename: name,
    size,
    blobId: sha256.slice(0, 40),
    lfs: { sha256, size, pointerSize: 128 },
  })
}
const scratch = mkdtempSync(join(tmpdir(), 'reels-loopback-'))
const data = join(scratch, 'data'),
  target = join(data, 'models', 'medium')
const prefix = '/' + randomBytes(24).toString('hex'),
  id = 'Systran/faster-whisper-medium',
  sha = 'a'.repeat(40)
let corrupt = true,
  sentBad = false,
  sentGood = false
const server = createServer((req, res) => {
  const path = req.url.split('?')[0]
  if (req.headers.authorization || !['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(403).end()
    return
  }
  if (path === prefix + '/api/models/' + id) {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        id,
        sha,
        siblings,
        private: false,
        downloads: 0,
        likes: 0,
        tags: [],
      }),
    )
    return
  }
  const entry = siblings.find(
    (s) => path === prefix + '/' + id + '/resolve/' + sha + '/' + s.rfilename,
  )
  if (!entry) {
    console.error('Unexpected local request', path.slice(prefix.length))
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, {
    'Content-Length': entry.size,
    ETag: '"' + entry.lfs.sha256 + '"',
    'X-Repo-Commit': sha,
  })
  if (req.method === 'HEAD') return res.end()
  const input = createReadStream(join(source, entry.rfilename))
  res.on('close', () => input.destroy())
  if (entry.rfilename === 'model.bin') {
    if (corrupt)
      input.once('data', (block) => {
        block[0] ^= 1
      })
    const bad = corrupt
    res.on('finish', () => {
      if (bad) sentBad = true
      else sentGood = true
    })
  }
  input.pipe(res)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const env = {
  ...process.env,
  REELS_STORAGE: data,
  REELS_MODEL_LIBRARY: join(scratch, 'empty'),
  HF_HOME: join(scratch, 'hf'),
  HF_ENDPOINT: 'http://127.0.0.1:' + server.address().port + prefix,
  HF_HUB_CACHE: join(scratch, 'hub'),
  HF_HUB_DISABLE_XET: '1',
  HF_HUB_DISABLE_TELEMETRY: '1',
  HF_HUB_DISABLE_IMPLICIT_TOKEN: '1',
  NO_PROXY: '127.0.0.1,localhost',
  HTTPS_PROXY: 'http://127.0.0.1:1',
  HTTP_PROXY: 'http://127.0.0.1:1',
}
for (const key of ['HF_TOKEN', 'HUGGING_FACE_HUB_TOKEN', 'HF_HUB_OFFLINE'])
  delete env[key]
let app, page, errors
const btn = (name) => page.getByRole('button', { name, exact: true })
const row = () =>
  page.locator('.set-row').filter({ hasText: 'Faster-Whisper Medium' })
const jobs = () =>
  page.evaluate(async () =>
    (await (await fetch('/api/jobs?all=true')).json()).filter(
      (j) => j.kind === 'download',
    ),
  )
async function boot() {
  ;({ app, page, errors } = await launch(repo, scratch, env))
  await btn('Postavke').click()
  await btn('Modeli').click()
  await row().waitFor({ timeout: 60000 })
}
async function close() {
  if (!app) return
  await app.close()
  app = null
  expect(errors).toEqual([])
}
try {
  await boot()
  const start = row().getByRole('button', { name: 'Preuzmi model' })
  page.once('dialog', (d) => d.dismiss())
  await start.click()
  expect(await jobs()).toHaveLength(0)
  page.once('dialog', (d) => d.accept())
  await start.click()
  await btn('Poslovi').click()
  await expect
    .poll(async () => (await jobs())[0]?.status, { timeout: 90000 })
    .toBe('error')
  expect(sentBad).toBe(true)
  const failed = (await jobs())[0]
  await expect(page.locator('.job-error')).toContainText(
    'Preuzimanje ili provjera modela nije uspjela.',
  )
  await expect
    .poll(() => existsSync(join(data, '.work', failed.id)))
    .toBe(false)
  expect(existsSync(target)).toBe(false)
  console.log(
    'PASS rejected single-bit corruption on loopback, error shown and no model published',
  )
  corrupt = false
  await btn('Pokušaj ponovo').click()
  await expect.poll(async () => (await jobs()).length).toBe(2)
  await expect
    .poll(async () => (await jobs())[0].status, { timeout: 90000 })
    .toBe('done')
  expect(sentGood).toBe(true)
  expect(await jobs()).toHaveLength(2)
  for (const item of siblings)
    expect(await digest(join(target, item.rfilename))).toBe(item.lfs.sha256)
  console.log(
    'PASS loopback retry and verified local copy',
    siblings.at(-1).size,
  )
  await close()
  server.close()
  env.HF_HUB_OFFLINE = '1'
  const result = await promisify(execFile)(
    process.execPath,
    [join(repo, 'apps/web/tests/asr-desktop.mjs')],
    {
      env: { ...env, REELS_MODEL_LIBRARY: join(data, 'models') },
      timeout: 360000,
    },
  )
  expect(result.stdout).toContain('PASS full and range')
  console.log(result.stdout)
  await boot()
  const remove = row().getByRole('button', { name: 'Ukloni model' })
  page.once('dialog', (d) => d.dismiss())
  await remove.click()
  expect(existsSync(target)).toBe(true)
  page.once('dialog', (d) => d.accept())
  await remove.click()
  await expect.poll(() => existsSync(target)).toBe(false)
  await expect(
    row().getByRole('button', { name: 'Preuzmi model' }),
  ).toBeEnabled()
  await close()
  for (const item of siblings)
    expect(await digest(join(source, item.rfilename))).toBe(item.lfs.sha256)
  console.log('PASS offline reuse and removal of loopback copy only')
} finally {
  if (server.listening) server.close()
  await close()
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 20,
    retryDelay: 500,
  })
}
