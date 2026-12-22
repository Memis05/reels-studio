import { expect } from '@playwright/test'
import { launch } from './desktop.mjs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
const repo = fileURLToPath(new URL('../../../', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'reels-formats-'))
const env = { ...process.env, REELS_STORAGE: join(scratch, 'data') }
const { app, page, errors } = await launch(repo, scratch, env)
const btn = (name) => page.getByRole('button', { name, exact: true })
try {
  for (const ext of ['mp4', 'mov', 'mkv', 'webm', 'mp3', 'wav', 'm4a']) {
    const video = ['mp4', 'mov', 'mkv', 'webm'].includes(ext)
    const file = join(scratch, 'Glas ž.' + ext)
    const args = video ? ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25'] : []
    execFileSync('ffmpeg', [
      '-v',
      'error',
      ...args,
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=330',
      '-t',
      '4',
      ...(video ? ['-c:v', ext === 'webm' ? 'libvpx-vp9' : 'libx264'] : []),
      file,
    ])
    const original = readFileSync(file)
    await page.getByLabel('Naziv projekta').fill('Format ' + ext)
    await btn('Kreiraj projekat').click()
    const drop = page.locator('.drop')
    await drop.waitFor()
    const dataTransfer = await page.evaluateHandle(
      ({ name, data }) => {
        const transfer = new DataTransfer()
        transfer.items.add(
          new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name),
        )
        return transfer
      },
      { name: 'Glas ž.' + ext, data: original.toString('base64') },
    )
    await drop.dispatchEvent('dragover', { dataTransfer })
    await drop.dispatchEvent('drop', { dataTransfer })
    await dataTransfer.dispose()
    const player = page.locator('video').first()
    await expect
      .poll(
        () => player.evaluate((v) => v.readyState, {}, { timeout: 15000 }),
        { timeout: 25000 },
      )
      .toBeGreaterThan(1)
    await btn('Reprodukuj').click()
    await expect
      .poll(() => player.evaluate((v) => v.currentTime))
      .toBeGreaterThan(0.2)
    await btn('Pauza').click()
    await expect.poll(() => player.evaluate((v) => v.paused)).toBe(true)
    if(ext==='mp4'){
      // Simulate a decoder rejection without changing the original file.
      await player.dispatchEvent('error')
      await expect.poll(()=>player.evaluate(v=>v.currentSrc.includes('/playback')&&v.readyState>1),{timeout:30000}).toBe(true)
      await btn('Reprodukuj').click()
      await expect.poll(()=>player.evaluate(v=>v.currentTime)).toBeGreaterThan(.2)
      await btn('Pauza').click()
      await expect.poll(()=>player.evaluate(v=>v.paused)).toBe(true)
      console.log('PASS injected decoder error and local playback conversion')
    }
    if (!video) {
      await page.keyboard.press('ArrowRight')
      await expect.poll(()=>player.evaluate(v=>v.seeking)).toBe(false)
      await player.evaluate(v=>new Promise(resolve=>{
        v.addEventListener('seeked',()=>resolve(true),{once:true})
        v.currentTime=2
      }))
      await expect.poll(()=>player.evaluate(v=>v.currentTime)).toBeCloseTo(2,1)
      console.log('PASS audio seek',ext)
    }
    if (video) {
      await player.click()
      await expect.poll(() => player.evaluate((v) => v.paused)).toBe(false)
      await player.click()
      await expect.poll(() => player.evaluate((v) => v.paused)).toBe(true)
    }
    const id = new URL(page.url()).hash.slice(1)
    const p = await page.evaluate(
      async (id) => await (await fetch('/api/projects/' + id)).json(),
      id,
    )
    expect(Boolean(p.media.video)).toBe(video)
    expect(Boolean(p.media.audio)).toBe(true)
    expect(Math.abs(p.media.duration - 4)).toBeLessThan(0.15)
    expect(
      readFileSync(
        join(env.REELS_STORAGE, 'projects', id, p.media.file),
      ).equals(original),
    ).toBe(true)
    await btn('Nazad na projekte').click()
    await expect(btn('Kreiraj projekat')).toBeVisible()
    expect(readFileSync(file).equals(original)).toBe(true)
    expect(errors).toEqual([])
    console.log('PASS drop play pause', ext, p.media.audio, p.media.video)
  }
} finally {
  const timer = setTimeout(() => app.process().kill('SIGKILL'), 15000)
  try {
    await app.close()
  } finally {
    clearTimeout(timer)
  }
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 20,
    retryDelay: 500,
  })
}
