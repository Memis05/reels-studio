// Exercise the real updater and IPC with a throwaway public key and in-memory transport.
import { expect } from '@playwright/test'
import { launch } from './desktop.mjs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'reels-updates-'))
const env = {
  ...process.env,
  REELS_STORAGE: join(scratch, 'data'),
  TEMP: scratch,
  TMP: scratch,
  HF_HUB_OFFLINE: '1',
}
const { app, page, errors } = await launch(repo, scratch, env)
const pid = await app.evaluate(() => process.pid)
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const body = 'not an installer'
let disconnected = false
const server = createServer((req, res) => {
  res.writeHead(200, { 'Content-Length': body.length })
  res.write(body.slice(0, 8))
  res.on('close', () => {
    disconnected = true
  })
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'https://qa.invalid/'
const version = await app.evaluate(({ app }) => app.getVersion())
function signed(v) {
  const m = {
    version: v,
    platform: process.platform,
    arch: process.arch,
    url: base + 'test',
    size: body.length,
    sha256: createHash('sha256').update(body).digest('hex'),
  }
  return {
    ...m,
    signature: sign(
      null,
      Buffer.from(JSON.stringify(Object.values(m))),
      privateKey,
    ).toString('base64'),
  }
}
const btn = (name) => page.getByRole('button', { name, exact: true })
const check = btn('Provjeri sada')
const dirs = () =>
  readdirSync(scratch).filter((n) => n.startsWith('reels-update-'))
const state = () => app.evaluate(() => globalThis.qaUpdate)
async function run(mode, manifest = signed('99.0.0')) {
  await app.evaluate(
    (_, args) => {
      globalThis.qaUpdate = {
        ...args,
        manifestRequests: 0,
        packages: 0,
        messages: [],
        opened: [],
        aborted: false,
      }
    },
    { mode, manifest },
  )
  await check.click()
  await expect.poll(async () => (await state()).manifestRequests).toBe(1)
  if (mode !== 'stall') await expect(check).toBeEnabled()
}
try {
  const temp = await app.evaluate(
    ({ app, dialog, shell }, { base, key, body, stall }) => {
      const req = process
        .getBuiltinModule('module')
        .createRequire(app.getAppPath() + '/main.cjs')
      const cfg = req('./release.json')
      if (cfg.manifest || cfg.publicKey || cfg.manual)
        throw Error('Default build only')
      Object.assign(cfg, {
        manifest: base + 'manifest',
        publicKey: key,
        manual: base + 'manual',
      })
      const fetchLocal = globalThis.fetch
      globalThis.qaUpdate = { opened: [] }
      globalThis.fetch = async (url, options) => {
        if (String(url).startsWith('http://127.0.0.1:'))
          return fetchLocal(url, options)
        const q = globalThis.qaUpdate
        if (url === base + 'manifest') {
          q.manifestRequests++
          if (q.mode === 'offline') throw Error('QA offline')
          return Response.json(q.manifest)
        }
        if (url !== base + 'test') throw Error('Unexpected external URL')
        q.packages++
        if (q.mode === 'stall') {
          options.signal.addEventListener('abort', () => {
            q.aborted = true
          })
          return fetchLocal(stall, options)
        }
        return new Response(
          q.mode === 'corrupt' ? 'x'.repeat(body.length) : body,
        )
      }
      shell.openExternal = async (url) => {
        globalThis.qaUpdate.opened.push(url)
      }
      shell.openPath = async (path) => {
        globalThis.qaUpdate.opened.push(path)
        return 'Must not launch a QA package'
      }
      dialog.showMessageBox = async (_, options) => {
        globalThis.qaUpdate.messages.push(options.message)
        if (
          globalThis.qaUpdate.mode === 'dirty' &&
          options.buttons?.includes('Instaliraj')
        )
          return { response: 1 }
        return { response: options.buttons?.includes('Preuzmi') ? 1 : 0 }
      }
      return app.getPath('temp')
    },
    {
      base,
      body,
      stall: 'http://127.0.0.1:' + server.address().port,
      key: publicKey.export({ type: 'spki', format: 'pem' }),
    },
  )
  expect(temp).toBe(scratch)
  await btn('Postavke').click()
  await btn('Sistem').click()
  await btn('Izdanja').click()
  await expect
    .poll(async () => (await state()).opened)
    .toEqual([base + 'manual'])
  const auto = page.getByRole('checkbox', { name: 'Provjeri pri pokretanju' })
  for (const wanted of [true, false]) {
    await auto.press('Space')
    await expect(auto).toBeChecked({ checked: wanted })
    expect(
      JSON.parse(readFileSync(join(scratch, 'profile', 'window.json'), 'utf8'))
        .auto,
    ).toBe(wanted)
  }
  console.log(
    'PASS manual release link intercepted and opt-in persisted both ways',
  )
  await run('current', signed(version))
  expect((await state()).messages).toEqual(['Koristite najnoviju verziju.'])
  expect((await state()).packages).toBe(0)
  console.log('PASS signed current version and no transfer')
  const failure = async (mode, message, m) => {
    await run(mode, m)
    await expect(page.locator('.notice')).toContainText(message)
    await btn('Zatvori obavijest').click()
    await expect(page.locator('.notice')).toHaveCount(0)
    expect((await state()).opened).toEqual([])
    expect(dirs()).toEqual([])
  }
  await failure('offline', 'QA offline')
  await failure('signature', 'Neispravan potpis', {
    ...signed('99.0.0'),
    version: '99.0.1',
  })
  expect((await state()).packages).toBe(0)
  await failure('corrupt', 'Neispravan sadržaj paketa')
  expect((await state()).packages).toBe(1)
  expect((await state()).messages).toHaveLength(1)
  console.log(
    'PASS expected offline, signature and corrupt content errors without installation',
  )
  await run('stall')
  const abort = btn('Prekini 50%')
  await expect(abort).toBeVisible()
  await expect(check).toBeDisabled()
  await abort.click()
  await expect(abort).toHaveCount(0)
  await expect(check).toBeEnabled()
  await expect.poll(() => dirs()).toEqual([])
  expect((await state()).aborted).toBe(true)
  await expect.poll(() => disconnected).toBe(true)
  expect((await state()).opened).toEqual([])
  await expect(page.locator('.notice')).toHaveCount(0)
  console.log('PASS cancel at 50 percent, no partial download or error toast')
  await run('later')
  expect((await state()).messages).toEqual([
    'Preuzeti verziju 99.0.0?',
    'Zatvoriti studio i otvoriti provjereni instalacijski paket?',
  ])
  expect((await state()).opened).toEqual([])
  expect(dirs()).toEqual([])
  expect(errors).toEqual([])
  console.log(
    'PASS signed newer version deferred and temporary package cleaned',
  )
  // Exercise the actual quit guard without opening any executable.
  await page.evaluate(() => window.studioDesktop.state(true))
  await run('dirty')
  expect((await state()).messages).toEqual([
    'Preuzeti verziju 99.0.0?',
    'Zatvoriti studio i otvoriti provjereni instalacijski paket?',
    'Nesačuvane izmjene ili aktivni poslovi mogu biti prekinuti.',
  ])
  expect((await state()).opened).toEqual([])
  expect(dirs()).toEqual([])
  await page.evaluate(() => window.studioDesktop.state(false))
  expect(errors).toEqual([])
  console.log(
    'PASS simulated dirty state prevents installer handoff after stay',
  )
} finally {
  server.close()
  server.closeAllConnections()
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
