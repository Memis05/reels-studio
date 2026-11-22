import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AudioLines,
  Captions as CaptionsIcon,
  Download,
  Film,
  Maximize2,
  Merge,
  Palette,
  Pause,
  Play,
  Plus,
  Redo2,
  Scissors,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  ZoomIn,
  ZoomOut,
  Eye,
  Captions,
  TextCursorInput,
  Send,
  Settings,
  PanelLeft,
  Check,
  Loader2,
  MoreHorizontal,
  X,
  Clapperboard,
} from 'lucide-react'
import { api, root, source } from './api'
import { Player } from './player'
import { Editor } from './editor'
import { AiPanel, GeneratePanel, HighlightsPanel, Proposal, PublishPanel, Range } from './steps'
import './studio.css'
import './project.css'

const STEPS = [
  ['generate', Captions, '1 · Generiši titlove', 'Whisper model, cijeli video ili raspon'],
  ['captions', TextCursorInput, '2 · Titlovi', 'Pregled, tekst i vrijeme svakog titla'],
  ['ai', Sparkles, '3 · AI dorada', 'Pošalji titlove ili dio na AI poboljšanje'],
  ['highlights', Scissors, '4 · Highlights i reels', 'AI prijedlozi isječaka, layeri, intro/outro'],
  ['publish', Send, '5 · Objava', 'Generisani reelsi: Instagram, Facebook, TikTok, YouTube'],
] as const
const FILM = 240 // frames in the server filmstrip (timeline.FRAMES)
const JOB_NAMES: Record<string, string> = {
  transcribe: 'Titlovi',
  review: 'AI dorada',
  analysis: 'Highlights',
  render: 'Render',
  preview: 'Preview',
  proxy: 'Proxy',
}

type Word = { start: number; end: number; word: string }
type Seg = {
  id: number
  start: number
  end: number
  text: string
  words: Word[]
  speaker?: string | null
}
type Dict = Record<string, any>
type Report = (s: string) => void

const MIN = 0.08
const round3 = (n: number) => Math.round(n * 1000) / 1000
const even = (n: number) => Math.max(64, Math.min(4096, Math.round(n / 2) * 2))

export function stamp(t: number, ms = true) {
  const v = Math.max(0, t || 0)
  const m = Math.floor(v / 60),
    s = Math.floor(v % 60),
    c = Math.floor((v % 1) * 100)
  return (
    String(m).padStart(2, '0') +
    ':' +
    String(s).padStart(2, '0') +
    (ms ? '.' + String(c).padStart(2, '0') : '')
  )
}

const tokens = (text: string) => text.trim().split(/\s+/).filter(Boolean)
const textOf = (words: Word[]) => words.map((w) => w.word.trim()).join(' ')

/** Rescale word timings from the old segment range to a new one. */
function retime(s: Seg, start: number, end: number): Seg {
  const span = s.end - s.start || 1,
    k = (end - start) / span
  return {
    ...s,
    start: round3(start),
    end: round3(end),
    words: s.words.map((w) => ({
      ...w,
      start: round3(Math.min(end - 0.002, start + (w.start - s.start) * k)),
      end: round3(Math.min(end, Math.max(start + 0.001, start + (w.end - s.start) * k))),
    })).filter((w) => w.end > w.start),
  }
}

/** Split a segment at time t, distributing words by timing (or text by proportion). */
function splitAt(s: Seg, t: number, nextId: number): [Seg, Seg] | null {
  if (t <= s.start + MIN || t >= s.end - MIN) return null
  if (s.words.length > 1) {
    const a = s.words.filter((w) => (w.start + w.end) / 2 < t),
      b = s.words.filter((w) => (w.start + w.end) / 2 >= t)
    if (a.length && b.length)
      return [
        { ...s, end: round3(t), words: a, text: textOf(a) },
        { ...s, id: nextId, start: round3(t), words: b, text: textOf(b) },
      ]
  }
  const parts = tokens(s.text)
  if (parts.length < 2) return null
  const cut = Math.min(
    parts.length - 1,
    Math.max(1, Math.round(((t - s.start) / (s.end - s.start)) * parts.length)),
  )
  return [
    { ...s, end: round3(t), words: [], text: parts.slice(0, cut).join(' ') },
    { ...s, id: nextId, start: round3(t), words: [], text: parts.slice(cut).join(' ') },
  ]
}

/** Rebuild captions from word timings with a maximum number of words per caption. */
function regroup(rows: Seg[], maxWords: number, maxGap = 0.7): Seg[] {
  const out: Seg[] = []
  let id = 1
  for (const s of rows) {
    if (!s.words.length) {
      out.push({ ...s, id: id++ })
      continue
    }
    let group: Word[] = []
    const flush = () => {
      if (!group.length) return
      out.push({
        id: id++,
        start: round3(Math.max(s.start, group[0].start)),
        end: round3(Math.min(s.end, group[group.length - 1].end)),
        words: group,
        text: textOf(group),
        speaker: s.speaker,
      })
      group = []
    }
    for (const w of s.words) {
      const last = group[group.length - 1]
      if (
        group.length >= maxWords ||
        (last && w.start - last.end > maxGap) ||
        (last && /[.!?]$/.test(last.word.trim()))
      )
        flush()
      group.push(w)
    }
    flush()
  }
  return out.filter((s) => s.end - s.start > 0.001 && s.text.trim())
}

function captionAt(rows: Seg[], t: number, cap: Dict) {
  const s = rows.find((s) => s.start <= t && t < s.end)
  if (!s) return null
  if (cap.mode === 'modern' && s.words.length) {
    const pos = s.words.findIndex((w) => w.start <= t && t < w.end)
    if (pos < 0) return null
    const begin = Math.floor(pos / cap.group) * cap.group
    return {
      seg: s,
      words: s.words.slice(begin, begin + cap.group).map((w) => w.word.trim()),
      highlight: pos - begin,
    }
  }
  return { seg: s, words: tokens(s.text), highlight: -1 }
}

const PRESETS: { name: string; hint: string; style: Dict }[] = [
  {
    name: 'CaptionForge karaoke',
    hint: 'Blinker · riječ po riječ · zeleni highlight',
    style: {
      font: 'Blinker', size: 72, color: '#ffffff', highlight: '#128c7d',
      mode: 'modern', group: 3, opacity: 0, outline: 0, shadow: 3, lines: 2,
      y: 0.68, x: 0.06, w: 0.88, align: 'center', bold: true,
    },
  },
  {
    name: 'Klasični box',
    hint: 'Cijela rečenica na tamnoj podlozi',
    style: {
      font: 'Arial', size: 54, color: '#ffffff', highlight: '#ffda6b',
      mode: 'classic', group: 4, opacity: 0.6, background: '#000000',
      outline: 0, shadow: 0, lines: 2, y: 0.78, x: 0.08, w: 0.84, align: 'center', bold: true,
    },
  },
  {
    name: 'Bold žuti',
    hint: 'Debeli obrub i žuta aktivna riječ',
    style: {
      font: 'Arial', size: 66, color: '#ffffff', highlight: '#ffd400',
      mode: 'modern', group: 4, opacity: 0, outline: 5, shadow: 0, lines: 2,
      y: 0.66, x: 0.06, w: 0.88, align: 'center', bold: true,
    },
  },
  {
    name: 'Neon ljubičasti',
    hint: 'Dvije riječi, ljubičasti akcenat',
    style: {
      font: 'Blinker', size: 80, color: '#ffffff', highlight: '#a855f7',
      mode: 'modern', group: 2, opacity: 0, outline: 3, shadow: 4, lines: 1,
      y: 0.62, x: 0.06, w: 0.88, align: 'center', bold: true,
    },
  },
  {
    name: 'Minimal',
    hint: 'Elegantni serif bez podloge',
    style: {
      font: 'Georgia', size: 48, color: '#f5f5f5', highlight: '#ffffff',
      mode: 'classic', group: 4, opacity: 0, outline: 0, shadow: 2, lines: 2,
      y: 0.8, x: 0.1, w: 0.8, align: 'center', bold: false,
    },
  },
]

