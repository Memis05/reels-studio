import { Player } from './player'
import React, { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Play, Pause, RotateCcw, Copy, Trash2, Save } from 'lucide-react'
import { api, source, root, clock, useAction } from './api'
import './editor.css'

type Dict = Record<string, any>
export const useEditor = create<{
  clip: Dict | null
  set: (v: Dict | null) => void
}>((set) => ({ clip: null, set: (clip) => set({ clip }) }))
const clamp = (n: number) => Math.min(1, Math.max(0, n))
function Num({
  name,
  v,
  change,
  min,
  max,
  step = 0.01,
}: {
  name: string
  v: number
  change: (v: number) => void
  min?: number
  max?: number
  step?: number
}) {
  return (
    <label>
      {name}
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={Number.isFinite(v) ? v : ''}
        onChange={(e) => change(Number(e.target.value))}
      />
    </label>
  )
}
function Menu({
  name,
  v,
  options,
  change,
}: {
  name: string
  v: string
  options: string[][]
  change: (v: string) => void
}) {
  return (
    <label>
      {name}
      <select value={v} onChange={(e) => change(e.target.value)}>
        {options.map(([k, n]) => (
          <option key={k} value={k}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
}
function Color({
  name,
  v,
  change,
}: {
  name: string
  v: string
  change: (v: string) => void
}) {
  return (
    <label>
      {name}
      <input type="color" value={v} onChange={(e) => change(e.target.value)} />
    </label>
  )
}
function newLayer(type: string, asset?: string) {
  if (type === 'gradient')
    return {
      ...baseLayer(type),
      text: '',
      x: 0,
      y: 0.5,
      w: 1,
      h: 0.5,
      color: '#000000',
      opacity: 0.85,
    }
  return baseLayer(type, asset)
}
function baseLayer(type: string, asset?: string) {
  return {
    id: crypto.randomUUID(),
    type,
    text:
      type === 'lower'
        ? 'Ime i prezime'
        : type === 'title'
          ? 'Naslov'
          : 'Tekst',
    x: 0.08,
    y: type === 'lower' ? 0.66 : 0.12,
    w: type === 'image' ? 0.25 : 0.84,
    h: type === 'image' ? 0.2 : 0.12,
    size: 62,
    font: 'Arial',
    color: type === 'rect' ? '#cf596f' : '#ffffff',
    background: '#161821',
    bgOpacity: type === 'lower' ? 0.8 : 0,
    opacity: 1,
    rotation: 0,
    start: 0,
    end: null,
    outline: 0,
    shadow: 0,
    align: 'center',
    bold: true,
    visible: true,
    asset: asset || null,
  }
}
function timingKey(clip: Dict, segments: Dict[], t: number) {
  const s = segments.find(
    (s) => s.start <= t + clip.start && s.end > t + clip.start,
  )
  const w =
    clip.captions.mode === 'modern'
      ? s?.words?.findIndex(
          (w: Dict) => w.start <= t + clip.start && w.end > t + clip.start,
        )
      : -1
  return [
    s?.id,
    w,
    ...clip.layers.map(
      (l: Dict) => t >= l.start && (l.end == null || t < l.end),
    ),
  ].join('/')
}

export function Editor({
  p,
  report,
  go,
}: {
  p: any
  report: (s: string) => void
  go: (s: string) => void
}) {
  const clip = useEditor((s) => s.clip),
    set = useEditor((s) => s.set),
    act = useAction(report)
  const [target, choose] = useState('crop'),
    [safe, guides] = useState(false),
    [t, seekState] = useState(0),
    [playing, playingSet] = useState(false),
    [preset, presetName] = useState(''),
    [img, setImg] = useState(''),
    [kind, setKind] = useState('text')
  const video = useRef<HTMLVideoElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    stage = useRef<HTMLDivElement>(null)
  const pointer = useRef<any>(null),
    timeRef = useRef(0),
    draftRef = useRef<Dict | null>(null),
    // The full-length Caption Studio clip belongs to the main editor, not the reels list.
    reels: Dict[] = p.clip.filter((c: Dict) => !c.social?.studio),
    rows = p.transcript.find((v: any) => v.id === 'edited')?.segments || []
  draftRef.current = clip
  timeRef.current = t
  useEffect(() => {
    const last = sessionStorage.getItem('reels.clip.' + p.id)
    set(p.clip.find((v: Dict) => v.id === last) || reels[0] || null)
    return () => set(null)
  }, [p.id])
  const load = (v: Dict) => {
    sessionStorage.setItem('reels.clip.' + p.id, v.id)
    set(structuredClone(v))
    choose('crop')
    seekState(0)
    video.current?.pause()
    if (video.current) video.current.currentTime = v.start
  }
  const patch = (v: Dict) => {
    if (clip) set({ ...clip, ...v })
  }
  const layer = clip?.layers.find((l: Dict) => l.id === target),
    cap = target === 'captions',
    style = cap ? clip?.captions : layer
  const updateStyle = (v: Dict) =>
    cap
      ? patch({ captions: { ...clip?.captions, ...v } })
      : patch({
          layers: clip?.layers.map((l: Dict) =>
            l.id === target ? { ...l, ...v } : l,
          ),
        })
  const timing = clip ? timingKey(clip, rows, t) : ''
  const overlayQueue = useRef<{
    body: string | null
    busy: boolean
    url: string
    dead: boolean
    abort: AbortController
  }>({
    body: null,
    busy: false,
    url: '',
    dead: false,
    abort: new AbortController(),
  })
  useEffect(() => {
    const queue = overlayQueue.current
    return () => {
      queue.dead = true
      queue.abort.abort()
      if (queue.url) URL.revokeObjectURL(queue.url)
    }
  }, [])
  useEffect(() => {
    if (!clip) return
    const queue = overlayQueue.current
    queue.body = JSON.stringify({ clip, time: timeRef.current })
    if (queue.busy) return
    queue.busy = true
    async function paint() {
      try {
        const { token } = await api('/session')
        while (!queue.dead && queue.body) {
          const body = queue.body
          queue.body = null
          const r = await fetch('/api' + root(p) + '/overlay', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Studio-Token': token,
            },
            body,
            signal: queue.abort.signal,
          })
          if (!r.ok) {
            if (!queue.body) report(String((await r.json()).detail))
            continue
          }
          const blob = await r.blob()
          if (queue.dead) break
          const previous = queue.url
          queue.url = URL.createObjectURL(blob)
          setImg(queue.url)
          if (previous) URL.revokeObjectURL(previous)
        }
      } catch (e) {
        if (!queue.dead) report(String(e))
      } finally {
        queue.busy = false
      }
    }
    void paint()
  }, [clip, timing, p.transcript, p.asset])
  useEffect(() => {
    let frame = 0
    const draw = () => {
      const c = draftRef.current,
        v = video.current,
        cv = canvas.current
      if (c && v && cv) {
        const ctx = cv.getContext('2d')
        if (ctx) {
          const w = cv.width,
            h = cv.height
          ctx.fillStyle = c.background
          ctx.fillRect(0, 0, w, h)
          if (v.readyState >= 2 && v.videoWidth) {
            const sw = v.videoWidth,
              sh = v.videoHeight
            const paint = (scale: number, x: number, y: number) => {
              let nw = sw * scale,
                nh = sh * scale
              ctx.drawImage(v, (w - nw) * x, (h - nh) * y, nw, nh)
            }
            if (c.mode === 'blur') {
              ctx.save()
              ctx.filter = 'blur(' + Math.max(1, w * 0.027) + 'px)'
              paint(Math.max(w / sw, h / sh), 0.5, 0.5)
              ctx.restore()
            }
            paint(
              c.mode === 'crop'
                ? Math.max(w / sw, h / sh) * c.zoom
                : Math.min(w / sw, h / sh),
              c.mode === 'crop' ? c.x : 0.5,
              c.mode === 'crop' ? c.y : 0.5,
            )
          }
          if (!v.paused) {
            if (v.currentTime >= c.end) {
              v.pause()
              v.currentTime = c.end
            }
            seekState(Math.max(0, v.currentTime - c.start))
          }
        }
      }
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [])
  async function create() {
    await act(async () => {
      const v = await api(root(p) + '/clips', 'POST', {
        title: 'Isječak ' + (p.clip.length + 1),
        start: 0,
        end: Math.min(60, p.media.duration),
      })
      load(v)
    }, 'Isječak kreiran.')
  }
  async function upload(file: File | undefined) {
    if (!file || !clip) return
    await act(async () => {
      const a = await api(
        root(p) + '/assets?name=' + encodeURIComponent(file.name),
        'POST',
        file,
        true,
      )
      if (a.type === 'image') {
        const l = newLayer('image', a.id)
        patch({ layers: [...clip.layers, l] })
        choose(l.id)
      }
    }, 'Resurs učitan.')
  }
  function seek(n: number) {
    if (!clip) return
    const v = Math.max(0, Math.min(clip.end - clip.start, n))
    if (video.current) video.current.currentTime = clip.start + v
    seekState(v)
  }
  function pick(target: string, e: React.PointerEvent) {
    if (!stage.current || !clip) return
    e.currentTarget.setPointerCapture(e.pointerId)
    e.stopPropagation()
    choose(target)
    const rect = stage.current.getBoundingClientRect()
    const item =
      target === 'crop'
        ? clip
        : target === 'captions'
          ? clip.captions
          : clip.layers.find((l: Dict) => l.id === target)
    pointer.current = { target, rect, sx: e.clientX, sy: e.clientY, item, clip }
  }
  function move(e: React.PointerEvent) {
    const d = pointer.current
    if (!d) return
    const { rect, item, clip: c, target } = d
    let dx = (e.clientX - d.sx) / rect.width,
      dy = (e.clientY - d.sy) / rect.height
    if (target === 'crop') {
      const scale =
        Math.max(
          c.width / (p.media.width || 1),
          c.height / (p.media.height || 1),
        ) * c.zoom
      const extraX = (p.media.width * scale) / c.width - 1,
        extraY = (p.media.height * scale) / c.height - 1
      set({
        ...c,
        x: clamp(item.x - (extraX > 0.001 ? dx / extraX : 0)),
        y: clamp(item.y - (extraY > 0.001 ? dy / extraY : 0)),
      })
    } else {
      const patch = { x: clamp(item.x + dx), y: clamp(item.y + dy) }
      set(
        target === 'captions'
          ? { ...c, captions: { ...item, ...patch } }
          : {
              ...c,
              layers: c.layers.map((l: Dict) =>
                l.id === target ? { ...l, ...patch } : l,
              ),
            },
      )
    }
  }
  const save = async () =>
    clip && api(root(p) + '/clips/' + clip.id, 'PUT', clip)
  const exportJob = (op: string) =>
    act(async () => {
      await save()
      await api(root(p) + '/render', 'POST', {
        ids: [clip?.id],
        preview: op === 'preview',
        quality: 'standard',
        confirm: true,
      })
      go('Exporti')
    }, 'Render je u redu.')
  if (!clip)
    return (
      <section className="empty">
        <h2>Prvi isječak</h2>
        <p>Odaberite dio izvornog snimka za montažu.</p>
        <button className="primary" onClick={create}>
          Napravi ručni isječak
        </button>
      </section>
    )
  const duration = clip.end - clip.start,
    selectedStyle = style || {},
    setStyle = (k: string, v: any) => updateStyle({ [k]: v })
  function changeOrder(dir: number) {
    const ls = [...clip!.layers],
      i = ls.findIndex((l) => l.id === target),
      j = i + dir
    if (j >= 0 && j < ls.length) {
      ;[ls[i], ls[j]] = [ls[j], ls[i]]
      patch({ layers: ls })
    }
  }
  return (
    <>
      <div className="row toolbar">
        <select
          aria-label="Odabrani isječak"
          value={clip.id}
          onChange={(e) =>
            load(p.clip.find((v: Dict) => v.id === e.target.value))
          }
        >
          {reels.map((c: Dict) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <button onClick={create}>Novi isječak</button>
        <button onClick={() => act(save)}>
          <Save /> Sačuvaj montažu
        </button>
        <button onClick={() => exportJob('preview')}>
          Renderuj testni preview
        </button>
        <button className="primary" onClick={() => exportJob('render')}>
          Generiši Reels
        </button>
      </div>
      <div className="editing">
        <section className="library panel">
          <h3>Biblioteka</h3>
          <label>
            Slika, logo, font ili intro/outro video
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.ttf,.otf,.mp4,.mov,.webm,.mkv"
              onChange={(e) => upload(e.target.files?.[0])}
            />
          </label>
          {p.asset
            .filter((v: Dict) => v.type === 'image')
            .map((v: Dict) => (
              <button
                key={v.id}
                onClick={() => {
                  const l = newLayer('image', v.id)
                  patch({ layers: [...clip.layers, l] })
                  choose(l.id)
                }}
              >
                {v.name}
              </button>
            ))}
          <h3>Intro i outro</h3>
          {(['intro', 'outro'] as const).map((key) => (
            <label key={key}>
              {key === 'intro' ? 'Intro prije isječka' : 'Outro nakon isječka'}
              <select
                value={clip[key] || ''}
                onChange={(e) => patch({ [key]: e.target.value || null })}
              >
                <option value="">Bez {key === 'intro' ? 'intra' : 'outra'}</option>
                {key === 'outro' && (
                  <option value="builtin:outro">ReelsPipeline outro</option>
                )}
                {p.asset
                  .filter((v: Dict) => v.type === 'video')
                  .map((v: Dict) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
              </select>
            </label>
          ))}
          <small>
            Intro i outro se dodaju samo u finalni MP4; titlovi se iscrtavaju
            preko isječka.
          </small>
          <h3>Layeri</h3>
          <Menu
            name="Vrsta layera"
            v={kind}
            options={[
              ['text', 'Tekst'],
              ['rect', 'Pravougaonik'],
              ['gradient', 'Gradijent (zatamnjenje)'],
              ['title', 'Naslov'],
              ['lower', 'Donja traka'],
            ]}
            change={setKind}
          />
          <button
            onClick={() => {
              const l = newLayer(kind)
              patch({ layers: [...clip.layers, l] })
              choose(l.id)
            }}
          >
            Dodaj layer
          </button>
          <button onClick={() => choose('crop')}>Izvorni kadar</button>
          <button onClick={() => choose('captions')}>Titlovi isječka</button>
          {clip.layers.map((l: Dict, i: number) => (
            <button
              className={target === l.id ? 'chosen' : ''}
              key={l.id}
              onClick={() => choose(l.id)}
            >
              {i + 1} ·{' '}
              {l.type === 'image'
                ? 'Logo / slika'
                : l.type === 'gradient'
                  ? 'Gradijent'
                  : l.text || 'Oblik'}
            </button>
          ))}
          <h3>Predlošci</h3>
          <select
            aria-label="Primijeni izgled"
            value=""
            onChange={(e) => {
              if (e.target.value === 'vertical')
                patch({ width: 1080, height: 1920, mode: 'crop' })
              else if (e.target.value === 'lecture')
                patch({
                  width: 1080,
                  height: 1920,
                  mode: 'blur',
                  captions: { ...clip.captions, y: 0.76, visible: true },
                })
              else {
                const t = p.preset.find((x: Dict) => x.id === e.target.value)
                if (t) patch(t.style)
              }
            }}
          >
            <option value="">Odaberite izgled</option>
            <option value="vertical">Vertikalni kadar</option>
            <option value="lecture">Predavanje sa titlovima</option>
            {p.preset.map((v: Dict) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <label>
            Naziv predloška
            <input
              value={preset}
              onChange={(e) => presetName(e.target.value)}
            />
          </label>
          <button
            disabled={!preset.trim()}
            onClick={() =>
              act(() =>
                api(root(p) + '/presets', 'POST', { name: preset, clip }),
              )
            }
          >
            Sačuvaj predložak
          </button>
        </section>
        <section className="monitor">
          <div
            className="stage"
            ref={stage}
            style={{
              aspectRatio: clip.width + '/' + clip.height,
              width: 'min(100%, calc(48vh * ' + clip.width / clip.height + '))',
            }}
            onPointerDown={(e) => pick('crop', e)}
            onPointerMove={move}
            onPointerUp={() => (pointer.current = null)}
            onPointerCancel={() => (pointer.current = null)}
          >
            <canvas
              aria-label="Interaktivni video preview"
              ref={canvas}
              width={Math.max(
                1,
                Math.round(
                  (600 * clip.width) / Math.max(clip.width, clip.height),
                ),
              )}
              height={Math.max(
                1,
                Math.round(
                  (600 * clip.height) / Math.max(clip.width, clip.height),
                ),
              )}
            />
            {img && <img className="overlay" alt="" src={img} />}{' '}
            {safe && <div className="safe" />}
            {[
              ...clip.layers,
              ...(target === 'captions'
                ? [
                    {
                      ...clip.captions,
                      id: 'captions',
                      h: 0.12,
                      start: 0,
                      end: null,
                    },
                  ]
                : []),
            ]
              .filter(
                (l) =>
                  l.visible && l.start <= t && (l.end == null || t < l.end),
              )
              .map((l) => (
                <div
                  title="Pomjeri element"
                  key={l.id}
                  onPointerDown={(e) => pick(l.id, e)}
                  className={'handle ' + (target === l.id ? 'selected' : '')}
                  style={{
                    left: l.x * 100 + '%',
                    top: l.y * 100 + '%',
                    width: l.w * 100 + '%',
                    height: l.h * 100 + '%',
                  }}
                />
              ))}
          </div>
          <Player
            project={p}
            className="engineVideo"
            ref={video}
            src={source(p)}
            preload="auto"
            onLoadedMetadata={(e) => {
              e.currentTarget.currentTime = clip.start
            }}
            onPlay={() => playingSet(true)}
            onPause={() => playingSet(false)}
          />
          <div className="row transport">
            <button
              aria-label={playing ? 'Pauza' : 'Reprodukuj isječak'}
              onClick={() => {
                const v = video.current
                if (!v) return
                if (!v.paused) v.pause()
                else {
                  if (
                    v.currentTime < clip.start ||
                    v.currentTime >= clip.end - 0.03
                  )
                    seek(0)
                  v.play().catch((e) => report(String(e)))
                }
              }}
            >
              {playing ? <Pause /> : <Play />}
            </button>
            <span>
              {clock(t)} / {clock(Math.max(0, duration))}
            </span>
          </div>
          <label className="row">
            <input
              type="checkbox"
              checked={safe}
              onChange={(e) => guides(e.target.checked)}
            />
            Sigurne zone
          </label>
        </section>
        <section className="panel inspector">
          <h3>
            {target === 'crop'
              ? 'Postavke kadra'
              : cap
                ? 'Stil titlova'
                : 'Postavke layera'}
          </h3>
          {target === 'crop' ? (
            <>
              <label>
                Naziv isječka
                <input
                  value={clip.title}
                  onChange={(e) => patch({ title: e.target.value })}
                />
              </label>
              <Menu
                name="Format"
                v={clip.width + 'x' + clip.height}
                options={Array.from(
                  new Map([
                    ['1080x1920', '9:16'],
                    ['1920x1080', '16:9'],
                    ['1080x1080', '1:1'],
                    [
                      clip.width + 'x' + clip.height,
                      clip.width + ' × ' + clip.height,
                    ],
                  ]).entries(),
                )}
                change={(v) => {
                  const [width, height] = v.split('x').map(Number)
                  patch({ width, height })
                }}
              />
              <div className="pair">
                <Num
                  name="Širina"
                  v={clip.width}
                  min={64}
                  max={4096}
                  step={2}
                  change={(width) => patch({ width })}
                />
                <Num
                  name="Visina"
                  v={clip.height}
                  step={2}
                  change={(height) => patch({ height })}
                />
              </div>
              <Menu
                name="Kadriranje"
                v={clip.mode}
                options={[
                  ['crop', 'Izrezivanje'],
                  ['blur', 'Zamućena pozadina'],
                  ['color', 'Pozadina u boji'],
                ]}
                change={(mode) => patch({ mode })}
              />
              <Color
                name="Pozadina kadra"
                v={clip.background}
                change={(background) => patch({ background })}
              />
              {['x', 'y', 'zoom'].map((k, i) => (
                <Num
                  key={k}
                  name={['Horizontalni kadar', 'Vertikalni kadar', 'Zoom'][i]}
                  v={clip[k]}
                  min={i === 2 ? 1 : 0}
                  max={i === 2 ? 4 : 1}
                  change={(v) => patch({ [k]: v })}
                />
              ))}
              <button onClick={() => patch({ x: 0.5, y: 0.5, zoom: 1 })}>
                <RotateCcw /> Centriraj kadar
              </button>
              <Num
                name="FPS (0 = izvor)"
                v={clip.fps}
                min={0}
                max={120}
                step={1}
                change={(fps) => patch({ fps })}
              />
            </>
          ) : (
            style && (
              <>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={style.visible}
                    onChange={(e) => setStyle('visible', e.target.checked)}
                  />
                  Vidljivost
                </label>
                {layer && layer.type !== 'image' &&
                  layer.type !== 'rect' &&
                  layer.type !== 'gradient' && (
                  <label>
                    Sadržaj layera
                    <textarea
                      value={layer.text}
                      onChange={(e) => setStyle('text', e.target.value)}
                    />
                  </label>
                )}
                <div className="pair">
                  {[
                    ['x', 'X'],
                    ['y', 'Y'],
                    ['w', 'Širina'],
                    ...(!cap ? [['h', 'Visina']] : []),
                    ['opacity', cap ? 'Pozadina α' : 'Opacity'],
                  ].map(([k, v]) => (
                    <Num
                      key={k}
                      name={v}
                      v={style[k]}
                      min={0}
                      max={1}
                      change={(val) => setStyle(k, val)}
                    />
                  ))}
                </div>
                {cap || layer?.type !== 'image' ? (
                  <>
                    <Color
                      name="Boja"
                      v={style.color}
                      change={(v) => setStyle('color', v)}
                    />
                    <Menu
                      name="Font"
                      v={style.font}
                      options={[
                        ...['Arial', 'Georgia', 'Blinker'].map((f) => [f, f]),
                        ...p.asset
                          .filter((v: Dict) => v.type === 'font')
                          .map((v: Dict) => [v.id, v.name]),
                      ]}
                      change={(v) => setStyle('font', v)}
                    />
                    <Num
                      name="Veličina fonta"
                      v={style.size}
                      step={1}
                      change={(v) => setStyle('size', v)}
                    />
                    <label className="row">
                      <input
                        type="checkbox"
                        checked={style.bold}
                        onChange={(e) => setStyle('bold', e.target.checked)}
                      />
                      Podebljano
                    </label>
                    <Menu
                      name="Poravnanje"
                      v={style.align}
                      options={[
                        ['left', 'Lijevo'],
                        ['center', 'Centar'],
                        ['right', 'Desno'],
                      ]}
                      change={(v) => setStyle('align', v)}
                    />
                    <Color
                      name="Pozadina teksta"
                      v={style.background}
                      change={(v) => setStyle('background', v)}
                    />
                    <div className="pair">
                      {[
                        ['outline', 'Obrub'],
                        ['shadow', 'Sjena'],
                      ].map(([k, n]) => (
                        <Num
                          key={k}
                          name={n}
                          v={style[k]}
                          step={1}
                          change={(v) => setStyle(k, v)}
                        />
                      ))}
                    </div>
                  </>
                ) : null}
                {cap ? (
                  <>
                    <Menu
                      name="Način titlovanja"
                      v={style.mode}
                      options={[
                        ['classic', 'Klasični'],
                        ['modern', 'Grupe i isticanje riječi'],
                      ]}
                      change={(v) => setStyle('mode', v)}
                    />
                    <Color
                      name="Istaknuta riječ"
                      v={style.highlight || '#ffda6b'}
                      change={(v) => setStyle('highlight', v)}
                    />
                    <Num
                      name="Riječi po grupi"
                      v={style.group}
                      step={1}
                      change={(v) => setStyle('group', v)}
                    />
                    <Num
                      name="Najviše redova"
                      v={style.lines}
                      step={1}
                      change={(v) => setStyle('lines', v)}
                    />
                  </>
                ) : (
                  <>
                    <Num
                      name="Prozirnost pozadine"
                      v={selectedStyle.bgOpacity || 0}
                      change={(v) => setStyle('bgOpacity', v)}
                    />
                    <Num
                      name="Rotacija (°)"
                      v={layer.rotation}
                      step={1}
                      change={(v) => setStyle('rotation', v)}
                    />
                    <Num
                      name="Pojavljivanje (s)"
                      v={layer.start}
                      change={(v) => setStyle('start', v)}
                    />
                    <Num
                      name="Nestajanje (s)"
                      v={layer.end ?? duration}
                      change={(v) => setStyle('end', v)}
                    />
                    <div className="row">
                      <button onClick={() => changeOrder(1)}>Ispred</button>
                      <button onClick={() => changeOrder(-1)}>Iza</button>
                      <button
                        aria-label="Dupliciraj layer"
                        onClick={() => {
                          const l = { ...layer, id: crypto.randomUUID() }
                          patch({ layers: [...clip.layers, l] })
                          choose(l.id)
                        }}
                      >
                        <Copy />
                      </button>
                      <button
                        aria-label="Obriši layer"
                        onClick={() => {
                          patch({
                            layers: clip.layers.filter(
                              (l: Dict) => l.id !== target,
                            ),
                          })
                          choose('crop')
                        }}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  </>
                )}
              </>
            )
          )}
        </section>
      </div>
      <section className="panel timeline">
        <h3>Vremenska osa</h3>
        <div className="row">
          <Num
            name="Početak isječka (s)"
            v={clip.start}
            change={(start) => {
              patch({ start })
              if (video.current) video.current.currentTime = start
              seekState(0)
            }}
          />
          <Num
            name="Kraj isječka (s)"
            v={clip.end}
            change={(end) => patch({ end })}
          />
          <small>{Math.max(0, duration).toFixed(2)} s</small>
        </div>
        <input
          aria-label="Pozicija reprodukcije"
          type="range"
          min={0}
          max={Math.max(0, duration)}
          step={0.01}
          value={t}
          onChange={(e) => seek(+e.target.value)}
        />
        {[
          ['Video', 0, duration],
          ...(p.media.audio ? [['Audio', 0, duration]] : []),
          ...rows
            .filter((s: Dict) => s.end > clip.start && s.start < clip.end)
            .map((s: Dict) => [
              'Titl · ' + s.text,
              Math.max(0, s.start - clip.start),
              Math.min(duration, s.end - clip.start),
            ]),
          ...clip.layers.map((l: Dict) => [
            l.type + ' · ' + l.text,
            l.start,
            l.end ?? duration,
          ]),
        ].map(([n, a, b], i) => (
          <div className="track" key={i}>
            <span
              style={{
                marginLeft: clamp(a / duration) * 100 + '%',
                width: clamp((b - a) / duration) * 100 + '%',
              }}
            >
              {n}
            </span>
          </div>
        ))}
      </section>
    </>
  )
}
