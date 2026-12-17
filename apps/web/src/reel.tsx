/** Reels editor pieces that live inside the project editor shell (pe): clip state with
 *  undo/autosave, the framed preview stage and the four reel panels. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react'
import { api, root, source } from './api'
import { Player } from './player'
import {
  CAPTION_DEFAULTS,
  CaptionStyleEditor,
  CaptionText,
  Field,
  Seg,
  Slider,
  captionAt,
  cssFont,
  fontOptions,
  useFont,
} from './captions'
import { fmt } from './steps'

type Dict = Record<string, any>
type Report = (s: string) => void
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
const r3 = (n: number) => Math.round(n * 1000) / 1000

export const REEL_FORMATS: [string, string, number, number][] = [
  ['9:16', '9:16 Reels', 1080, 1920],
  ['1:1', '1:1', 1080, 1080],
  ['4:5', '4:5 Feed', 1080, 1350],
  ['16:9', '16:9', 1920, 1080],
]

export function normalizeClip(c: Dict): Dict {
  return { ...c, captions: { ...CAPTION_DEFAULTS, ...c.captions } }
}

/* ------------------------------------------------------------------ */
/* Clip state: undo/redo + debounced autosave                           */
/* ------------------------------------------------------------------ */

export type ReelState = ReturnType<typeof useReel>
type Next = Dict | ((c: Dict) => Dict)