const FORMATS = [
  ['original', 'Original'],
  ['9:16', '9:16 Reels'],
  ['1:1', '1:1 Kvadrat'],
  ['4:5', '4:5 Feed'],
  ['16:9', '16:9 YouTube'],
] as const

function dims(format: string, media: Dict): [number, number] {
  if (format === 'original' && media.width) return [even(media.width), even(media.height)]
  return (
    {
      '9:16': [1080, 1920],
      '1:1': [1080, 1080],
      '4:5': [1080, 1350],
      '16:9': [1920, 1080],
    } as Record<string, [number, number]>
  )[format] || [1080, 1920]
}
function formatOf(clip: Dict, media: Dict) {
  for (const [f] of FORMATS) {
    const [w, h] = dims(f, media)
    if (w === clip.width && h === clip.height) return f
  }
  return 'custom'
}

/** Live job list for the project via the existing SSE stream. */
function useJobs(pid: string) {
  const [rows, setRows] = useState<Dict[]>([])
  const client = useQueryClient()
  useEffect(() => {
    const stream = new EventSource('/api/events?pid=' + pid)
    let previous = ''
    stream.onmessage = (e) => {
      const next = JSON.parse(e.data)
      setRows(next)
      const done = next
        .filter((j: Dict) => j.status !== 'running' && j.status !== 'queued')
        .map((j: Dict) => j.id + j.status)
        .join()
      if (done !== previous) {
        client.invalidateQueries()
        previous = done
      }
    }
    return () => stream.close()
  }, [pid, client])
  return rows
}

function useHistory(initial: Seg[]) {
  const [rows, setRows] = useState<Seg[]>(initial)
  const past = useRef<Seg[][]>([]),
    future = useRef<Seg[][]>([])
  const commit = useCallback((next: Seg[], previous?: Seg[]) => {
    setRows((cur) => {
      past.current.push(previous || cur)
      if (past.current.length > 200) past.current.shift()
      future.current = []
      return [...next].sort((a, b) => a.start - b.start || a.id - b.id)
    })
  }, [])
  const live = useCallback((next: Seg[]) => setRows(next), [])
  const undo = useCallback(() => {
    setRows((cur) => {
      const prev = past.current.pop()
      if (!prev) return cur
      future.current.push(cur)
      return prev
    })
  }, [])
  const redo = useCallback(() => {
    setRows((cur) => {
      const next = future.current.pop()
      if (!next) return cur
      past.current.push(cur)
      return next
    })
  }, [])
  const reset = useCallback((next: Seg[]) => {
    past.current = []
    future.current = []
    setRows(next)
  }, [])
  return { rows, commit, live, undo, redo, reset, past, future }
}

function normalise(rows: Dict[] = []): Seg[] {
  return rows.map((s) => ({ ...s, words: s.words || [] })) as Seg[]
}

export function Studio({
  p,
  report,
  go,
}: {
  p: any
  report: Report
  go: (s: string) => void
}) {
  const client = useQueryClient()
  const media = p.media
  const edited = p.transcript.find((d: Dict) => d.id === 'edited')
  const studioClip = p.clip.find((c: Dict) => c.social?.studio)
  const creating = useRef(false)

  useEffect(() => {
    if (studioClip || creating.current || !media) return
    creating.current = true
    ;(async () => {
      try {
        const c = await api(root(p) + '/clips', 'POST', {
          title: 'Caption Studio',
          start: 0,
          end: media.duration,
        })
        const [width, height] = dims('original', media)
        await api(root(p) + '/clips/' + c.id, 'PUT', {
          ...c,
          width,
          height,
          mode: media.width ? 'crop' : 'color',
          social: { studio: true },
          captions: { ...c.captions, ...PRESETS[0].style, visible: true },
        })
        await client.invalidateQueries()
      } catch (e) {
        report(String(e))
        creating.current = false
      }
    })()
  }, [studioClip, media, p, client, report])

  if (!studioClip) return <div className="cs-loading">Priprema Caption Studija…</div>
  return (
    <StudioEditor
      key={p.id}
      p={p}
      clip0={studioClip}
      edited={edited}
      report={report}
      go={go}
    />
  )
}

