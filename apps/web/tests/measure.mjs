import { join } from 'node:path'
export async function sample(page, shots) {
  const sizes = [
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [1536, 864],
    [1920, 1080],
    [2560, 1440],
    [3440, 1440],
    [3840, 2160],
    [1600, 1000],
  ]
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(350)
    const info = await page.evaluate(() => ({
      time: document.querySelector('video')?.currentTime,
      scale: devicePixelRatio,
      width: innerWidth,
      height: innerHeight,
      overflow: document.documentElement.scrollWidth - innerWidth,
      fonts: document.fonts.check('400 16px Outfit'),
    }))
    console.log('viewport', JSON.stringify(info))
    await page.screenshot({ path: join(shots, width + '.png') })
  }
  console.log(
    'playback',
    await page.evaluate(async () => {
      const video = document.querySelector('video')
      const before = video.getVideoPlaybackQuality(),
        start = performance.now()
      const seek = new Promise((resolve) =>
        video.addEventListener('seeked', resolve, { once: true }),
      )
      video.currentTime = 1.25
      await seek
      const seekMs = performance.now() - start
      await video.play()
      await new Promise((r) => setTimeout(r, 2000))
      video.pause()
      const after = video.getVideoPlaybackQuality()
      return {
        seekMs,
        frames: after.totalVideoFrames - before.totalVideoFrames,
        dropped: after.droppedVideoFrames - before.droppedVideoFrames,
      }
    }),
  )
}