export function useReel(p: any, id: string | null, report: Report) {
  const client = useQueryClient()
  const [clip, setClip] = useState<Dict | null>(null)
  const past = useRef<Dict[]>([]),
    future = useRef<Dict[]>([])
  const saved = useRef('')
  const [state, setState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved')
  useEffect(() => {
    const server = id ? p.clip.find((c: Dict) => c.id === id) : null
    const next = server ? normalizeClip(server) : null
    past.current = []
    future.current = []
    saved.current = JSON.stringify(next)
    setClip(next)
    setState('saved')
  }, [id])

  const apply = (cur: Dict, next: Next) => (typeof next === 'function' ? next(cur) : next)
  /** Change with an undo step. `previous` is the state before a live drag started. */
  const commit = useCallback((next: Next, previous?: Dict) => {
    setClip((cur) => {
      if (!cur) return cur
      past.current.push(previous || cur)
      if (past.current.length > 200) past.current.shift()
      future.current = []
      return apply(cur, next)
    })
  }, [])
  /** Change without an undo step (while dragging). */
  const live = useCallback((next: Next) => setClip((cur) => (cur ? apply(cur, next) : cur)), [])
  const undo = useCallback(() => {
    setClip((cur) => {
      const prev = past.current.pop()
      if (!prev || !cur) return cur
      future.current.push(cur)
      return prev
    })
  }, [])
  const redo = useCallback(() => {
    setClip((cur) => {
      const next = future.current.pop()
      if (!next || !cur) return cur
      past.current.push(cur)
      return next
    })
  }, [])

  const ref = useRef(clip)
  ref.current = clip
  const flush = useCallback(async () => {
    const c = ref.current
    if (!c) return true
    const body = JSON.stringify(c)
    if (body === saved.current) return true
    if (!(c.end > c.start)) {
      setState('error')
      report('Kraj reelsa mora biti poslije početka.')
      return false
    }
    setState('saving')
    try {
      await api(root(p) + '/clips/' + c.id, 'PUT', c)
      saved.current = body
      setState(JSON.stringify(ref.current) === body ? 'saved' : 'dirty')
      client.invalidateQueries({ queryKey: ['project', p.id] })
      return true
    } catch (e) {
      setState('error')
      report(String(e))
      return false
    }
  }, [p.id, report, client])
  useEffect(() => {
    if (!clip) return
    if (JSON.stringify(clip) === saved.current) {
      setState((s) => (s === 'dirty' ? 'saved' : s))
      return
    }
    setState('dirty')
    const t = setTimeout(flush, 700)
    return () => clearTimeout(t)
  }, [clip, flush])
  return { clip, commit, live, undo, redo, state, flush }
}

/* ------------------------------------------------------------------ */
/* Layers                                                              */
/* ------------------------------------------------------------------ */

export const LAYER_TYPES: [string, string][] = [
  ['text', 'Tekst'],
  ['title', 'Naslov'],
  ['lower', 'Donja traka'],
  ['gradient', 'Gradijent'],
  ['rect', 'Oblik'],
]

export function newLayer(type: string, start = 0, asset?: string, box?: Dict): Dict {
  const layer: Dict = {
    id: crypto.randomUUID(),
    type,
    text: type === 'lower' ? 'Ime i prezime' : type === 'title' ? 'Naslov' : type === 'text' ? 'Tekst' : '',
    x: 0.08,
    y: type === 'lower' ? 0.66 : 0.12,
    w: type === 'image' ? 0.25 : 0.84,
    h: type === 'image' ? 0.2 : type === 'title' ? 0.14 : 0.1,
    size: type === 'title' ? 84 : 62,
    font: 'Arial',
    color: type === 'rect' ? '#cf596f' : '#ffffff',
    background: '#161821',
    bgOpacity: type === 'lower' ? 0.8 : 0,
    opacity: 1,
    rotation: 0,
    start: r3(Math.max(0, start)),
    end: null,
    outline: 0,
    shadow: type === 'title' ? 3 : 0,
    align: 'center',
    bold: true,
    visible: true,
    uppercase: false,
    outlineColor: '#111111',
    shadowColor: '#000000',
    asset: asset || null,
  }
  if (type === 'gradient') Object.assign(layer, { x: 0, y: 0.5, w: 1, h: 0.5, color: '#000000', opacity: 0.85 })
  return { ...layer, ...box }
}

export function layerName(l: Dict, p: any) {
  if (l.type === 'image') return p.asset.find((a: Dict) => a.id === l.asset)?.name || 'Slika'
  if (l.type === 'gradient') return 'Gradijent'
  if (l.type === 'rect') return 'Oblik'
  return l.text?.split('\n')[0] || 'Tekst'
}

const layerOn = (l: Dict, t: number) => l.visible && l.start <= t && (l.end == null || t < l.end)

/* ------------------------------------------------------------------ */
/* Stage                                                               */
/* ------------------------------------------------------------------ */

type Target = string // 'crop' | 'captions' | layer id

export function ReelStage({
  p,
  clip,
  rows,
  time,
  video,
  target,
  choose,
  reel,
  safe,
  onPlay,
  onPause,
  onSeeked,
}: {
  p: any
  clip: Dict
  rows: Seg[]
  time: number
  video: React.RefObject<HTMLVideoElement | null>
  target: Target
  choose: (t: Target) => void
  reel: ReelState
  safe: boolean
  onPlay: () => void
  onPause: () => void
  onSeeked: () => void
}) {
  const area = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const W = clip.width,
    H = clip.height
  const t = time - clip.start
  const cap = clip.captions
  useFont(cap.font, p.id)
  useEffect(() => {
    const el = area.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const k = Math.min(el.clientWidth / W, el.clientHeight / H)
      setSize({ w: Math.floor(W * k), h: Math.floor(H * k) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [W, H])

  // Paint the framed video into the canvas with the same geometry as the FFmpeg renderer.
  const clipRef = useRef(clip)
  clipRef.current = clip
  useEffect(() => {
    let frame = 0
    const draw = () => {
      const c = clipRef.current,
        v = video.current,
        cv = canvas.current
      const ctx = cv?.getContext('2d')
      if (c && v && cv && ctx) {
        const w = cv.width,
          h = cv.height
        ctx.fillStyle = c.background
        ctx.fillRect(0, 0, w, h)
        if (v.readyState >= 2 && v.videoWidth) {
          const sw = v.videoWidth,
            sh = v.videoHeight
          const paint = (scale: number, x: number, y: number) => {
            const nw = sw * scale,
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
            c.mode === 'crop' ? Math.max(w / sw, h / sh) * c.zoom : Math.min(w / sw, h / sh),
            c.mode === 'crop' ? c.x : 0.5,
            c.mode === 'crop' ? c.y : 0.5,
          )
        }
      }
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [video])

  // Layers come from the server rasterizer (exactly as in the MP4); captions are drawn live in CSS.
  const [img, setImg] = useState('')
  const active = clip.layers.map((l: Dict) => layerOn(l, t))
  const key = JSON.stringify([clip.layers, W, H, active])
  useEffect(() => {
    if (!active.some(Boolean)) {
      setImg('')
      return
    }
    const abort = new AbortController()
    let url = ''
    const timer = setTimeout(async () => {
      try {
        const token = (await api('/session')).token
        const r = await fetch('/api' + root(p) + '/overlay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Studio-Token': token },
          body: JSON.stringify({
            clip: { ...clip, captions: { ...clip.captions, visible: false } },
            time: Math.max(0, Math.min(t, clip.end - clip.start)),
          }),
          signal: abort.signal,
        })
        if (r.ok) {
          url = URL.createObjectURL(await r.blob())
          setImg(url)
        }
      } catch {
        /* best effort */
      }
    }, 60)
    return () => {
      clearTimeout(timer)
      abort.abort()
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }, [key, p.asset])

  // Drag: background pans the crop, handles move (or resize) layers.
  const pointer = useRef<{
    target: Target
    kind: 'move' | 'size'
    sx: number
    sy: number
    item: Dict
    before: Dict
  } | null>(null)
  function down(e: React.PointerEvent, target: Target, kind: 'move' | 'size' = 'move') {
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    choose(target)
    const item = target === 'crop' ? clip : clip.layers.find((l: Dict) => l.id === target)
    pointer.current = { target, kind, sx: e.clientX, sy: e.clientY, item, before: clip }
  }
  function move(e: React.PointerEvent) {
    const d = pointer.current
    if (!d || !size.w) return
    const dx = (e.clientX - d.sx) / size.w,
      dy = (e.clientY - d.sy) / size.h
    if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) < 2) return
    if (d.target === 'crop') {
      if (clip.mode !== 'crop') return
      const m = p.media
      const scale = Math.max(W / (m.width || 1), H / (m.height || 1)) * d.item.zoom
      const extraX = ((m.width || W) * scale) / W - 1,
        extraY = ((m.height || H) * scale) / H - 1
      reel.live((c) => ({
        ...c,
        x: r3(clamp01(d.item.x - (extraX > 0.001 ? dx / extraX : 0))),
        y: r3(clamp01(d.item.y - (extraY > 0.001 ? dy / extraY : 0))),
      }))
      return
    }
    const patch =
      d.kind === 'size'
        ? { w: r3(Math.max(0.02, Math.min(1, d.item.w + dx))), h: r3(Math.max(0.02, Math.min(1, d.item.h + dy))) }
        : { x: r3(clamp01(d.item.x + dx)), y: r3(clamp01(d.item.y + dy)) }
    reel.live((c) => ({ ...c, layers: c.layers.map((l: Dict) => (l.id === d.target ? { ...l, ...patch } : l)) }))
  }
  function up() {
    const d = pointer.current
    pointer.current = null
    if (d) reel.commit((c) => c, d.before)
  }
  const capBefore = useRef<Dict | null>(null)
  const current = cap.visible ? captionAt(rows, time, cap) : null
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const cw = Math.max(1, Math.min(W, Math.round(size.w * dpr))),
    ch = Math.max(1, Math.round((cw * H) / W))
  return (
    <div className="cs-stage-area" ref={area}>
      <div
        className={'cs-stage pe-reel-stage' + (target === 'crop' ? ' framing' : '')}
        ref={stage}
        style={{ width: size.w, height: size.h }}
        onPointerDown={(e) => down(e, 'crop')}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <canvas aria-label="Interaktivni video preview" ref={canvas} width={cw} height={ch} />
        {img && <img className="overlay" alt="" src={img} />}
        {safe && <div className="pe-safe" aria-hidden />}
        {current && (
          <CaptionText
            cap={cap}
            current={current}
            size={size}
            W={W}
            selected={target === 'captions'}
            onSelect={() => choose('captions')}
            onMove={(patch, phase) => {
              if (phase === 'live') {
                if (!capBefore.current) capBefore.current = clip
                reel.live((c) => ({ ...c, captions: { ...c.captions, ...patch } }))
              } else if (capBefore.current) {
                reel.commit((c) => c, capBefore.current)
                capBefore.current = null
              }
            }}
          />
        )}
        {clip.layers.map(
          (l: Dict) =>
            layerOn(l, t) && (
              <div
                key={l.id}
                title={layerName(l, p) + ' · povucite'}
                className={'handle' + (target === l.id ? ' selected' : '')}
                style={{ left: l.x * 100 + '%', top: l.y * 100 + '%', width: l.w * 100 + '%', height: l.h * 100 + '%' }}
                onPointerDown={(e) => down(e, l.id)}
              >
                {target === l.id && (
                  <i className="grip" aria-label="Promijeni veličinu" onPointerDown={(e) => down(e, l.id, 'size')} />
                )}
              </div>
            ),
        )}
      </div>
      <Player
        project={p}
        className="engineVideo"
        ref={video}
        src={source(p)}
        preload="auto"
        onLoadedMetadata={(e) => {
          e.currentTarget.currentTime = time
        }}
        onPlay={onPlay}
        onPause={onPause}
        onSeeked={onSeeked}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Panels                                                              */
/* ------------------------------------------------------------------ */

function Sec({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="pe-sec">
      <h4>{title}</h4>
      {hint && <p className="pe-hint">{hint}</p>}
      {children}
    </section>
  )
}

export function ClipPanel({
  p,
  reel,
  report,
}: {
  p: any
  reel: ReelState
  report: Report
}) {
  const clip = reel.clip!
  const set = (patch: Dict) => reel.commit((c) => ({ ...c, ...patch }))
  const duration = p.media.duration as number
  const [name, setName] = useState('')
  const client = useQueryClient()
  const fmtKey = REEL_FORMATS.find(([, , w, h]) => w === clip.width && h === clip.height)?.[0]
  const bound = (start: number, end: number) => {
    start = r3(Math.max(0, Math.min(start, duration - 0.5)))
    end = r3(Math.min(duration, Math.max(end, start + 0.5)))
    set({ start, end })
  }
  return (
    <div className="pe-body">
      <Sec title="Naziv">
        <input aria-label="Naziv reelsa" value={clip.title} onChange={(e) => set({ title: e.target.value || 'Reels' })} />
      </Sec>
      <Sec
        title={'Trajanje · ' + fmt(clip.end - clip.start)}
        hint="Povucite rubove reelsa na timeline-u ili postavite playhead i pritisnite I (početak) / O (kraj)."
      >
        <div className="pe-range">
          <label>
            <span>Početak (s)</span>
            <input
              type="number"
              aria-label="Početak reelsa (s)"
              step="0.1"
              min={0}
              value={Math.round(clip.start * 100) / 100}
              onChange={(e) => bound(+e.target.value, clip.end)}
            />
          </label>
          <label>
            <span>Kraj (s)</span>
            <input
              type="number"
              aria-label="Kraj reelsa (s)"
              step="0.1"
              max={duration}
              value={Math.round(clip.end * 100) / 100}
              onChange={(e) => bound(clip.start, +e.target.value)}
            />
          </label>
        </div>
        <div className="pe-row">
          <button className="pe-ghost sm" onClick={() => bound(clip.start - 5, clip.end)} disabled={clip.start <= 0}>
            <Plus size={13} /> 5 s prije
          </button>
          <button className="pe-ghost sm" onClick={() => bound(clip.start, clip.end + 5)} disabled={clip.end >= duration}>
            <Plus size={13} /> 5 s poslije
          </button>
          {clip.social?.start != null && (clip.social.start !== clip.start || clip.social.end !== clip.end) && (
            <button className="pe-ghost sm" onClick={() => bound(clip.social.start, clip.social.end)}>
              <RotateCcw size={13} /> Prijedlog
            </button>
          )}
        </div>
      </Sec>
      <Sec title="Format">
        <div className="pe-chips" role="radiogroup" aria-label="Format reelsa">
          {REEL_FORMATS.map(([k, n, width, height]) => (
            <button key={k} role="radio" aria-checked={fmtKey === k} onClick={() => set({ width, height })}>
              {n}
            </button>
          ))}
        </div>
      </Sec>
      <Sec title="Kadar" hint="U načinu izrezivanja povucite video na pregledu da pomjerite kadar.">
        <div className="pe-seg" role="radiogroup" aria-label="Kadriranje">
          {[
            ['crop', 'Izreži'],
            ['blur', 'Zamućena pozadina'],
            ['color', 'Boja'],
          ].map(([k, n]) => (
            <button key={k} role="radio" aria-checked={clip.mode === k} onClick={() => set({ mode: k })}>
              {n}
            </button>
          ))}
        </div>
        {clip.mode === 'crop' && (
          <>
            <Slider label="Horizontalni kadar" value={Math.round(clip.x * 100)} min={0} max={100} unit="%" onChange={(v) => set({ x: v / 100 })} />
            <Slider label="Vertikalni kadar" value={Math.round(clip.y * 100)} min={0} max={100} unit="%" onChange={(v) => set({ y: v / 100 })} />
            <Slider label="Zoom" value={clip.zoom} min={1} max={4} step={0.05} unit="×" onChange={(v) => set({ zoom: v })} />
            <button className="pe-ghost sm" onClick={() => set({ x: 0.5, y: 0.5, zoom: 1 })}>
              <RotateCcw size={13} /> Centriraj kadar
            </button>
          </>
        )}
        {clip.mode !== 'crop' && (
          <Field label="Boja pozadine">
            <input type="color" value={clip.background} onChange={(e) => set({ background: e.target.value })} />
          </Field>
        )}
      </Sec>
      <Sec title="Predlošci izgleda" hint="Sačuvajte kadar, titlove i layere kao predložak za druge reelse.">
        {p.preset.length > 0 && (
          <select
            aria-label="Primijeni predložak"
            value=""
            onChange={(e) => {
              const t = p.preset.find((x: Dict) => x.id === e.target.value)
              if (t) reel.commit((c) => normalizeClip({ ...c, ...t.style }))
            }}
          >
            <option value="">Primijeni predložak…</option>
            {p.preset.map((v: Dict) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        )}
        <div className="pe-row pe-inline">
          <input aria-label="Naziv predloška" placeholder="Naziv predloška" value={name} onChange={(e) => setName(e.target.value)} />
          <button
            className="pe-ghost sm"
            disabled={!name.trim()}
            onClick={async () => {
              try {
                await reel.flush()
                await api(root(p) + '/presets', 'POST', { name, clip: reel.clip })
                setName('')
                client.invalidateQueries({ queryKey: ['project', p.id] })
                report('Predložak je sačuvan.')
              } catch (e) {
                report(String(e))
              }
            }}
          >
            Sačuvaj
          </button>
        </div>
      </Sec>
    </div>
  )
}

export function CaptionsPanel({ p, reel, studio }: { p: any; reel: ReelState; studio?: Dict }) {
  const clip = reel.clip!
  const setCap = (patch: Dict) => reel.commit((c) => ({ ...c, captions: { ...c.captions, ...patch } }))
  return (
    <div className="pe-body">
      <Sec title="Titlovi reelsa" hint="Tekst titlova dolazi iz koraka 2; ovdje birate kako izgledaju u ovom reelsu.">
        <label className="pe-check">
          <input type="checkbox" checked={clip.captions.visible} onChange={(e) => setCap({ visible: e.target.checked })} />
          <span>Prikaži titlove</span>
        </label>
        {studio && (
          <button className="pe-ghost sm" onClick={() => setCap({ ...studio.captions, visible: true })}>
            Preuzmi stil iz glavnog editora
          </button>
        )}
      </Sec>
      <CaptionStyleEditor cap={clip.captions} setCap={setCap} p={p} />
    </div>
  )
}

const KINDS: [string, string, string][] = [
  ['intro', 'Intro', '.mp4,.mov,.webm,.mkv'],
  ['outro', 'Outro', '.mp4,.mov,.webm,.mkv'],
  ['overlay', 'Overlay', '.png,.jpg,.jpeg'],
  ['font', 'Fontovi', '.ttf,.otf'],
]

export function useCatalog() {
  return useQuery({ queryKey: ['catalog'], queryFn: () => api('/catalog'), staleTime: 30_000 })
}

/** Duration of an intro/outro value stored on a clip (project asset id or builtin:outro). */
export function bumperLength(p: any, value: string | null | undefined, catalog?: Dict[]) {
  if (!value) return 0
  if (value === 'builtin:outro') return catalog?.find((i) => i.id === value)?.duration || 3
  return p.asset.find((a: Dict) => a.id === value)?.duration || 3
}
export function bumperName(p: any, value: string | null | undefined) {
  if (!value) return ''
  if (value === 'builtin:outro') return 'ReelsPipeline outro'
  return p.asset.find((a: Dict) => a.id === value)?.name || 'Video'
}

export function LibraryPanel({
  p,
  reel,
  report,
  time,
  choose,
}: {
  p: any
  reel: ReelState
  report: Report
  time: number
  choose: (t: string) => void
}) {
  const clip = reel.clip!
  const client = useQueryClient()
  const q = useCatalog()
  const [kind, setKind] = useState('intro')
  const [busy, setBusy] = useState('')
  const items: Dict[] = (q.data || []).filter((i: Dict) => i.kind === kind)
  const accept = KINDS.find(([k]) => k === kind)![2]

  async function use(item: Dict) {
    setBusy(item.id)
    try {
      const a = await api(root(p) + '/catalog/' + encodeURIComponent(item.id), 'POST')
      await client.invalidateQueries({ queryKey: ['project', p.id] })
      if (item.kind === 'intro' || item.kind === 'outro') {
        reel.commit((c) => ({ ...c, [item.kind]: a.id }))
        report((item.kind === 'intro' ? 'Intro' : 'Outro') + ': ' + item.name)
      } else if (item.kind === 'font') {
        reel.commit((c) => ({ ...c, captions: { ...c.captions, font: a.id } }))
        report('Font titlova: ' + item.name)
      } else {
        const box = await imageBox('/api/catalog/' + encodeURIComponent(item.id) + '/file', clip)
        const l = newLayer('image', Math.max(0, time - clip.start), a.id, box)
        reel.commit((c) => ({ ...c, layers: [...c.layers, l] }))
        choose(l.id)
      }
    } catch (e) {
      report(String(e))
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="pe-body">
      <Sec title="Na ovom reelsu">
        <ul className="pe-bumpers">
          {(['intro', 'outro'] as const).map((k) => (
            <li key={k}>
              <Film size={14} />
              <span>
                <b>{k === 'intro' ? 'Intro' : 'Outro'}</b>
                <small>{clip[k] ? bumperName(p, clip[k]) + ' · ' + fmt(bumperLength(p, clip[k], q.data)) : 'nije odabran'}</small>
              </span>
              {clip[k] && (
                <button
                  className="pe-icon"
                  aria-label={'Ukloni ' + k}
                  onClick={() => reel.commit((c) => ({ ...c, [k]: null }))}
                >
                  <X size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
        <p className="pe-hint">Intro i outro se dodaju u finalni MP4 prije i poslije isječka.</p>
      </Sec>
      <Sec title="Biblioteka" hint="Zajednička za sve projekte. Klik na stavku je dodaje u ovaj reels.">
        <div className="pe-seg" role="tablist" aria-label="Vrsta resursa">
          {KINDS.map(([k, n]) => (
            <button key={k} role="tab" aria-selected={kind === k} aria-checked={kind === k} onClick={() => setKind(k)}>
              {n}
            </button>
          ))}
        </div>
        <label className="pe-upload">
          <Upload size={14} /> Dodaj u biblioteku
          <input
            type="file"
            accept={accept}
            aria-label={'Dodaj u biblioteku: ' + kind}
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              setBusy('upload')
              try {
                await api('/catalog?name=' + encodeURIComponent(f.name) + '&kind=' + kind, 'POST', f, true)
                await client.invalidateQueries({ queryKey: ['catalog'] })
                report('Dodano u biblioteku: ' + f.name)
              } catch (err) {
                report(String(err))
              } finally {
                setBusy('')
              }
            }}
          />
        </label>
        {busy === 'upload' && <p className="pe-hint">Učitavanje…</p>}
        {!items.length && !q.isLoading && <p className="pe-hint">Još nema stavki ove vrste.</p>}
        <ul className="pe-library">
          {items.map((item) => {
            const chosen =
              (kind === 'intro' || kind === 'outro') &&
              (clip[kind] === item.id || p.asset.find((a: Dict) => a.id === clip[kind])?.catalog === item.id)
            return (
              <li key={item.id} className={chosen ? 'on' : ''}>
                <button className="pe-lib-item" onClick={() => use(item)} disabled={!!busy} aria-label={'Dodaj ' + item.name}>
                  {item.type === 'font' ? (
                    <FontTile id={item.id} />
                  ) : (
                    <img src={'/api/catalog/' + encodeURIComponent(item.id) + '/thumbnail'} alt="" loading="lazy" />
                  )}
                  {item.duration && <em>{fmt(item.duration)}</em>}
                  {busy === item.id && <em className="busy">…</em>}
                </button>
                <span title={item.name}>{item.name}</span>
                {!item.builtin && (
                  <button
                    className="pe-icon"
                    aria-label={'Obriši iz biblioteke ' + item.name}
                    onClick={async () => {
                      if (!confirm('Obrisati „' + item.name + '” iz biblioteke? Projekti koji ga koriste zadržavaju svoju kopiju.')) return
                      try {
                        await api('/catalog/' + encodeURIComponent(item.id), 'DELETE')
                        await client.invalidateQueries({ queryKey: ['catalog'] })
                      } catch (e) {
                        report(String(e))
                      }
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </Sec>
    </div>
  )
}

function FontTile({ id }: { id: string }) {
  useFont('lib:' + id, '')
  return (
    <span className="pe-font-tile" style={{ fontFamily: cssFont('lib:' + id) }}>
      Aa
    </span>
  )
}

/** Layer box for an overlay image: full frame for large images, otherwise a logo-sized box. */
function imageBox(url: string, clip: Dict): Promise<Dict> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const iw = img.naturalWidth,
        ih = img.naturalHeight
      if (iw >= clip.width * 0.6) return resolve({ x: 0, y: 0, w: 1, h: 1 })
      const w = Math.min(0.4, iw / clip.width)
      const h = Math.min(0.4, (w * clip.width * ih) / iw / clip.height)
      resolve({ x: r3(0.92 - w), y: 0.05, w: r3(w), h: r3(h) })
    }
    img.onerror = () => resolve({})
    img.src = url
  })
}

export function LayersPanel({
  p,
  reel,
  target,
  choose,
  time,
}: {
  p: any
  reel: ReelState
  target: string
  choose: (t: string) => void
  time: number
}) {
  const clip = reel.clip!
  const length = clip.end - clip.start
  const at = Math.max(0, Math.min(length - 0.1, time - clip.start))
  const layer = clip.layers.find((l: Dict) => l.id === target)
  const set = (patch: Dict) =>
    reel.commit((c) => ({ ...c, layers: c.layers.map((l: Dict) => (l.id === target ? { ...l, ...patch } : l)) }))
  const add = (type: string) => {
    const l = newLayer(type, at)
    reel.commit((c) => ({ ...c, layers: [...c.layers, l] }))
    choose(l.id)
  }
  const order = (dir: number) =>
    reel.commit((c) => {
      const ls = [...c.layers],
        i = ls.findIndex((l) => l.id === target),
        j = i + dir
      if (i < 0 || j < 0 || j >= ls.length) return c
      ;[ls[i], ls[j]] = [ls[j], ls[i]]
      return { ...c, layers: ls }
    })
  return (
    <div className="pe-body">
      <Sec title="Dodaj layer" hint="Layer počinje na poziciji playheada. Slike i logo dodajte iz biblioteke.">
        <div className="pe-addgrid">
          {LAYER_TYPES.map(([k, n]) => (
            <button key={k} className="pe-ghost sm" onClick={() => add(k)}>
              {k === 'rect' ? <Square size={13} /> : k === 'gradient' ? <ImageIcon size={13} /> : <Type size={13} />} {n}
            </button>
          ))}
        </div>
      </Sec>
      <Sec title={'Layeri · ' + clip.layers.length}>
        {!clip.layers.length && <p className="pe-hint">Još nema layera.</p>}
        <ul className="pe-layers">
          {[...clip.layers].reverse().map((l: Dict) => (
            <li key={l.id} className={target === l.id ? 'on' : ''}>
              <button className="pe-layer-name" onClick={() => choose(l.id)}>
                <span className={'pe-swatch t-' + l.type} />
                {layerName(l, p)}
                <small>
                  {fmt(l.start)} – {fmt(l.end ?? length)}
                </small>
              </button>
              <button
                className="pe-icon"
                aria-label={(l.visible ? 'Sakrij ' : 'Prikaži ') + layerName(l, p)}
                onClick={() =>
                  reel.commit((c) => ({
                    ...c,
                    layers: c.layers.map((x: Dict) => (x.id === l.id ? { ...x, visible: !x.visible } : x)),
                  }))
                }
              >
                {l.visible ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
            </li>
          ))}
        </ul>
      </Sec>
      {layer && (
        <Sec title={'Postavke · ' + layerName(layer, p)}>
          <div className="pe-row">
            <button className="pe-icon" aria-label="Ispred" title="Pomjeri ispred" onClick={() => order(1)}>
              <ArrowUp size={14} />
            </button>
            <button className="pe-icon" aria-label="Iza" title="Pomjeri iza" onClick={() => order(-1)}>
              <ArrowDown size={14} />
            </button>
            <button
              className="pe-icon"
              aria-label="Dupliciraj layer"
              onClick={() => {
                const l = { ...layer, id: crypto.randomUUID() }
                reel.commit((c) => ({ ...c, layers: [...c.layers, l] }))
                choose(l.id)
              }}
            >
              <Copy size={14} />
            </button>
            <button
              className="pe-icon"
              aria-label="Obriši layer"
              onClick={() => {
                reel.commit((c) => ({ ...c, layers: c.layers.filter((l: Dict) => l.id !== target) }))
                choose('crop')
              }}
            >
              <Trash2 size={14} />
            </button>
          </div>
          {!['image', 'rect', 'gradient'].includes(layer.type) && (
            <Field label="Sadržaj layera">
              <textarea aria-label="Sadržaj layera" rows={2} value={layer.text} onChange={(e) => set({ text: e.target.value })} />
            </Field>
          )}
          <div className="pe-range">
            <label>
              <span>Pojavljivanje (s)</span>
              <input
                type="number"
                step="0.1"
                min={0}
                aria-label="Pojavljivanje (s)"
                value={Math.round(layer.start * 100) / 100}
                onChange={(e) => {
                  const v = Math.max(0, Math.min(length - 0.1, +e.target.value))
                  set({ start: v, end: layer.end != null && layer.end <= v ? null : layer.end })
                }}
              />
            </label>
            <label>
              <span>Nestajanje (s)</span>
              <input
                type="number"
                step="0.1"
                aria-label="Nestajanje (s)"
                value={Math.round((layer.end ?? length) * 100) / 100}
                onChange={(e) => {
                  const v = +e.target.value
                  set({ end: v >= length ? null : Math.max(layer.start + 0.1, v) })
                }}
              />
            </label>
          </div>
          <div className="cs-grid2 cs-pair">
            <Slider label="X" value={Math.round(layer.x * 100)} min={0} max={100} unit="%" onChange={(v) => set({ x: v / 100 })} />
            <Slider label="Y" value={Math.round(layer.y * 100)} min={0} max={100} unit="%" onChange={(v) => set({ y: v / 100 })} />
            <Slider label="Širina" value={Math.round(layer.w * 100)} min={2} max={100} unit="%" onChange={(v) => set({ w: v / 100 })} />
            <Slider label="Visina" value={Math.round(layer.h * 100)} min={2} max={100} unit="%" onChange={(v) => set({ h: v / 100 })} />
          </div>
          <Slider label="Prozirnost" value={Math.round(layer.opacity * 100)} min={0} max={100} unit="%" onChange={(v) => set({ opacity: v / 100 })} />
          <Slider label="Rotacija" value={layer.rotation} min={-180} max={180} unit="°" onChange={(v) => set({ rotation: v })} />
          {layer.type !== 'image' && (
            <div className="cs-grid2">
              <Field label="Boja">
                <input type="color" value={layer.color} onChange={(e) => set({ color: e.target.value })} />
              </Field>
              {!['rect', 'gradient'].includes(layer.type) && (
                <Field label="Pozadina">
                  <input type="color" value={layer.background} onChange={(e) => set({ background: e.target.value })} />
                </Field>
              )}
            </div>
          )}
          {!['image', 'rect', 'gradient'].includes(layer.type) && (
            <>
              <div className="cs-grid2">
                <Field label="Font">
                  <select value={layer.font} onChange={(e) => set({ font: e.target.value })}>
                    {fontOptions(p).map(([k, n]) => (
                      <option key={k} value={k}>
                        {n}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Poravnanje">
                  <select value={layer.align} onChange={(e) => set({ align: e.target.value })}>
                    <option value="left">Lijevo</option>
                    <option value="center">Centar</option>
                    <option value="right">Desno</option>
                  </select>
                </Field>
                <label className="cs-check">
                  <input type="checkbox" checked={layer.bold} onChange={(e) => set({ bold: e.target.checked })} />
                  Podebljano
                </label>
                <label className="cs-check">
                  <input type="checkbox" checked={!!layer.uppercase} onChange={(e) => set({ uppercase: e.target.checked })} />
                  VELIKA SLOVA
                </label>
              </div>
              <Slider label="Veličina fonta" value={layer.size} min={12} max={220} unit=" px" onChange={(v) => set({ size: v })} />
              <Slider label="Prozirnost pozadine" value={Math.round(layer.bgOpacity * 100)} min={0} max={100} unit="%" onChange={(v) => set({ bgOpacity: v / 100 })} />
              <div className="cs-grid2 cs-pair">
                <Slider label="Obrub" value={layer.outline} min={0} max={18} onChange={(v) => set({ outline: v })} />
                <Slider label="Sjena" value={layer.shadow} min={0} max={32} onChange={(v) => set({ shadow: v })} />
              </div>
            </>
          )}
        </Sec>
      )}
    </div>
  )
}