function StudioEditor({
  p,
  clip0,
  edited,
  report,
  go,
}: {
  p: any
  clip0: Dict
  edited: Dict | undefined
  report: Report
  go: (s: string) => void
}) {
  const client = useQueryClient()
  const media = p.media,
    duration = media.duration as number
  const hist = useHistory(normalise(edited?.segments))
  const { rows } = hist
  const [clip, setClip] = useState<Dict>(clip0)
  const [tab, setTab] = useState<string | null>(edited?.segments?.length ? 'captions' : 'generate')
  const [range, setRange] = useState<Range>(null)
  const [reelEditor, setReelEditor] = useState(false)
  const [selected, select] = useState<number | null>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved')
  const [clipState, setClipState] = useState<'saved' | 'dirty' | 'saving'>('saved')
  const [exact, setExact] = useState(false)
  const [filter, setFilter] = useState('')
  const video = useRef<HTMLVideoElement>(null)
  const savedRev = useRef<string | undefined>(edited?.revision)
  const lastSaved = useRef(JSON.stringify(normalise(edited?.segments)))
  const jobs = useJobs(p.id)

  // Pick up new server transcripts (e.g. after Whisper finishes) when nothing is pending locally.
  useEffect(() => {
    if (!edited || edited.revision === savedRev.current) return
    if (saveState === 'dirty' || saveState === 'saving') return
    savedRev.current = edited.revision
    const next = normalise(edited.segments)
    lastSaved.current = JSON.stringify(next)
    hist.reset(next)
    if (next.length) setTab((t) => (t === 'generate' && !jobs.some((j) => j.kind === 'transcribe' && j.status === 'done') ? 'captions' : t))
  }, [edited?.revision])

  // Debounced autosave of subtitles.
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const flushRows = useCallback(async () => {
    const rows = rowsRef.current
    const body = JSON.stringify(rows)
    if (body === lastSaved.current) return true
    const bad = rows.find((s) => !s.text.trim() || s.end <= s.start)
    if (bad) {
      setSaveState('error')
      report('Titl ' + (rows.indexOf(bad) + 1) + ' je prazan ili ima neispravno vrijeme.')
      return false
    }
    setSaveState('saving')
    try {
      const doc = await api(root(p) + '/subtitles', 'PUT', { segments: rows })
      savedRev.current = doc.revision
      lastSaved.current = body
      setSaveState('saved')
      client.invalidateQueries({ queryKey: ['project', p.id] })
      return true
    } catch (e) {
      setSaveState('error')
      report(String(e))
      return false
    }
  }, [p.id])
  useEffect(() => {
    if (JSON.stringify(rows) === lastSaved.current) {
      setSaveState((s) => (s === 'dirty' ? 'saved' : s))
      return
    }
    setSaveState('dirty')
    const t = setTimeout(flushRows, 900)
    return () => clearTimeout(t)
  }, [rows, flushRows])

  const clipSaved = useRef(JSON.stringify(clip0))
  const clipRef = useRef(clip)
  clipRef.current = clip
  const flushClip = useCallback(async () => {
    const clip = clipRef.current
    const body = JSON.stringify(clip)
    if (body === clipSaved.current) return true
    setClipState('saving')
    try {
      await api(root(p) + '/clips/' + clip.id, 'PUT', clip)
      clipSaved.current = body
      setClipState('saved')
      return true
    } catch (e) {
      setClipState('dirty')
      report(String(e))
      return false
    }
  }, [p.id])
  useEffect(() => {
    if (JSON.stringify(clip) === clipSaved.current) {
      setClipState((s) => (s === 'dirty' ? 'saved' : s))
      return
    }
    setClipState('dirty')
    const t = setTimeout(flushClip, 700)
    return () => clearTimeout(t)
  }, [clip, flushClip])

  const cap = clip.captions
  const setCap = (patch: Dict) => setClip((c) => ({ ...c, captions: { ...c.captions, ...patch } }))

  // Smooth playhead while playing.
  useEffect(() => {
    let frame = 0
    const tick = () => {
      if (video.current) setTime(video.current.currentTime)
      frame = requestAnimationFrame(tick)
    }
    if (playing) frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const seek = useCallback(
    (t: number) => {
      const v = Math.max(0, Math.min(duration, t))
      if (video.current) video.current.currentTime = v
      setTime(v)
    },
    [duration],
  )
  const toggle = useCallback(() => {
    const v = video.current
    if (!v) return
    if (v.paused) v.play().catch((e) => report(String(e)))
    else v.pause()
  }, [report])

  const nextId = () => Math.max(0, ...rows.map((s) => s.id)) + 1
  const activeIndex = rows.findIndex((s) => s.start <= time && time < s.end)
  const target = selected ?? (activeIndex >= 0 ? rows[activeIndex]?.id : null)

  function updateSeg(id: number, patch: Partial<Seg>) {
    hist.commit(rows.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }
  function editText(s: Seg, text: string) {
    const parts = tokens(text)
    // Keep word timings when the number of words is unchanged.
    const words =
      s.words.length && parts.length === s.words.length
        ? s.words.map((w, i) => ({ ...w, word: (w.word.startsWith(' ') ? ' ' : '') + parts[i] }))
        : []
    updateSeg(s.id, { text, words })
  }
  function editWord(s: Seg, i: number, value: string) {
    const v = value.trim()
    const words = v
      ? s.words.map((w, j) => (j === i ? { ...w, word: (w.word.startsWith(' ') ? ' ' : '') + v } : w))
      : s.words.filter((_, j) => j !== i)
    if (!words.length) return remove(s.id)
    updateSeg(s.id, { words, text: textOf(words) })
  }
  function remove(id: number | null) {
    if (id == null) return
    hist.commit(rows.filter((s) => s.id !== id))
    select(null)
  }
  function split() {
    const s = rows.find((r) => r.id === target) || rows[activeIndex]
    const parts = s && splitAt(s, time, nextId())
    if (!s || !parts) {
      report('Postavite playhead unutar titla (ne na sam rub) da biste ga podijelili.')
      return
    }
    hist.commit(rows.flatMap((r) => (r.id === s.id ? parts : [r])))
    select(parts[1].id)
  }
  function merge() {
    const i = rows.findIndex((r) => r.id === target)
    const a = rows[i],
      b = rows[i + 1]
    if (!a || !b) {
      report('Odaberite titl koji ima sljedeći titl za spajanje.')
      return
    }
    hist.commit([
      ...rows.slice(0, i),
      {
        ...a,
        end: Math.max(a.end, b.end),
        text: a.text.trim() + ' ' + b.text.trim(),
        words: a.words.length && b.words.length ? [...a.words, ...b.words] : [],
      },
      ...rows.slice(i + 2),
    ])
  }
  function add() {
    const start = round3(Math.min(time, Math.max(0, duration - 0.5)))
    const next = rows.find((s) => s.start > start)
    const end = round3(Math.min(start + 2, next ? next.start : duration, duration))
    if (end - start < MIN || rows.some((s) => s.start <= start && start < s.end)) {
      report('Na poziciji playheada već postoji titl. Pomjerite playhead na prazno mjesto.')
      return
    }
    const id = nextId()
    hist.commit([...rows, { id, start, end, text: 'Novi titl', words: [] }])
    select(id)
    setTab('captions')
  }

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable) return
      if (e.code === 'Space') {
        e.preventDefault()
        toggle()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) hist.redo()
        else hist.undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        hist.redo()
      } else if (e.key === 's' && !e.ctrlKey) split()
      else if (e.key === 'Delete') remove(selected)
      else if (e.key === 'ArrowLeft') seek(time - (e.shiftKey ? 5 : 1 / 25))
      else if (e.key === 'ArrowRight') seek(time + (e.shiftKey ? 5 : 1 / 25))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const running = jobs.filter((j) => ['queued', 'running'].includes(j.status))
  const status =
    saveState === 'error'
      ? 'Greška pri spremanju'
      : saveState === 'saving' || clipState === 'saving'
        ? 'Spremanje…'
        : saveState === 'dirty' || clipState === 'dirty'
          ? 'Nespremljene izmjene'
          : 'Sve spremljeno'

  async function render(quality: string, preview = false) {
    if (!rows.length) {
      report('Prvo napravite titlove (Whisper ili ručno).')
      return
    }
    if (!(await flushRows()) || !(await flushClip())) return
    try {
      await api(root(p) + '/render', 'POST', {
        ids: [clip.id],
        preview,
        quality,
        confirm: true,
      })
      setTab('export')
      report(preview ? 'Testni preview (5 s) je u redu.' : 'Render videa sa titlovima je pokrenut.')
      client.invalidateQueries()
    } catch (e) {
      report(String(e))
    }
  }

  const proposals = useMemo(() => {
    const m = new Map<number, Dict>()
    for (const v of p.revision || []) m.set(v.segment, v)
    return m
  }, [p.revision])
  const resolve = async (ids: string[], ok: boolean) => {
    try {
      if (ok) {
        await flushRows()
        await api(root(p) + '/review/apply', 'POST', { ids })
      } else await Promise.all(ids.map((id) => api(root(p) + '/review/' + id, 'DELETE')))
      client.invalidateQueries()
    } catch (e) {
      report(String(e))
    }
  }
  const panelTitle: Record<string, string> = {
    generate: '1 · Generiši titlove',
    captions: '2 · Titlovi',
    ai: '3 · AI dorada',
    highlights: '4 · Highlights i reels',
    publish: '5 · Reelsi i objava',
    settings: 'Stil i postavke titlova',
    export: 'Preuzmi cijeli video',
  }
  const openEditor = () => {
    video.current?.pause()
    setReelEditor(true)
  }

  return (
    <div className={'cs pe' + (tab ? '' : ' no-panel')}>
      <header className="pe-top">
        <div className="pe-top-l">
          <button className="pe-icon" aria-label="Nazad na projekte" title="Nazad na projekte" onClick={() => go('Projekti')}>
            <PanelLeft size={17} />
          </button>
          <h1 title={p.name}>{p.name}</h1>
        </div>
        <div className="pe-top-r">
          {running.map((j) => (
            <span className="pe-job" key={j.id}>
              <i style={{ width: Math.round((j.progress || 0) * 100) + '%' }} />
              {JOB_NAMES[j.kind] || j.kind} {Math.round((j.progress || 0) * 100)}%
            </span>
          ))}
          <span className={'pe-icon pe-save ' + saveState} title={status} aria-label={status}>
            {saveState === 'saving' || clipState === 'saving' ? <Loader2 size={16} className="pe-spin" /> : <Check size={16} />}
          </span>
          <button className="pe-icon" aria-label="Poništi" title="Poništi (Ctrl+Z)" onClick={hist.undo}>
            <Undo2 size={16} />
          </button>
          <button className="pe-icon" aria-label="Ponovi" title="Ponovi (Ctrl+Shift+Z)" onClick={hist.redo}>
            <Redo2 size={16} />
          </button>
          <button
            className="pe-icon"
            aria-label="Cijeli ekran"
            title="Cijeli ekran"
            onClick={() => video.current?.parentElement?.requestFullscreen?.()}
          >
            <Maximize2 size={16} />
          </button>
          <button className="pe-download" onClick={() => setTab('export')}>
            <Download size={15} /> Download
          </button>
          <button
            className={'pe-icon' + (exact ? ' on' : '')}
            aria-label="Tačan render previewa"
            title={exact ? 'Isključi tačan render previewa' : 'Tačan render previewa (isto kao MP4)'}
            onClick={() => setExact(!exact)}
          >
            <MoreHorizontal size={17} />
          </button>
        </div>
      </header>

      <div className="pe-main" inert={reelEditor}>
        <nav className="pe-rail" aria-label="Koraci projekta">
          <div className="pe-rail-group">
            {STEPS.map(([k, Icon, label, hint]) => (
              <button
                key={k}
                aria-label={label}
                aria-pressed={tab === k}
                className={tab === k ? 'on' : ''}
                onClick={() => setTab(tab === k ? null : k)}
              >
                <Icon size={19} />
                <span className="pe-tip" role="tooltip">
                  <b>{label}</b>
                  <small>{hint}</small>
                </span>
              </button>
            ))}
          </div>
          <div className="pe-rail-group">
            <button
              aria-label="Postavke titlova"
              aria-pressed={tab === 'settings'}
              className={tab === 'settings' ? 'on' : ''}
              onClick={() => setTab(tab === 'settings' ? null : 'settings')}
            >
              <Settings size={19} />
              <span className="pe-tip" role="tooltip">
                <b>Postavke titlova</b>
                <small>Stil, raspored riječi, SRT</small>
              </span>
            </button>
          </div>
        </nav>

        <section className="pe-stage">
          <Stage
            p={p}
            clip={clip}
            rows={rows}
            time={time}
            video={video}
            exact={exact}
            setCap={setCap}
            onPlay={() => setPlaying(true)}
            onPause={() => {
              setPlaying(false)
              if (video.current) setTime(video.current.currentTime)
            }}
            onSeeked={() => video.current && setTime(video.current.currentTime)}
          />
          <button className="pe-play" aria-label={playing ? 'Pauza' : 'Reprodukuj'} onClick={toggle}>
            {playing ? <Pause size={17} /> : <Play size={17} />}
          </button>
        </section>

        {tab && (
          <aside className="pe-panel" aria-label={panelTitle[tab]}>
            <div className="pe-panel-head">
              <strong>{panelTitle[tab]}</strong>
              <button className="pe-icon" aria-label="Zatvori panel" onClick={() => setTab(null)}>
                <X size={16} />
              </button>
            </div>
            {tab === 'generate' && (
              <GeneratePanel
                p={p}
                jobs={jobs}
                rows={rows}
                range={range}
                setRange={setRange}
                report={report}
                showCaptions={() => setTab('captions')}
              />
            )}
            {tab === 'captions' && (
              <CaptionList
                rows={rows}
                filter={filter}
                setFilter={setFilter}
                activeId={activeIndex >= 0 ? rows[activeIndex].id : null}
                selected={selected}
                select={select}
                seek={seek}
                editText={editText}
                editWord={editWord}
                updateSeg={updateSeg}
                remove={remove}
                add={add}
                duration={duration}
                openWhisper={() => setTab('generate')}
                proposals={proposals}
                resolve={resolve}
              />
            )}
            {tab === 'ai' && (
              <AiPanel
                p={p}
                jobs={jobs}
                rows={rows}
                range={range}
                setRange={setRange}
                selected={target}
                report={report}
                flush={flushRows}
                seek={seek}
              />
            )}
            {tab === 'highlights' && (
              <HighlightsPanel
                p={p}
                jobs={jobs}
                report={report}
                flush={flushRows}
                openEditor={openEditor}
                preview={(r) => {
                  setRange(r)
                  if (r) {
                    seek(r.start)
                    video.current?.play().catch(() => {})
                  }
                }}
              />
            )}
            {tab === 'publish' && <PublishPanel p={p} jobs={jobs} report={report} openEditor={openEditor} />}
            {tab === 'settings' && (
              <div className="pe-body">
                <StylePanel clip={clip} setClip={setClip} cap={cap} setCap={setCap} media={media} p={p} />
                <WhisperPanel
                  p={p}
                  report={report}
                  regroup={(n) => {
                    if (!rows.some((s) => s.words.length)) {
                      report('Za preformatiranje trebaju vremena riječi iz Whispera.')
                      return
                    }
                    hist.commit(regroup(rows, n))
                    report('Titlovi su preformatirani na najviše ' + n + ' riječi.')
                  }}
                />
              </div>
            )}
            {tab === 'export' && (
              <div className="pe-body">
                <ExportPanel p={p} clip={clip} jobs={jobs} render={render} />
              </div>
            )}
          </aside>
        )}
      </div>

      <Timeline
        p={p}
        rows={rows}
        time={time}
        duration={duration}
        seek={seek}
        selected={target}
        select={(id) => {
          select(id)
          if (id != null && !tab) setTab('captions')
        }}
        hist={hist}
        split={split}
        merge={merge}
        add={add}
        remove={() => remove(target)}
        playing={playing}
        range={tab === 'generate' || tab === 'ai' || tab === 'highlights' ? range : null}
        setRange={setRange}
        marks={proposals}
      />

      {reelEditor && (
        <div className="pe-overlay" role="dialog" aria-label="Reels editor">
          <div className="pe-overlay-head">
            <strong>
              <Clapperboard size={16} /> Reels editor
            </strong>
            <span className="pe-hint">Kadar, layeri (gradijent, tekst, logo), intro i outro</span>
            <button className="pe-icon" aria-label="Zatvori reels editor" onClick={() => setReelEditor(false)}>
              <X size={17} />
            </button>
          </div>
          <div className="pe-overlay-body">
            <Editor
              p={p}
              report={report}
              go={() => {
                setReelEditor(false)
                setTab('publish')
              }}
            />
          </div>
        </div>
      )}
    </div>
  )
}

function CaptionList(props: {
  rows: Seg[]
  filter: string
  setFilter: (s: string) => void
  activeId: number | null
  selected: number | null
  select: (n: number | null) => void
  seek: (t: number) => void
  editText: (s: Seg, t: string) => void
  editWord: (s: Seg, i: number, v: string) => void
  updateSeg: (id: number, p: Partial<Seg>) => void
  remove: (id: number) => void
  add: () => void
  duration: number
  openWhisper: () => void
  proposals: Map<number, Dict>
  resolve: (ids: string[], ok: boolean) => void
}) {
  const { rows, activeId, selected, proposals, resolve } = props
  const [onlyAi, setOnlyAi] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (activeId == null || selected != null) return
    const el = list.current?.querySelector('[data-active="true"]') as HTMLElement | null
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activeId, selected])
  if (!rows.length)
    return (
      <div className="cs-empty">
        <Sparkles size={36} />
        <h3>Još nema titlova</h3>
        <p>Pokrenite Whisper da automatski prepozna govor, ili dodajte titl ručno.</p>
        <button className="cs-accent" onClick={props.openWhisper}>
          <Wand2 size={16} /> Auto titlovanje
        </button>
        <button onClick={props.add}>
          <Plus size={16} /> Dodaj titl ručno
        </button>
      </div>
    )
  const q = props.filter.toLowerCase()
  return (
    <div className="cs-list-wrap">
      <div className="cs-list-head">
        <input
          placeholder="Pretraži titlove…"
          aria-label="Pretraži titlove"
          value={props.filter}
          onChange={(e) => props.setFilter(e.target.value)}
        />
        <span>{rows.length} titlova</span>
      </div>
      {proposals.size > 0 && (
        <div className="pe-ai-bar">
          <Sparkles size={14} />
          <span>
            <b>{proposals.size}</b> AI poboljšanja
          </span>
          <button className={onlyAi ? 'on' : ''} onClick={() => setOnlyAi(!onlyAi)}>
            {onlyAi ? 'Prikaži sve' : 'Samo s prijedlogom'}
          </button>
          <button className="pe-ok" onClick={() => resolve([...proposals.values()].map((v) => v.id), true)}>
            <Check size={13} /> Prihvati sve
          </button>
        </div>
      )}
      <div className="cs-list" ref={list}>
        {rows.map(
          (s, i) =>
            (!q || s.text.toLowerCase().includes(q)) &&
            (!onlyAi || proposals.has(s.id)) && (
              <CaptionCard
                key={s.id}
                {...props}
                proposal={proposals.get(s.id)}
                s={s}
                n={i + 1}
                active={s.id === activeId}
                selected={s.id === selected}
              />
            ),
        )}
      </div>
    </div>
  )
}

