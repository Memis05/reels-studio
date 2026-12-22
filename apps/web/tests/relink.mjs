import { expect } from '@playwright/test'
import { launch } from './desktop.mjs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, renameSync, existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'reels-relink-'))
const env = { ...process.env, REELS_STORAGE: join(scratch, 'data') }
const file = join(scratch, 'Prvi čaj.mp4'),
  moved = join(scratch, 'Odvojeni snimak.mp4')
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=s=320x180:r=12',
  '-t',
  '6',
  '-c:v',
  'libx264',
  file,
])
let { app, page, errors } = await launch(repo, scratch, env)
try {
  await page.getByLabel('Naziv projekta').fill('Relink')
  await page.getByRole('button', { name: 'Kreiraj projekat' }).click()
  await page.locator('.drop').waitFor()
  const id = new URL(page.url()).hash.slice(1)
  const project = () =>
    page.evaluate(
      async (id) => await (await fetch('/api/projects/' + id)).json(),
      id,
    )
  const dataTransfer=await page.evaluateHandle(buffer=>{
    const data=new DataTransfer()
    data.items.add(new File([Uint8Array.from(atob(buffer),c=>c.charCodeAt(0))],'Prvi čaj.mp4',{type:'video/mp4'}))
    return data
  },readFileSync(file).toString('base64'))
  await page.locator('.drop').dispatchEvent('dragover',{dataTransfer})
  await page.locator('.drop').dispatchEvent('drop',{dataTransfer})
  await expect(page.locator('.pe')).toBeVisible({ timeout: 20000 })
  const p = await project()
  expect(p.media.name).toBe('Prvi čaj.mp4')
  console.log('PASS empty project dragover and drop')
  const folder = join(env.REELS_STORAGE, 'projects', id)
  const path = join(folder, p.media.file)
  expect(dirname(path)).toBe(folder)
  expect(folder.startsWith(env.REELS_STORAGE)).toBe(true)
  expect(errors).toEqual([])
  await app.close()
  app = null
  renameSync(path, moved)
  ;({ app, page, errors } = await launch(repo, scratch, env))
  await page
    .getByRole('list', { name: 'Svi projekti' })
    .getByText('Relink')
    .click()
  await expect(page.getByText(/Nedostaje original/)).toBeVisible()
  expect(errors).toEqual([])
  const input = page.locator('.drop input')
  await input.setInputFiles({
    name: 'bad.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('corrupt'),
  })
  await expect(page.locator('.notice')).toContainText(
    'Kontrolni zbir ne odgovara originalu.',
  )
  expect(existsSync(path)).toBe(false)
  expect((await project()).missing).toBe(true)
  expect(errors).toContain('HTTP 400 /api/projects/' + id + '/relink')
  const extra = errors.filter(
    (e) => e !== 'HTTP 400 /api/projects/' + id + '/relink',
  )
  if (extra.length)
    expect(extra).toEqual([
      'Failed to load resource: the server responded with a status of 400 (Bad Request)',
    ])
  const scoped = errors.length
  await input.setInputFiles(moved)
  await expect(page.locator('.pe')).toBeVisible({ timeout: 15000 })
  expect((await project()).missing).toBe(false)
  expect(readFileSync(path).equals(readFileSync(file))).toBe(true)
  expect(readFileSync(moved).equals(readFileSync(file))).toBe(true)
  expect(errors.slice(scoped)).toEqual([])
  console.log(
    'PASS relink rejected corrupt input and restored silent video bytes',
  )
} finally {
  if (app) await app.close()
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 20,
    retryDelay: 500,
  })
}
