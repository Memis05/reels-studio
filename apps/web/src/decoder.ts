import { root, source } from './api'

export type Decoder = 'gpu' | 'cpu'
// Kept for the session only: a new driver or graphics card is checked again.
const known = new Map<string, Decoder | Promise<Decoder>>()
const key = (p: any) => p.id + '/' + p.media?.file

export const streamable = () =>
  Boolean(document.createElement('video').canPlayType('application/vnd.apple.mpegurl'))

export function forceCpu(p: any) {
  known.set(key(p), 'cpu')
}

/** Picks the preview decoder. H.264 plays directly; other codecs are first compared with a CPU frame. */
export function decoder(p: any): Decoder | Promise<Decoder> {
  const codec = p.media?.video
  if (!codec || codec === 'h264' || !streamable()) return 'gpu'
  const saved = known.get(key(p))
  if (saved) return saved
  const result = check(p).then((d) => {
    known.set(key(p), d)
    return d
  })
  known.set(key(p), result)
  return result
}

function event(video: HTMLVideoElement, name: string) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('timeout')), 8000)
    video.addEventListener(name, () => (clearTimeout(timer), resolve()), { once: true })
    video.addEventListener('error', () => (clearTimeout(timer), reject(Error('decode'))), { once: true })
  })
}

/** Brightness of a 64×36 grid. Averaging avoids the aliasing of a direct canvas reduction. */
function luma(image: CanvasImageSource) {
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 180
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, 320, 180)
  const { data } = context.getImageData(0, 0, 320, 180)
  const grid = new Array<number>(64 * 36).fill(0)
  for (let i = 0; i < 320 * 180; i++) {
    const cell = Math.floor(i / 320 / 5) * 64 + Math.floor((i % 320) / 5)
    grid[cell] += (0.21 * data[i * 4] + 0.72 * data[i * 4 + 1] + 0.07 * data[i * 4 + 2]) / 25
  }
  return grid
}

/** Correlation ignores brightness and contrast, so HDR tone mapping is not mistaken for corruption. */
export function matches(a: number[], b: number[]) {
  const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length
  const ma = mean(a),
    mb = mean(b)
  let ab = 0,
    aa = 0,
    bb = 0
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] - ma) * (b[i] - mb)
    aa += (a[i] - ma) ** 2
    bb += (b[i] - mb) ** 2
  }
  // A nearly uniform reference has no structure to correlate.
  if (Math.sqrt(bb / b.length) < 4) return Math.sqrt(aa / a.length) < 12 && Math.abs(ma - mb) < 50
  return aa > 0 && ab / Math.sqrt(aa * bb) > 0.85
}

async function reference(p: any, time: number) {
  const response = await fetch('/api' + root(p) + '/playback/frame?time=' + time)
  if (!response.ok) return null
  const bitmap = await createImageBitmap(await response.blob())
  try {
    return luma(bitmap)
  } finally {
    bitmap.close()
  }
}

async function check(p: any): Promise<Decoder> {
  const times = [0.1, 0.5, 0.85].map((x) => p.media.duration * x)
  const expected = Promise.all(times.map((t) => reference(p, t).catch(() => null)))
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  try {
    const loaded = event(video, 'loadeddata')
    video.src = source(p)
    await loaded
    const shown: number[][] = []
    for (const time of times) {
      const seeked = event(video, 'seeked')
      video.currentTime = time
      await seeked
      shown.push(luma(video))
    }
    // Without a CPU reference there is no evidence against the GPU.
    return (await expected).every((e, i) => !e || matches(shown[i], e)) ? 'gpu' : 'cpu'
  } catch {
    return 'cpu'
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}