function CaptionCard({
  s,
  n,
  active,
  selected,
  select,
  seek,
  editText,
  editWord,
  updateSeg,
  remove,
  proposal,
  resolve,
}: {
  proposal?: Dict
  resolve: (ids: string[], ok: boolean) => void
  s: Seg
  n: number
  active: boolean
  selected: boolean
  select: (n: number | null) => void
  seek: (t: number) => void
  editText: (s: Seg, t: string) => void
  editWord: (s: Seg, i: number, v: string) => void
  updateSeg: (id: number, p: Partial<Seg>) => void
  remove: (id: number) => void
}) {
  // Local draft only while the textarea is focused; otherwise always show the committed text.
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? s.text
  const setText = (v: string) => setDraft(v)
  const [wordEdit, setWordEdit] = useState<number | null>(null)
  return (
    <article
      className={'cs-card' + (selected ? ' selected' : '') + (active ? ' active' : '') + (proposal ? ' has-ai' : '')}
      data-active={active}
      onClick={() => {
        if (!selected) {
          select(s.id)
          seek(s.start + 0.001)
        }
      }}
    >
      <span className="cs-n">{n}</span>
      <div className="cs-card-main">
        {s.words.length > 0 && (
          <div className="cs-chips">
            {s.words.map((w, i) =>
              wordEdit === i ? (
                <input
                  key={i}
                  autoFocus
                  className="cs-chip-input"
                  defaultValue={w.word.trim()}
                  onBlur={(e) => {
                    editWord(s, i, e.target.value)
                    setWordEdit(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    if (e.key === 'Escape') setWordEdit(null)
                  }}
                />
              ) : (
                <button
                  key={i}
                  className="cs-chip"
                  title={stamp(w.start) + ' – ' + stamp(w.end) + ' · dvoklik za izmjenu'}
                  onClick={(e) => {
                    e.stopPropagation()
                    select(s.id)
                    seek(w.start + 0.001)
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    setWordEdit(i)
                  }}
                >
                  {w.word.trim()}
                </button>
              ),
            )}
          </div>
        )}
        <textarea
          aria-label={'Tekst titla ' + n}
          value={text}
          rows={Math.min(4, Math.max(1, Math.ceil(text.length / 42)))}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setDraft(s.text)}
          onBlur={() => {
            if (draft !== null && draft !== s.text) editText(s, draft)
            setDraft(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              ;(e.target as HTMLTextAreaElement).blur()
            }
          }}
        />
        {proposal && proposal.original === s.text && (
          <ul className="pe-inline-ai" onClick={(e) => e.stopPropagation()}>
            <Proposal
              v={proposal}
              accept={() => resolve([proposal.id], true)}
              reject={() => resolve([proposal.id], false)}
            />
          </ul>
        )}
        {selected && (
          <div className="cs-times" onClick={(e) => e.stopPropagation()}>
            {(['start', 'end'] as const).map((k) => (
              <label key={k}>
                {k === 'start' ? 'Početak' : 'Kraj'}
                <input
                  type="number"
                  step="0.05"
                  value={s[k]}
                  onChange={(e) => {
                    const v = +e.target.value
                    const start = k === 'start' ? v : s.start,
                      end = k === 'end' ? v : s.end
                    if (end - start >= MIN && start >= 0) {
                      const r = retime(s, start, end)
                      updateSeg(s.id, { start: r.start, end: r.end, words: r.words })
                    }
                  }}
                />
              </label>
            ))}
          </div>
        )}
      </div>
      <div className="cs-card-side">
        <button
          aria-label={'Obriši titl ' + n}
          onClick={(e) => {
            e.stopPropagation()
            remove(s.id)
          }}
        >
          <Trash2 size={15} />
        </button>
        <small>
          {stamp(s.start)}
          <br />
          {stamp(s.end)}
        </small>
      </div>
    </article>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="cs-field">
      <span>{label}</span>
      {children}
    </label>
  )
}
function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  unit = '',
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  unit?: string
}) {
  return (
    <label className="cs-field cs-slider">
      <span>
        {label} <b>{Math.round(value * 100) / 100 + unit}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
      />
    </label>
  )
}

