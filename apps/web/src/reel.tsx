/** Reels editor pieces that live inside the project editor shell (pe): clip state with
 *  undo/autosave, the framed preview stage and the four reel panels. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Film,
  GripVertical,
  Image as ImageIcon,
  RotateCcw,
  Rows3,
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
  ColorRow,
  Field,
  Seg,
  Segmented,
  Slider,
  Toggle,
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

/** Counts edits across captions and reels, so undo in the reels editor follows the order they were made in. */
export const edits = { n: 0 }
/** State before (or after, for redo) the edit number `at`. */
export type Step<T> = { value: T; at: number }

export type ReelState = ReturnType<typeof useReel>
type Next = Dict | ((c: Dict) => Dict)

export function useReel(p: any, id: string | null, report: Report) {
  const client = useQueryClient()
  const [clip, setClip] = useState<Dict | null>(null)
  const past = useRef<Step<Dict>[]>([]),
    future = useRef<Step<Dict>[]>([])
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
    const at = ++edits.n
    setClip((cur) => {
      if (!cur) return cur
      past.current.push({ value: previous || cur, at })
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
      future.current.push({ value: cur, at: prev.at })
      return prev.value
    })
  }, [])
  const redo = useCallback(() => {
    setClip((cur) => {
      const next = future.current.pop()
      if (!next || !cur) return cur
      past.current.push({ value: cur, at: next.at })
      return next.value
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
  return { clip, commit, live, undo, redo, past, future, state, flush }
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
  clean,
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
  /** Hide selection frames to see the picture exactly as it will be rendered. */
  clean?: boolean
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
    const player = video.current
    if (!player) return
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
    }
    // Render once for an edit or seek. Decode callbacks avoid redrawing the
    // same frame at monitor refresh rate while the editor is paused.
    const next = () => {
      draw()
      frame = player.requestVideoFrameCallback(next)
    }
    if (typeof player.requestVideoFrameCallback === 'function') next()
    else {
      draw()
      player.addEventListener('timeupdate', draw)
    }
    player.addEventListener('seeked', draw)
    player.addEventListener('loadeddata', draw)
    return () => {
      if (frame) player.cancelVideoFrameCallback(frame)
      player.removeEventListener('timeupdate', draw)
      player.removeEventListener('seeked', draw)
      player.removeEventListener('loadeddata', draw)
    }
  }, [video, size.w, size.h, W, H, clip.mode, clip.x, clip.y, clip.zoom, clip.background])

  // Layers come from the server rasterizer (exactly as in the MP4); captions are drawn live in CSS.
  const [img, setImg] = useState('')
  const [overlayError, setOverlayError] = useState(false)
  const active = clip.layers.map((l: Dict) => layerOn(l, t))
  const key = JSON.stringify([clip.layers, W, H, active])
  useEffect(() => {
    setOverlayError(false)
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
        if (!r.ok) throw Error('overlay')
        const image = await r.blob()
        if (abort.signal.aborted) return
        url = URL.createObjectURL(image)
        setImg(url)
      } catch {
        if (!abort.signal.aborted) {
          setImg('')
          setOverlayError(true)
        }
      }
    }, 60)
    return () => {
      clearTimeout(timer)
      abort.abort()
      if (url) URL.revokeObjectURL(url)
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
    // A plain click only selects; it must not add an empty undo step.
    if (d && clip !== d.before) reel.commit((c) => c, d.before)
  }
  const capBefore = useRef<Dict | null>(null)
  const current = cap.visible ? captionAt(rows, time, cap) : null
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const cw = Math.max(1, Math.min(W, Math.round(size.w * dpr))),
    ch = Math.max(1, Math.round((cw * H) / W))
  return (
    <div className="cs-stage-area" ref={area}>
      <div
        className={'cs-stage pe-reel-stage' + (target === 'crop' ? ' framing' : '') + (clean ? ' clean' : '')}
        ref={stage}
        style={{ width: size.w, height: size.h }}
        onPointerDown={(e) => down(e, 'crop')}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <canvas aria-label="Interaktivni video preview" ref={canvas} width={cw} height={ch} />
        {overlayError && <p role="alert" className="notice">Pregled layera nije dostupan. Provjerite datoteke projekta i ponovo otvorite reels.</p>}
        {img && <img className="overlay" alt="" src={img} onError={() => setOverlayError(true)} />}
        {safe && <div className="pe-safe" aria-hidden />}
        {current && (
          <CaptionText
            cap={cap}
            current={current}
            size={size}
            W={W}
            selected={!clean && target === 'captions'}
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
        {!clean &&
          clip.layers.map(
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

function Sec({
  title,
  hint,
  aside,
  id,
  children,
}: {
  title?: string
  hint?: string
  aside?: React.ReactNode
  id?: string
  children?: React.ReactNode
}) {
  return (
    <section className="st-group pe-group" id={id}>
      {(title || aside) && (
        <div className="pe-group-head">
          {title && <span className="st-group-title">{title}</span>}
          {aside}
        </div>
      )}
      {hint && <p className="pe-hint">{hint}</p>}
      {children}
    </section>
  )
}

export function ClipPanel({
  p,
  reel,
  report,
  time,
}: {
  p: any
  reel: ReelState
  report: Report
  time: number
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
  const suggested = clip.social?.start != null && (clip.social.start !== clip.start || clip.social.end !== clip.end)
  return (
    <div className="pe-body">
      <Sec title="Naziv">
        <input aria-label="Naziv reelsa" value={clip.title} onChange={(e) => set({ title: e.target.value || 'Reels' })} />
      </Sec>
      <Sec
        title="Trajanje"
        aside={<b className="pe-badge">{fmt(clip.end - clip.start)}</b>}
        hint="Rubove možete povući i na timeline-u, ili ih postaviti na playhead tipkama I i O."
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
          <div className="pe-mini">
            <button
              className="pe-ghost sm"
              title="Reels počinje 5 s ranije"
              aria-label="Počni 5 s ranije"
              onClick={() => bound(clip.start - 5, clip.end)}
              disabled={clip.start <= 0}
            >
              ← 5 s
            </button>
            <button
              className="pe-ghost sm"
              title="Početak na playheadu (I)"
              aria-label="Početak na playheadu"
              onClick={() => (time < clip.end - 0.5 ? bound(time, clip.end) : report('Playhead mora biti prije kraja reelsa.'))}
            >
              Playhead
            </button>
          </div>
          <div className="pe-mini">
            <button
              className="pe-ghost sm"
              title="Reels završava 5 s kasnije"
              aria-label="Završi 5 s kasnije"
              onClick={() => bound(clip.start, clip.end + 5)}
              disabled={clip.end >= duration}
            >
              5 s →
            </button>
            <button
              className="pe-ghost sm"
              title="Kraj na playheadu (O)"
              aria-label="Kraj na playheadu"
              onClick={() => (time > clip.start + 0.5 ? bound(clip.start, time) : report('Playhead mora biti poslije početka reelsa.'))}
            >
              Playhead
            </button>
          </div>
        </div>
        {suggested && (
          <button className="pe-ghost sm" onClick={() => bound(clip.social.start, clip.social.end)}>
            <RotateCcw size={13} /> Vrati na prijedlog ({fmt(clip.social.end - clip.social.start)})
          </button>
        )}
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
      <Sec title="Kadar" hint={clip.mode === 'crop' ? 'Povucite video na pregledu da pomjerite kadar.' : undefined}>
        <Segmented
          label="Kadriranje"
          value={clip.mode}
          set={(mode) => set({ mode })}
          options={[
            ['crop', 'Izreži'],
            ['blur', 'Zamućeno'],
            ['color', 'Boja'],
          ]}
        />
        {clip.mode === 'crop' && (
          <>
            <Slider label="Horizontalni kadar" value={clip.x * 100} min={0} max={100} fine={0.1} unit="%" onChange={(v) => set({ x: v / 100 })} />
            <Slider label="Vertikalni kadar" value={clip.y * 100} min={0} max={100} fine={0.1} unit="%" onChange={(v) => set({ y: v / 100 })} />
            <Slider label="Zoom" value={clip.zoom} min={1} max={4} step={0.05} fine={0.01} unit="×" onChange={(v) => set({ zoom: v })} />
            <button className="pe-ghost sm" onClick={() => set({ x: 0.5, y: 0.5, zoom: 1 })}>
              <RotateCcw size={13} /> Centriraj kadar
            </button>
          </>
        )}
        {clip.mode !== 'crop' && (
          <ColorRow label="Boja pozadine" value={clip.background} onChange={(v) => set({ background: v })} />
        )}
      </Sec>
      <Sec title="Predlošci izgleda" hint="Sačuvajte kadar, titlove i layere i primijenite ih na druge reelse.">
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
          <input aria-label="Naziv predloška" placeholder="Naziv novog predloška" value={name} onChange={(e) => setName(e.target.value)} />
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

export function CaptionsPanel({
  p,
  reel,
  studio,
  editText,
}: {
  p: any
  reel: ReelState
  studio?: Dict
  editText: () => void
}) {
  const clip = reel.clip!
  const setCap = (patch: Dict) => reel.commit((c) => ({ ...c, captions: { ...c.captions, ...patch } }))
  return (
    <div className="pe-body">
      <Sec hint="Ovdje birate kako titlovi izgledaju u ovom reelsu.">
        <button className="pe-ghost sm" onClick={editText}>
          <Type size={13} /> Uredi tekst titlova
        </button>
        <div className="st-line">
          <span>Titlovi na reelsu</span>
          <Toggle label={clip.captions.visible ? 'Prikazani' : 'Skriveni'} on={clip.captions.visible} set={(visible) => setCap({ visible })} />
        </div>
        {studio && (
          <button className="pe-ghost sm" onClick={() => setCap({ ...studio.captions, visible: true })}>
            Preuzmi stil iz glavnog editora
          </button>
        )}
      </Sec>
      {clip.captions.visible && <CaptionStyleEditor cap={clip.captions} setCap={setCap} p={p} />}
    </div>
  )
}

const KINDS: [string, string, string, string][] = [
  ['intro', 'Intro', '.mp4,.mov,.webm,.mkv', 'Klik postavlja intro ovog reelsa.'],
  ['outro', 'Outro', '.mp4,.mov,.webm,.mkv', 'Klik postavlja outro ovog reelsa.'],
  ['overlay', 'Overlay', '.png,.jpg,.jpeg', 'Klik dodaje sliku kao layer na vrh, preko cijelog reelsa.'],
  ['font', 'Fontovi', '.ttf,.otf', 'Klik postavlja font titlova ovog reelsa.'],
]
export const LIB_KIND = 'reels.libKind'

export function useCatalog() {
  return useQuery({ queryKey: ['catalog'], queryFn: () => api('/catalog'), staleTime: 30_000 })
}

/** Duration of an intro/outro value stored on a clip (project asset id or builtin:outro). */
export function bumperLength(p: any, value: string | null | undefined, catalog?: Dict[]) {
  if (!value) return 0
  if (value === 'builtin:outro') return catalog?.find((i) => i.id === value)?.duration || 4
  return p.asset.find((a: Dict) => a.id === value)?.duration || 3
}
export function bumperName(p: any, value: string | null | undefined) {
  if (!value) return ''
  if (value === 'builtin:outro') return 'Hvala na gledanju'
  return p.asset.find((a: Dict) => a.id === value)?.name || 'Video'
}
/** Library item a project asset (or builtin value) was copied from, for thumbnails. */
const catalogOf = (p: any, value: string | null | undefined) => {
  if (value?.startsWith('builtin:')) return value
  const asset = p.asset.find((a: Dict) => a.id === value)
  // Copies from the previous library have different artwork under the same catalog ID.
  if (asset?.catalog?.startsWith('builtin:') && !asset.catalogRevision) return null
  return asset?.catalog
}
const thumb = (id: string) => '/api/catalog/' + encodeURIComponent(id) + '/thumbnail'

export function LibraryPanel({
  p,
  reel,
  report,
  choose,
}: {
  p: any
  reel: ReelState
  report: Report
  choose: (t: string) => void
}) {
  const clip = reel.clip!
  const client = useQueryClient()
  const q = useCatalog()
  const [kind, setKindState] = useState(() => sessionStorage.getItem(LIB_KIND) || 'overlay')
  const setKind = (k: string) => {
    sessionStorage.setItem(LIB_KIND, k)
    setKindState(k)
  }
  const [busy, setBusy] = useState('')
  const items: Dict[] = (q.data || []).filter((i: Dict) => i.kind === kind)
  const [, , accept, hint] = KINDS.find(([k]) => k === kind) || KINDS[2]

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
        const l = newLayer('image', 0, a.id, box)
        reel.commit((c) => ({ ...c, layers: [...c.layers, l] }))
        report('Layer je dodan na vrh: ' + item.name)
        choose(l.id)
        reveal()
      }
    } catch (e) {
      report(String(e))
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="pe-body">
      <Sec title="Intro i outro" hint="Dodaju se u finalni MP4 prije i poslije isječka.">
        <div className="pe-slots">
          {(['intro', 'outro'] as const).map((k) => {
            const value = clip[k]
            const cat = catalogOf(p, value)
            return (
              <div key={k} className={'pe-slot' + (value ? ' on' : '')}>
                <button className="pe-slot-pick" onClick={() => setKind(k)} title={'Odaberi ' + k + ' iz biblioteke'}>
                  {cat ? <img src={thumb(cat)} alt="" /> : <Film size={18} />}
                </button>
                <span>
                  <b>{k === 'intro' ? 'Intro' : 'Outro'}</b>
                  <small>{value ? bumperName(p, value) + ' · ' + fmt(bumperLength(p, value, q.data)) : 'Nije odabran'}</small>
                </span>
                {value && (
                  <button className="pe-icon" aria-label={'Ukloni ' + k} onClick={() => reel.commit((c) => ({ ...c, [k]: null }))}>
                    <X size={14} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </Sec>
      <Sec title="Biblioteka" aside={<small className="pe-muted">za sve projekte</small>}>
        <div className="st-tabs" role="tablist" aria-label="Vrsta resursa">
          {KINDS.map(([k, n]) => (
            <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)}>
              {n}
            </button>
          ))}
        </div>
        <p className="pe-hint">{hint}</p>
        {!items.length && !q.isLoading && <p className="pe-hint">Još nema stavki ove vrste.</p>}
        <ul className="pe-library">
          {items.map((item) => {
            const chosen = (kind === 'intro' || kind === 'outro') && catalogOf(p, clip[kind]) === item.id
            return (
              <li key={item.id} className={chosen ? 'on' : ''}>
                <button className="pe-lib-item" onClick={() => use(item)} disabled={!!busy} aria-label={'Dodaj ' + item.name}>
                  {item.type === 'font' ? <FontTile id={item.id} /> : <img src={thumb(item.id)} alt="" loading="lazy" />}
                  {item.duration && <em>{fmt(item.duration)}</em>}
                  {busy === item.id && <em className="busy">…</em>}
                  {chosen && <em className="pick">Na reelsu</em>}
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
        <label className="pe-upload">
          <Upload size={14} /> {busy === 'upload' ? 'Učitavanje…' : 'Dodaj u biblioteku'}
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

/** Small preview of a layer for the stack list. */
function LayerThumb({ l, p }: { l: Dict; p: any }) {
  if (l.type === 'image' && p.asset.some((a: Dict) => a.id === l.asset))
    return <img className="pe-lthumb" src={'/api' + root(p) + '/assets/' + encodeURIComponent(l.asset)} alt="" />
  const style: React.CSSProperties =
    l.type === 'gradient'
      ? { background: `linear-gradient(rgba(255,255,255,.06), ${l.color})` }
      : l.type === 'rect'
        ? { background: l.color }
        : {}
  return (
    <span className={'pe-lthumb t-' + l.type} style={style}>
      {TEXT_TYPES.includes(l.type) && <Type size={12} />}
      {l.type === 'image' && <ImageIcon size={12} />}
    </span>
  )
}

const TEXT_TYPES = ['text', 'title', 'lower']
/** Bring the selected layer's settings into view (after adding a layer). */
export const reveal = () =>
  setTimeout(() => document.getElementById('pe-inspector')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 80)

export function LayersPanel({
  p,
  reel,
  target,
  choose,
  time,
  openLibrary,
}: {
  p: any
  reel: ReelState
  target: string
  choose: (t: string) => void
  time: number
  openLibrary: () => void
}) {
  const clip = reel.clip!
  const length = clip.end - clip.start
  const at = r3(Math.max(0, Math.min(length - 0.1, time - clip.start)))
  const layer = clip.layers.find((l: Dict) => l.id === target)
  const set = (patch: Dict) =>
    reel.commit((c) => ({ ...c, layers: c.layers.map((l: Dict) => (l.id === target ? { ...l, ...patch } : l)) }))
  const add = (type: string) => {
    const l = newLayer(type, 0)
    reel.commit((c) => ({ ...c, layers: [...c.layers, l] }))
    choose(l.id)
    reveal()
  }
  /** Move a layer to index `to` of the stored list (0 = back, last = front). */
  const move = (id: string, to: number) =>
    reel.commit((c) => {
      const ls = [...c.layers]
      const i = ls.findIndex((l) => l.id === id)
      if (i < 0 || to < 0 || to >= ls.length || to === i) return c
      const [x] = ls.splice(i, 1)
      ls.splice(to, 0, x)
      return { ...c, layers: ls }
    })
  const toggle = (id: string) =>
    reel.commit((c) => ({ ...c, layers: c.layers.map((x: Dict) => (x.id === id ? { ...x, visible: !x.visible } : x)) }))
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const n = clip.layers.length
  const stack = [...clip.layers].reverse()
  const pct = (v: number) => Math.round(v * 100)
  const box = (patch: Dict) =>
    set(Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, r3(clamp01(v as number))])))
  const now = time - clip.start
  return (
    <div className="pe-body">
      <Sec title="Dodaj layer" aside={<small className="pe-muted">na vrh, cijeli reels</small>}>
        <div className="pe-addgrid">
          {LAYER_TYPES.map(([k, name]) => (
            <button key={k} className="pe-ghost sm" onClick={() => add(k)}>
              {k === 'rect' ? <Square size={13} /> : k === 'gradient' ? <Rows3 size={13} /> : <Type size={13} />} {name}
            </button>
          ))}
          <button className="pe-ghost sm" onClick={openLibrary}>
            <ImageIcon size={13} /> Slika / logo
          </button>
        </div>
      </Sec>
      <Sec title="Redoslijed" aside={<small className="pe-muted">gornji je ispred</small>}>
        <ul className="pe-stack" aria-label="Redoslijed layera">
          <li className={'pe-stack-fixed' + (target === 'captions' ? ' on' : '')}>
            <span className="pe-grip" />
            <button className="pe-layer-name" onClick={() => choose('captions')}>
              <span className="pe-lthumb t-captions">
                <Type size={12} />
              </span>
              <span className="pe-lname">
                <span>Titlovi</span>
                <small>uvijek ispred</small>
              </span>
            </button>
            <span className="pe-stack-tools">
              <button
                className="pe-icon"
                aria-label={(clip.captions.visible ? 'Sakrij ' : 'Prikaži ') + 'titlove'}
                onClick={() => reel.commit((c) => ({ ...c, captions: { ...c.captions, visible: !c.captions.visible } }))}
              >
                {clip.captions.visible ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
            </span>
          </li>
          {stack.map((l: Dict, d: number) => {
            const i = n - 1 - d
            const name = layerName(l, p)
            const onNow = layerOn(l, now)
            return (
              <li
                key={l.id}
                draggable
                onDragStart={(e) => {
                  setDrag(l.id)
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', l.id)
                }}
                onDragOver={(e) => {
                  if (!drag) return
                  e.preventDefault()
                  setOver(d)
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  if (drag) move(drag, i)
                  setDrag(null)
                  setOver(null)
                }}
                onDragEnd={() => {
                  setDrag(null)
                  setOver(null)
                }}
                className={
                  (target === l.id ? 'on' : '') +
                  (drag === l.id ? ' dragging' : '') +
                  (over === d && drag && drag !== l.id ? ' over' : '') +
                  (l.visible ? '' : ' muted')
                }
              >
                <span className="pe-grip" title="Povucite za promjenu redoslijeda">
                  <GripVertical size={13} />
                </span>
                <button
                  className="pe-layer-name"
                  onClick={() => choose(l.id)}
                  title={onNow ? name : name + ' · nije vidljiv na playheadu'}
                >
                  <LayerThumb l={l} p={p} />
                  <span className="pe-lname">
                    <span>{name}</span>
                    <small className={onNow ? '' : 'off'}>
                      {fmt(l.start)} – {fmt(l.end ?? length)}
                    </small>
                  </span>
                </button>
                <span className="pe-stack-tools">
                  <button className="pe-icon" aria-label={'Pomjeri naprijed ' + name} disabled={d === 0} onClick={() => move(l.id, i + 1)}>
                    <ArrowUp size={13} />
                  </button>
                  <button className="pe-icon" aria-label={'Pomjeri nazad ' + name} disabled={d === n - 1} onClick={() => move(l.id, i - 1)}>
                    <ArrowDown size={13} />
                  </button>
                  <button className="pe-icon" aria-label={(l.visible ? 'Sakrij ' : 'Prikaži ') + name} onClick={() => toggle(l.id)}>
                    {l.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                </span>
              </li>
            )
          })}
          <li className={'pe-stack-fixed' + (target === 'crop' ? ' on' : '')}>
            <span className="pe-grip" />
            <button className="pe-layer-name" onClick={() => choose('crop')}>
              <span className="pe-lthumb t-video">
                <Film size={12} />
              </span>
              <span className="pe-lname">
                <span>Video</span>
                <small>pozadina</small>
              </span>
            </button>
            <span className="pe-stack-tools" />
          </li>
        </ul>
        {!n && <p className="pe-hint">Još nema layera. Dodajte tekst, gradijent, oblik ili sliku iz biblioteke.</p>}
      </Sec>
      {layer && (
        <>
          <Sec
            id="pe-inspector"
            title={layerName(layer, p)}
            aside={
              <span className="pe-stack-tools always">
                <button
                  className="pe-icon"
                  aria-label="Dupliciraj layer"
                  title="Dupliciraj"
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
                  title="Obriši"
                  onClick={() => {
                    reel.commit((c) => ({ ...c, layers: c.layers.filter((l: Dict) => l.id !== target) }))
                    choose('crop')
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </span>
            }
          >
            {TEXT_TYPES.includes(layer.type) && (
              <Field label="Sadržaj layera">
                <textarea aria-label="Sadržaj layera" rows={2} value={layer.text} onChange={(e) => set({ text: e.target.value })} />
              </Field>
            )}
            {!layer.visible ? (
              <p className="pe-hint pe-warnline">Layer je sakriven i neće biti u renderu.</p>
            ) : (
              !layerOn(layer, now) && <p className="pe-hint pe-warnline">Layer nije vidljiv na trenutnoj poziciji playheada.</p>
            )}
          </Sec>
          <Sec title="Vrijeme">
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
            <div className="pe-chips">
              <button onClick={() => set({ start: 0, end: null })}>Cijeli reels</button>
              <button onClick={() => set({ start: at, end: layer.end != null && layer.end <= at ? null : layer.end })}>Od playheada</button>
              <button onClick={() => set({ end: at })} disabled={at <= layer.start}>
                Do playheada
              </button>
            </div>
          </Sec>
          <Sec title="Pozicija i veličina" hint="Layer možete povući na videu; kvadratić dolje desno mijenja veličinu.">
            <div className="pe-quad">
              {(
                [
                  ['x', 'X'],
                  ['y', 'Y'],
                  ['w', 'Širina'],
                  ['h', 'Visina'],
                ] as const
              ).map(([k, name]) => (
                <label key={k}>
                  <span>{name} (%)</span>
                  <input
                    type="number"
                    aria-label={name}
                    min={k === 'w' || k === 'h' ? 2 : 0}
                    max={100}
                    value={pct(layer[k])}
                    onChange={(e) => box({ [k]: Math.max(k === 'w' || k === 'h' ? 0.02 : 0, +e.target.value / 100) })}
                  />
                </label>
              ))}
            </div>
            <div className="pe-chips">
              <button onClick={() => box({ x: 0, y: 0, w: 1, h: 1 })}>Cijeli kadar</button>
              <button onClick={() => box({ x: (1 - layer.w) / 2, y: (1 - layer.h) / 2 })}>Centriraj</button>
              <button onClick={() => box({ y: 0.04 })}>Gore</button>
              <button onClick={() => box({ y: 0.96 - layer.h })}>Dole</button>
            </div>
            <Slider label="Rotacija" value={layer.rotation} min={-180} max={180} fine={0.1} unit="°" onChange={(v) => set({ rotation: v })} />
          </Sec>
          <Sec title="Izgled">
            <Slider label="Prozirnost" value={layer.opacity * 100} min={0} max={100} fine={0.1} unit="%" onChange={(v) => set({ opacity: v / 100 })} />
            {layer.type !== 'image' && (
              <ColorRow
                label={TEXT_TYPES.includes(layer.type) ? 'Boja teksta' : layer.type === 'gradient' ? 'Boja gradijenta' : 'Boja'}
                value={layer.color}
                onChange={(v) => set({ color: v })}
              />
            )}
            {layer.type === 'gradient' && (
              <p className="pe-hint">Gradijent ide od providnog na vrhu do pune boje na dnu. Rotacija 180° ga okreće.</p>
            )}
          </Sec>
          {TEXT_TYPES.includes(layer.type) && (
            <Sec title="Tekst">
              <Field label="Font">
                <select value={layer.font} onChange={(e) => set({ font: e.target.value })}>
                  {fontOptions(p).map(([k, name]) => (
                    <option key={k} value={k}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              <Slider label="Veličina fonta" value={layer.size} min={12} max={220} unit=" px" onChange={(v) => set({ size: v })} />
              <div className="st-line">
                <span>Poravnanje</span>
                <Segmented
                  label="Poravnanje layera"
                  value={layer.align}
                  set={(align) => set({ align })}
                  options={[
                    ['left', <AlignLeft size={15} />, 'Lijevo'],
                    ['center', <AlignCenter size={15} />, 'Centar'],
                    ['right', <AlignRight size={15} />, 'Desno'],
                  ]}
                />
              </div>
              <div className="st-row">
                <Toggle label="Podebljano" on={!!layer.bold} set={(bold) => set({ bold })} />
                <Toggle label="VELIKA SLOVA" on={!!layer.uppercase} set={(uppercase) => set({ uppercase })} />
              </div>
              <ColorRow label="Pozadina" value={layer.background} onChange={(v) => set({ background: v })} />
              <Slider label="Prozirnost pozadine" value={layer.bgOpacity * 100} min={0} max={100} fine={0.1} unit="%" onChange={(v) => set({ bgOpacity: v / 100 })} />
              <ColorRow label="Boja obruba" value={layer.outlineColor || '#111111'} onChange={(v) => set({ outlineColor: v })} />
              <Slider label="Obrub" value={layer.outline} min={0} max={18} unit=" px" onChange={(v) => set({ outline: v })} />
              <Slider label="Sjena" value={layer.shadow} min={0} max={32} unit=" px" onChange={(v) => set({ shadow: v })} />
            </Sec>
          )}
        </>
      )}
      {!layer && n > 0 && <p className="pe-hint pe-center">Odaberite layer u listi ili ga kliknite na videu.</p>}
    </div>
  )
}