function StylePanel({
  clip,
  setClip,
  cap,
  setCap,
  media,
  p,
}: {
  clip: Dict
  setClip: React.Dispatch<React.SetStateAction<Dict>>
  cap: Dict
  setCap: (p: Dict) => void
  media: Dict
  p: any
}) {
  const fonts = [
    ['Blinker', 'Blinker (CaptionForge)'],
    ['Arial', 'Arial'],
    ['Georgia', 'Georgia'],
    ...p.asset.filter((a: Dict) => a.type === 'font').map((a: Dict) => [a.id, a.name]),
  ]
  const fmt = formatOf(clip, media)
  return (
    <div className="cs-style">
      <h3>Predlošci titlova</h3>
      <div className="cs-presets">
        {PRESETS.map((pr) => (
          <button key={pr.name} className="cs-preset" onClick={() => setCap(pr.style)}>
            <span
              className="cs-preset-sample"
              style={{
                fontFamily: cssFont(pr.style.font),
                color: pr.style.color,
                WebkitTextStroke: pr.style.outline ? '1px #111' : undefined,
                background: pr.style.opacity ? 'rgba(0,0,0,.6)' : undefined,
              }}
            >
              Aa <em style={{ color: pr.style.highlight }}>riječ</em>
            </span>
            <b>{pr.name}</b>
            <small>{pr.hint}</small>
          </button>
        ))}
      </div>

      <h3>Animacija</h3>
      <div className="cs-seg">
        {[
          ['modern', 'Karaoke (riječ po riječ)'],
          ['classic', 'Cijela rečenica'],
        ].map(([k, n]) => (
          <button key={k} className={cap.mode === k ? 'on' : ''} onClick={() => setCap({ mode: k })}>
            {n}
          </button>
        ))}
      </div>
      {cap.mode === 'modern' && (
        <Slider label="Riječi na ekranu" value={cap.group} min={1} max={8} onChange={(v) => setCap({ group: v })} />
      )}

      <h3>Tekst</h3>
      <div className="cs-grid2">
        <Field label="Font">
          <select value={cap.font} onChange={(e) => setCap({ font: e.target.value })}>
            {fonts.map(([k, n]: string[]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Poravnanje">
          <select value={cap.align} onChange={(e) => setCap({ align: e.target.value })}>
            <option value="left">Lijevo</option>
            <option value="center">Centar</option>
            <option value="right">Desno</option>
          </select>
        </Field>
        <Field label="Boja teksta">
          <input type="color" value={cap.color} onChange={(e) => setCap({ color: e.target.value })} />
        </Field>
        <Field label="Aktivna riječ">
          <input type="color" value={cap.highlight || '#ffda6b'} onChange={(e) => setCap({ highlight: e.target.value })} />
        </Field>
        <Field label="Boja podloge">
          <input type="color" value={cap.background} onChange={(e) => setCap({ background: e.target.value })} />
        </Field>
        <Field label="Podebljano">
          <input type="checkbox" checked={cap.bold} onChange={(e) => setCap({ bold: e.target.checked })} />
        </Field>
      </div>
      <Slider label="Veličina" value={cap.size} min={16} max={180} onChange={(v) => setCap({ size: v })} unit=" px" />
      <Slider label="Prozirnost podloge" value={cap.opacity} min={0} max={1} step={0.05} onChange={(v) => setCap({ opacity: v })} />
      <Slider label="Obrub" value={cap.outline} min={0} max={18} onChange={(v) => setCap({ outline: v })} />
      <Slider label="Sjena" value={cap.shadow} min={0} max={32} onChange={(v) => setCap({ shadow: v })} />
      <Slider label="Maks. redova" value={cap.lines} min={1} max={5} onChange={(v) => setCap({ lines: v })} />

      <h3>Pozicija</h3>
      <Slider label="Vertikalno" value={Math.round(cap.y * 100)} min={0} max={95} onChange={(v) => setCap({ y: v / 100 })} unit="%" />
      <Slider
        label="Širina"
        value={Math.round(cap.w * 100)}
        min={20}
        max={100}
        onChange={(v) => setCap({ w: v / 100, x: Math.max(0, (1 - v / 100) / 2) })}
        unit="%"
      />
      <p className="cs-hint">Titl možete i povući mišem direktno na videu.</p>

      <h3>Format videa</h3>
      <div className="cs-grid2">
        <Field label="Format">
          <select
            value={fmt}
            onChange={(e) => {
              const [width, height] = dims(e.target.value, media)
              setClip((c) => ({ ...c, width, height }))
            }}
          >
            {FORMATS.map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
            {fmt === 'custom' && <option value="custom">{clip.width + '×' + clip.height}</option>}
          </select>
        </Field>
        <Field label="Popuna">
          <select value={clip.mode} onChange={(e) => setClip((c) => ({ ...c, mode: e.target.value }))}>
            <option value="crop">Izreži (crop)</option>
            <option value="blur">Zamućena pozadina</option>
            <option value="color">Obojena pozadina</option>
          </select>
        </Field>
      </div>
      {clip.mode === 'crop' && (
        <>
          <Slider label="Horizontalni kadar" value={Math.round(clip.x * 100)} min={0} max={100} onChange={(v) => setClip((c) => ({ ...c, x: v / 100 }))} unit="%" />
          <Slider label="Zoom" value={clip.zoom} min={1} max={3} step={0.05} onChange={(v) => setClip((c) => ({ ...c, zoom: v }))} unit="×" />
        </>
      )}
      {clip.mode === 'color' && (
        <Field label="Boja pozadine">
          <input type="color" value={clip.background} onChange={(e) => setClip((c) => ({ ...c, background: e.target.value }))} />
        </Field>
      )}
    </div>
  )
}

function WhisperPanel({
  p,
  report,
  regroup,
}: {
  p: any
  report: Report
  regroup: (n: number) => void
}) {
  const [maxWords, setMaxWords] = useState(4)
  const client = useQueryClient()
  return (
    <div className="cs-style">
      <h3>Raspored titlova</h3>
      <p className="cs-hint">
        Iz vremena riječi napravi kraće titlove, idealne za Reels i TikTok. Ponovo pravi listu titlova.
      </p>
      <Slider label="Najviše riječi po titlu" value={maxWords} min={1} max={14} onChange={setMaxWords} />
      <button className="wide" onClick={() => regroup(maxWords)}>
        <Scissors size={16} /> Preformatiraj titlove
      </button>

      <h3>Uvoz i izvoz titlova</h3>
      <label className="cs-file">
        <Upload size={15} /> Uvezi SRT
        <input
          type="file"
          accept=".srt"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            try {
              await api(root(p) + '/subtitles', 'PUT', { srt: await f.text() })
              await client.invalidateQueries({ queryKey: ['project', p.id] })
              report('Titlovi su uvezeni.')
            } catch (err) {
              report(String(err))
            }
          }}
        />
      </label>
      <div className="cs-links">
        {['srt', 'vtt', 'json'].map((t) => (
          <a key={t} href={'/api' + root(p) + '/subtitles/' + t} download>
            <Download size={14} /> {t.toUpperCase()}
          </a>
        ))}
      </div>
    </div>
  )
}

function ExportPanel({
  p,
  clip,
  jobs,
  render,
}: {
  p: any
  clip: Dict
  jobs: Dict[]
  render: (q: string, preview?: boolean) => void
}) {
  const [quality, setQuality] = useState('standard')
  const exports = p.export.filter((e: Dict) => e.clip === clip.id).reverse()
  const active = jobs.filter(
    (j) => ['render', 'preview'].includes(j.kind) && ['queued', 'running'].includes(j.status),
  )
  const failed = jobs.find((j) => ['render', 'preview'].includes(j.kind) && j.status === 'error')
  return (
    <div className="cs-style">
      <h3>Render videa sa titlovima</h3>
      <p className="cs-hint">
        Izlaz: {clip.width}×{clip.height}, H.264 + AAC, cijeli snimak ({stamp(clip.end - clip.start, false)}). Titlovi se
        renderuju istim alatom kao „Tačan render“ preview.
      </p>
      <Field label="Kvalitet">
        <select value={quality} onChange={(e) => setQuality(e.target.value)}>
          <option value="preview">Brzi (manji fajl)</option>
          <option value="standard">Standardni</option>
          <option value="high">Visoki (sporije)</option>
        </select>
      </Field>
      <button className="cs-accent wide" onClick={() => render(quality)}>
        <Film size={16} /> Renderuj video
      </button>
      <button className="wide" onClick={() => render('preview', true)}>
        Testni preview prvih 5 s
      </button>
      {active.map((j) => (
        <div className="cs-progress" key={j.id}>
          <i style={{ width: Math.round((j.progress || 0) * 100) + '%' }} />
          <span>
            {j.kind === 'preview' ? 'Preview' : 'Render'} · {Math.round((j.progress || 0) * 100)}%
          </span>
        </div>
      ))}
      {failed && !active.length && <p className="cs-warn">Zadnji render nije uspio: {(failed.log || '').slice(-240)}</p>}
      <h3>Gotovi videi</h3>
      {!exports.length && <p className="cs-hint">Još nema renderovanih videa.</p>}
      {exports.map((e: Dict) => (
        <div className="cs-export" key={e.id}>
          <video src={'/api' + root(p) + '/exports/' + e.id} controls preload="metadata" />
          <div>
            <b>{e.kind === 'preview' ? 'Preview' : 'Finalni MP4'}</b>
            <small>
              {e.meta?.width}×{e.meta?.height} · {stamp(e.meta?.duration || 0, false)} · {e.quality}
            </small>
            <div className="cs-links">
              <a href={'/api' + root(p) + '/exports/' + e.id + '?download=true'} download>
                <Download size={14} /> MP4
              </a>
              <a href={'/api' + root(p) + '/exports/' + e.id + '?srt=true&download=true'} download>
                <Download size={14} /> SRT
              </a>
              <button
                className="link"
                onClick={() => api(root(p) + '/exports/' + e.id + '/folder', 'POST').catch(() => {})}
              >
                Otvori folder
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

const loadedFonts = new Set<string>()
function cssFont(font: string) {
  if (font === 'Arial') return 'Arial, sans-serif'
  if (font === 'Georgia') return 'Georgia, serif'
  return `"cs-${font}", Arial, sans-serif`
}
function useFont(font: string, pid: string) {
  useEffect(() => {
    if (['Arial', 'Georgia'].includes(font) || loadedFonts.has(font)) return
    loadedFonts.add(font)
    const url = font === 'Blinker' ? '/api/fonts/blinker' : '/api/projects/' + pid + '/assets/' + font
    const face = new FontFace('cs-' + font, `url(${url})`)
    face.load().then((f) => document.fonts.add(f)).catch(() => loadedFonts.delete(font))
  }, [font, pid])
}

function Stage({
  p,
  clip,
  rows,
  time,
  video,
  exact,
  setCap,
  onPlay,
  onPause,
  onSeeked,
}: {
  p: any
  clip: Dict
  rows: Seg[]
  time: number
  video: React.RefObject<HTMLVideoElement | null>
  exact: boolean
  setCap: (p: Dict) => void
  onPlay: () => void
  onPause: () => void
  onSeeked: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const W = clip.width,
    H = clip.height,
    cap = clip.captions
  useFont(cap.font, p.id)
  useEffect(() => {
    const el = area.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const aw = el.clientWidth,
        ah = el.clientHeight
      const k = Math.min(aw / W, ah / H)
      setSize({ w: Math.floor(W * k), h: Math.floor(H * k) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [W, H])
  const k = size.w / W
  const current = cap.visible ? captionAt(rows, time, cap) : null

  // Exact server-side overlay (same rasterizer as the MP4 render), debounced.
  const [png, setPng] = useState('')
  const key = exact ? JSON.stringify([clip.captions, W, H, current?.seg.id, current?.highlight, current?.words.join(' ')]) : ''
  useEffect(() => {
    if (!exact) return
    let url = ''
    const t = setTimeout(async () => {
      try {
        const token = (await api('/session')).token
        const r = await fetch('/api' + root(p) + '/overlay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Studio-Token': token },
          body: JSON.stringify({ clip: { ...clip, layers: [] }, time: Math.min(time, clip.end - clip.start) }),
        })
        if (r.ok) {
          url = URL.createObjectURL(await r.blob())
          setPng(url)
        }
      } catch {
        /* preview is best-effort */
      }
    }, 120)
    return () => {
      clearTimeout(t)
      if (url) URL.revokeObjectURL(url)
    }
  }, [key])

  const drag = useRef<{ y0: number; cy: number } | null>(null)
  const media = p.media
  const videoStyle: React.CSSProperties =
    clip.mode === 'crop'
      ? {
          objectFit: 'cover',
          objectPosition: `${clip.x * 100}% ${clip.y * 100}%`,
          transform: `scale(${clip.zoom})`,
          transformOrigin: `${clip.x * 100}% ${clip.y * 100}%`,
        }
      : { objectFit: 'contain' }
  const pad = Math.max(2, Math.round(cap.w * W * 0.018)) * k
  const lh = Math.ceil(cap.size * 1.22) * k
  return (
    <div className="cs-stage-area" ref={area}>
      <div
        className="cs-stage"
        ref={box}
        style={{
          width: size.w,
          height: size.h,
          background: clip.mode === 'color' ? clip.background : '#000',
        }}
      >
        {clip.mode === 'blur' && media.video && (
          <img className="cs-blur" src={source(p) + '?thumbnail=true'} alt="" />
        )}
        {media.video ? (
          <Player
            project={p}
            ref={video}
            src={source(p)}
            preload="auto"
            playsInline
            style={videoStyle}
            onPlay={onPlay}
            onPause={onPause}
            onSeeked={onSeeked}
            onClick={() => {
              const v = video.current
              if (v) v.paused ? v.play() : v.pause()
            }}
          />
        ) : (
          <>
            <Player project={p} ref={video} src={source(p)} style={{ display: 'none' }} onPlay={onPlay} onPause={onPause} onSeeked={onSeeked} />
            <div className="cs-audio-only">
              <AudioLines size={42} />
            </div>
          </>
        )}
        {exact && png ? (
          <img className="cs-exact" src={png} alt="" />
        ) : (
          current && (
            <div
              className="cs-caption"
              title="Povucite da pomjerite titl"
              style={{
                left: cap.x * size.w,
                top: cap.y * size.h,
                width: cap.w * size.w,
                fontFamily: cssFont(cap.font),
                fontWeight: cap.bold ? 700 : 400,
                fontSize: cap.size * k,
                lineHeight: lh + 'px',
                textAlign: cap.align,
                color: cap.color,
              }}
              onPointerDown={(e) => {
                e.preventDefault()
                ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
                drag.current = { y0: e.clientY, cy: cap.y }
              }}
              onPointerMove={(e) => {
                if (!drag.current || !size.h) return
                const y = drag.current.cy + (e.clientY - drag.current.y0) / size.h
                setCap({ y: Math.round(Math.max(0, Math.min(0.95, y)) * 1000) / 1000 })
              }}
              onPointerUp={() => (drag.current = null)}
            >
              <div
                className="cs-caption-box"
                style={{
                  padding: pad,
                  borderRadius: pad,
                  background: cap.opacity
                    ? cap.background + Math.round(cap.opacity * 255).toString(16).padStart(2, '0')
                    : 'transparent',
                  display: '-webkit-box',
                  WebkitLineClamp: cap.lines,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {current.words.map((w, i) => (
                  <span
                    key={i}
                    style={{
                      color: i === current.highlight ? cap.highlight || '#ffda6b' : undefined,
                      WebkitTextStroke: cap.outline ? `${cap.outline * 2 * k}px #111111` : undefined,
                      paintOrder: 'stroke fill',
                      textShadow: cap.shadow
                        ? `${cap.shadow * k}px ${cap.shadow * k}px 0 #000`
                        : undefined,
                    }}
                  >
                    {w}
                    {i < current.words.length - 1 ? ' ' : ''}
                  </span>
                ))}
              </div>
            </div>
          )
        )}
      </div>
    </div>
  )
}

function Timeline({
  p,
  rows,
  time,
  duration,
  seek,
  selected,
  select,
  hist,
  split,
  merge,
  add,
  remove,
  playing,
  range,
  setRange,
  marks,
}: {
  range: Range
  setRange: (r: Range) => void
  marks: Map<number, Dict>
  p: any
  rows: Seg[]
  time: number
  duration: number
  seek: (t: number) => void
  selected: number | null
  select: (n: number | null) => void
  hist: ReturnType<typeof useHistory>
  split: () => void
  merge: () => void
  add: () => void
  remove: () => void
  playing: boolean
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const [viewW, setViewW] = useState(800)
  const [zoom, setZoom] = useState(0) // 0 = fit whole video
  const zoomed = useRef(false)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      setViewW(el.clientWidth)
      // Start zoomed so about a minute is visible, like a classic editor.
      if (!zoomed.current && el.clientWidth > 100) {
        zoomed.current = true
        const fit = (el.clientWidth - 24) / duration
        setZoom(Math.max(0, Math.min(14, Math.round(Math.log(el.clientWidth / 60 / fit) / Math.log(1.6)))))
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const fit = Math.max(1, (viewW - 24) / duration)
  const pps = fit * Math.pow(1.6, zoom)
  const width = Math.max(viewW - 24, duration * pps)

  // The playhead stays fixed in the centre; the content scrolls under it.
  const pad = Math.round(viewW / 2)
  const [scrollX, setScrollX] = useState(0)
  useEffect(() => {
    const el = scroller.current
    if (!el || scrub.current || drag.current || rdrag.current) return
    el.scrollLeft = time * pps
  }, [time, pps, pad])

  const wave = useQuery({
    queryKey: ['waveform', p.id],
    queryFn: () => api('/projects/' + p.id + '/waveform'),
    enabled: !!p.media.audio,
    staleTime: Infinity,
  })
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = canvas.current,
      peaks: number[] = wave.data?.peaks
    if (!c || !peaks) return
    c.width = peaks.length * 2
    c.height = 96
    const g = c.getContext('2d')!
    g.clearRect(0, 0, c.width, c.height)
    g.fillStyle = '#6b7080'
    peaks.forEach((v, i) => {
      const h = Math.max(2, v * 88)
      g.fillRect(i * 2, 48 - h / 2, 1.2, h)
    })
  }, [wave.data])

  const step = useMemo(() => {
    const target = 90 / pps
    return [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].find((s) => s >= target) || 3600
  }, [pps])
  const ticks = []
  for (let t = 0; t <= duration; t += step) ticks.push(t)

  const drag = useRef<{
    id: number
    kind: 'move' | 'l' | 'r'
    x0: number
    orig: Seg[]
    seg: Seg
    moved: boolean
  } | null>(null)
  function onDown(e: React.PointerEvent, s: Seg, kind: 'move' | 'l' | 'r') {
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { id: s.id, kind, x0: e.clientX, orig: rows, seg: s, moved: false }
    select(s.id)
  }
  function onMove(e: React.PointerEvent) {
    const d = drag.current
    if (!d) return
    const dt = (e.clientX - d.x0) / pps
    if (Math.abs(e.clientX - d.x0) > 2) d.moved = true
    if (!d.moved) return
    const i = d.orig.findIndex((r) => r.id === d.id)
    const prevEnd = i > 0 ? d.orig[i - 1].end : 0
    const nextStart = i < d.orig.length - 1 ? d.orig[i + 1].start : duration
    const s = d.seg
    let start = s.start,
      end = s.end
    if (d.kind === 'move') {
      const len = s.end - s.start
      start = Math.max(prevEnd, Math.min(nextStart - len, s.start + dt))
      end = start + len
    } else if (d.kind === 'l') start = Math.max(prevEnd, Math.min(s.end - MIN, s.start + dt))
    else end = Math.min(nextStart, Math.max(s.start + MIN, s.end + dt))
    const next = d.orig.map((r) => (r.id === d.id ? retime(s, start, end) : r))
    hist.live(next)
  }
  function onUp() {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!d.moved) {
      seek(d.seg.start + 0.001)
      return
    }
    hist.commit(rows, d.orig)
  }

  const fromEvent = (e: React.PointerEvent | React.MouseEvent) => {
    const el = scroller.current!
    const x = e.clientX - el.getBoundingClientRect().left + el.scrollLeft - pad
    return Math.max(0, Math.min(duration, x / pps))
  }
  const scrub = useRef(false)
  const rdrag = useRef<{ kind: 'l' | 'r' | 'm'; x0: number; r: { start: number; end: number } } | null>(null)
  function rangeDown(e: React.PointerEvent, kind: 'l' | 'r' | 'm') {
    if (!range) return
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    rdrag.current = { kind, x0: e.clientX, r: range }
  }
  function rangeMove(e: React.PointerEvent) {
    const d = rdrag.current
    if (!d) return
    const dt = (e.clientX - d.x0) / pps
    let { start, end } = d.r
    if (d.kind === 'l') start = Math.max(0, Math.min(end - 1, start + dt))
    else if (d.kind === 'r') end = Math.min(duration, Math.max(start + 1, end + dt))
    else {
      const len = end - start
      start = Math.max(0, Math.min(duration - len, start + dt))
      end = start + len
    }
    setRange({ start: round3(start), end: round3(end) })
  }

  return (
    <section className="cs-timeline">
      <div className="cs-toolbar">
        <div className="cs-tools">
          <button onClick={add} title="Dodaj titl na poziciji playheada">
            <Plus size={16} /> Dodaj titl
          </button>
          <button onClick={split} title="Podijeli titl na playheadu (S)">
            <Scissors size={16} /> Split
          </button>
          <button onClick={merge} title="Spoji sa sljedećim titlom">
            <Merge size={16} /> Spoji
          </button>
          <button onClick={remove} disabled={selected == null} title="Obriši odabrani titl (Delete)">
            <Trash2 size={16} /> Obriši
          </button>
        </div>
        <div className="cs-tools">
          <button aria-label="Poništi" title="Poništi (Ctrl+Z)" onClick={hist.undo}>
            <Undo2 size={16} />
          </button>
          <button aria-label="Ponovi" title="Ponovi (Ctrl+Shift+Z)" onClick={hist.redo}>
            <Redo2 size={16} />
          </button>
          <span className="cs-sep" />
          <button aria-label="Umanji timeline" onClick={() => setZoom((z) => Math.max(0, z - 1))}>
            <ZoomOut size={16} />
          </button>
          <input
            type="range"
            aria-label="Zoom timelinea"
            min={0}
            max={14}
            value={zoom}
            onChange={(e) => setZoom(+e.target.value)}
          />
          <button aria-label="Uvećaj timeline" onClick={() => setZoom((z) => Math.min(14, z + 1))}>
            <ZoomIn size={16} />
          </button>
        </div>
      </div>
      <div className="cs-tracks">
        <div className="cs-heads">
          <div className="cs-head ruler" />
          <div className="cs-head" title="Titlovi">
            <CaptionsIcon size={16} />
          </div>
          {p.media.video && (
            <div className="cs-head" title="Video">
              <Film size={16} />
            </div>
          )}
          <div className="cs-head" title="Audio">
            <AudioLines size={16} />
          </div>
        </div>
        <div
          className="cs-scroll"
          ref={scroller}
          onScroll={(e) => setScrollX((e.target as HTMLElement).scrollLeft)}
          onWheel={(e) => {
            if (e.ctrlKey) {
              e.preventDefault()
              setZoom((z) => Math.max(0, Math.min(14, z + (e.deltaY < 0 ? 1 : -1))))
            }
          }}
        >
          <div className="cs-inner" style={{ width: width + 2 * pad }}>
            <div
              className="cs-ruler"
              onPointerDown={(e) => {
                scrub.current = true
                ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
                seek(fromEvent(e))
              }}
              onPointerMove={(e) => scrub.current && seek(fromEvent(e))}
              onPointerUp={() => (scrub.current = false)}
            >
              {ticks.map((t) => (
                <span key={t} style={{ left: pad + t * pps }}>
                  {stamp(t, step < 1)}
                </span>
              ))}
              <i className="cs-progressbar" style={{ width: time * pps }} />
            </div>
            <div className="cs-track captions" onPointerMove={onMove} onPointerUp={onUp}>
              {rows.map((s) => {
                const w = (s.end - s.start) * pps
                return (
                  <div
                    key={s.id}
                    className={
                      'cs-block' +
                      (s.id === selected ? ' selected' : '') +
                      (s.start <= time && time < s.end ? ' live' : '') +
                      (marks.has(s.id) ? ' ai' : '')
                    }
                    style={{ left: pad + s.start * pps, width: Math.max(3, w) }}
                    title={s.text}
                    onPointerDown={(e) => onDown(e, s, 'move')}
                  >
                    {w > 28 && <b>T</b>}
                    {w > 50 && <span>{s.text}</span>}
                    <i className="h l" onPointerDown={(e) => onDown(e, s, 'l')} />
                    <i className="h r" onPointerDown={(e) => onDown(e, s, 'r')} />
                  </div>
                )
              })}
            </div>
            {p.media.video && (
              <div
                className="cs-track film"
                onClick={(e) => seek(fromEvent(e))}
              >
                {(() => {
                  // Many small frames instead of one stretched image; only visible tiles render.
                  const tw = 60
                  const n = Math.ceil((duration * pps) / tw)
                  const first = Math.max(0, Math.floor((scrollX - pad) / tw) - 2)
                  const last = Math.min(n, Math.ceil((scrollX + viewW) / tw) + 2)
                  const tiles = []
                  for (let i = first; i < last; i++) {
                    const tc = ((i + 0.5) * tw) / pps
                    const f = Math.min(FILM - 1, Math.floor((tc / duration) * FILM))
                    tiles.push(
                      <i
                        key={i}
                        className="pe-frame"
                        style={{
                          left: pad + i * tw,
                          width: Math.min(tw, duration * pps - i * tw),
                          backgroundImage: `url(/api/projects/${p.id}/filmstrip)`,
                          backgroundSize: `${FILM * tw}px 100%`,
                          backgroundPosition: `${-f * tw}px 0`,
                        }}
                      />,
                    )
                  }
                  return tiles
                })()}
                {rows
                  .filter((s) => s.id === selected)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="cs-film-sel"
                      style={{ left: pad + s.start * pps, width: (s.end - s.start) * pps }}
                    />
                  ))}
              </div>
            )}
            <div className="cs-track audio" onClick={(e) => seek(fromEvent(e))}>
              <canvas ref={canvas} style={{ left: pad, width }} />
            </div>
            {range && (
              <div
                className="pe-range-box"
                style={{ left: pad + range.start * pps, width: Math.max(4, (range.end - range.start) * pps) }}
                onPointerDown={(e) => rangeDown(e, 'm')}
                onPointerMove={rangeMove}
                onPointerUp={() => (rdrag.current = null)}
                title="Odabrani raspon · povucite rubove"
              >
                <i className="l" aria-label="Početak raspona" onPointerDown={(e) => rangeDown(e, 'l')} />
                <span>
                  {stamp(range.start, false)} – {stamp(range.end, false)}
                </span>
                <i className="r" aria-label="Kraj raspona" onPointerDown={(e) => rangeDown(e, 'r')} />
              </div>
            )}
            <div className="cs-playhead" style={{ left: pad + time * pps }}>
              <i />
              <em className="pe-pill">
                {stamp(time)} / {stamp(duration, false)}
              </em>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
