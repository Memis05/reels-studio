import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { desktop, recoveryKey } from './desktop'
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
  ArrowLeft,
  ArrowRight,
  Pencil,
  Crop,
  Layers,
  Library,
  Type,
  Scan,
  ArrowLeftToLine,
  ArrowRightToLine,
} from 'lucide-react'
import { api, root, source } from './api'
import { Player } from './player'
import { ResultVideo, SpeedSelect } from './speed'
import { useRenderQuality } from './encoder'
import { AiPanel, GeneratePanel, HighlightsPanel, Proposal, PublishPanel } from './steps'
import { clock, Edge, GAP, moveEdge, Range, RangeMenu } from './timerange'
import {
  CAPTION_DEFAULTS,
  CaptionStyleEditor,
  CaptionText,
  ColorRow,
  Field,
  Group,
  NumberField,
  PRESETS,
  Seg,
  Slider,
  Word,
  captionAt,
  retime as retimeText,
  timedWords,
  useFont,
} from './captions'
import {
  CaptionsPanel,
  ClipPanel,
  LayersPanel,
  LibraryPanel,
  LIB_KIND,
  reveal,
  ReelStage,
  ReelState,
  Step,
  bumperLength,
  edits,
  layerName,
  newLayer,
  useCatalog,
  useReel,
} from './reel'
import { HighlightsGallery } from './gallery'
import './reels.css'
import './studio.css'
import './project.css'

const STEPS = [
  ['generate', Captions, '1 · Generiši titlove', 'Whisper model, cijeli video ili raspon'],
  ['captions', TextCursorInput, '2 · Titlovi', 'Pregled, tekst i vrijeme svakog titla'],
  ['ai', Sparkles, '3 · AI dorada', 'Pošalji titlove ili dio na AI poboljšanje'],
  ['highlights', Scissors, '4 · Highlights i reels', 'AI prijedlozi isječaka, layeri, intro/outro'],
  ['publish', Send, '5 · Objava', 'Generisani reelsi: Instagram, Facebook, TikTok, YouTube'],
] as const
const REEL_TABS = [
  ['reel-clip', Crop, 'Isječak', 'Trajanje, format i kadar'],
  ['reel-text', TextCursorInput, 'Tekst titlova', 'Ispravi, dodaj ili obriši riječi dok slušaš reels'],
  ['reel-captions', Type, 'Stil titlova', 'Izgled i pattern titlova'],
  ['reel-library', Library, 'Biblioteka', 'Intro, outro, overlay i fontovi'],
  ['reel-layers', Layers, 'Layeri', 'Tekst, naslovi i oblici preko videa'],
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
  const past = useRef<Step<Seg[]>[]>([]),
    future = useRef<Step<Seg[]>[]>([])
  const commit = useCallback((next: Seg[], previous?: Seg[]) => {
    const at = ++edits.n
    setRows((cur) => {
      past.current.push({ value: previous || cur, at })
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
      future.current.push({ value: cur, at: prev.at })
      return prev.value
    })
  }, [])
  const redo = useCallback(() => {
    setRows((cur) => {
      const next = future.current.pop()
      if (!next) return cur
      past.current.push({ value: cur, at: next.at })
      return next.value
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
  const [reelId, setReelId] = useState<string | null>(null)
  const reel = useReel(p, reelId, report)
  const rclip = reelId ? reel.clip : null
  const [rtarget, rchoose] = useState('crop')
  const [safe, setSafe] = useState(false)
  const [clean, setClean] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const [focusSug, setFocusSug] = useState<string | null>(null)
  const [focus, setFocus] = useState<{ start: number; end: number; key: string } | undefined>()
  const catalog = useCatalog()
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
      setSaveState(JSON.stringify(rowsRef.current)===body?'saved':'dirty')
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
      setClipState(JSON.stringify(clipRef.current)===body?'saved':'dirty')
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
  const [typing,setTyping]=useState<{id:number,text:string}|null>(null)
  useEffect(()=>{
    if(!desktop)return
    function input(e:Event){
      const el=e.target as HTMLInputElement
      if(!el.dataset?.segment)return
      const id=Number(el.dataset.segment)
      const row=rows.find(r=>r.id===id)
      if(!row)return
      const text=el.dataset.word===undefined?el.value:textOf(timedWords(row).map((w,i)=>i===Number(el.dataset.word)?{...w,word:' '+el.value}:w))
      setTyping(text===row.text?null:{id,text})
    }
    const reset=(e:Event)=>{if((e.target as HTMLElement).dataset?.segment)setTyping(null)}
    document.addEventListener('input',input)
    document.addEventListener('focusout',reset)
    return ()=>{document.removeEventListener('input',input);document.removeEventListener('focusout',reset)}
  },[rows])
  const restoring = useRef<Dict|null>(null)
  useEffect(()=>{
    if(!desktop)return
    try{
      const draft=JSON.parse(localStorage.getItem(recoveryKey)||'null')
      if(draft?.pid!==p.id)return
      if(draft.rows)hist.commit(draft.rows)
      if(draft.clip?.id===clip.id)setClip(draft.clip)
      if(draft.reel&&p.clip.some((c:Dict)=>c.id===draft.reel.id)){
        restoring.current=draft.reel
        setReelId(draft.reel.id)
      }
    }catch{report('Oporavak nije uspio.')}
  },[p.id])
  useEffect(()=>{
    if(restoring.current&&rclip?.id===restoring.current.id){
      reel.commit(restoring.current)
      restoring.current=null
    }
  },[rclip])
  useEffect(()=>{
    if(!desktop||restoring.current)return
    const changed=!!typing||JSON.stringify(rows)!==lastSaved.current||JSON.stringify(clip)!==clipSaved.current||reel.state!=='saved'
    desktop.state(changed)
    try{
      if(changed){
        const draft=typing?rows.map(s=>s.id===typing.id?{...s,text:typing.text,words:retimeText(s,typing.text)}:s):rows
        const body=JSON.stringify({pid:p.id,rows:draft,clip,reel:rclip})
        desktop.snapshot(body).catch(e=>report(String(e)))
        localStorage.setItem(recoveryKey,body)
      }
      else if(JSON.parse(localStorage.getItem(recoveryKey)||'null')?.pid===p.id){
        localStorage.removeItem(recoveryKey)
        desktop.snapshot(null).catch(e=>report(String(e)))
      }
    }catch{report('Nema prostora za kopiju oporavka.')}
  },[rows,clip,rclip,saveState,clipState,reel.state,typing])
  useEffect(()=>desktop?.subscribe(async command=>{
    if(command!=='save'&&command!=='copy')return
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
    await new Promise(resolve=>requestAnimationFrame(resolve))
    if(!await flushRows()||!await flushClip()||!await reel.flush())return
    try{
      if(command==='copy'){
        const other=await api(root(p)+'/duplicate','POST')
        await client.invalidateQueries({queryKey:['projects']})
        location.hash=other.id
      }else report('Projekat je sačuvan.')
    }catch(e){report(String(e))}
  }))
  const setCap = (patch: Dict) => setClip((c) => ({ ...c, captions: { ...c.captions, ...patch } }))

  // While a reel is open, playback stays inside its range.
  const bounds = useRef<[number, number] | null>(null)
  bounds.current = rclip ? [rclip.start, rclip.end] : null

  // Smooth playhead while playing.
  useEffect(() => {
    let frame = 0
    const tick = () => {
      const v = video.current,
        b = bounds.current
      if (v) {
        if (b && !v.paused && v.currentTime >= b[1]) {
          v.pause()
          v.currentTime = b[1]
        }
        setTime(v.currentTime)
      }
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
    const b = bounds.current
    if (v.paused) {
      if (b && (v.currentTime < b[0] || v.currentTime >= b[1] - 0.03)) v.currentTime = b[0]
      v.play().catch((e) => report(String(e)))
    } else v.pause()
  }, [report])

  const nextId = () => Math.max(0, ...rows.map((s) => s.id)) + 1
  const activeIndex = rows.findIndex((s) => s.start <= time && time < s.end)
  const target = selected ?? (activeIndex >= 0 ? rows[activeIndex]?.id : null)

  function updateSeg(id: number, patch: Partial<Seg>) {
    hist.commit(rows.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }
  function editText(s: Seg, text: string) {
    // Unchanged words keep their audio timing; new words are re-timed between them.
    updateSeg(s.id, { text, words: retimeText(s, text) })
  }
  function editWord(s: Seg, i: number, value: string) {
    const v = value.trim()
    const all = timedWords(s)
    if (v === all[i]?.word.trim()) return
    const words = v
      ? all.map((w, j) => (j === i ? { ...w, word: (w.word.startsWith(' ') ? ' ' : '') + v } : w))
      : all.filter((_, j) => j !== i)
    if (!words.length) return remove(s.id)
    const text = textOf(words)
    // Several words typed over one share its time, so each is highlighted on its own.
    updateSeg(s.id, { words: /\s/.test(v) ? retimeText({ ...s, words: all }, text) : words, text })
  }
  /** Insert text before word `i`; it takes its time from the pause there or from its neighbours. */
  function addWord(s: Seg, i: number, value: string) {
    if (!value.trim()) return
    const parts = timedWords(s).map((w) => w.word.trim())
    parts.splice(i, 0, value.trim())
    editText(s, parts.join(' '))
  }
  /** Swap a word with its neighbour. The times stay in place, because the speech itself does not change. */
  function moveWord(s: Seg, i: number, by: number) {
    const words = timedWords(s).map((w) => ({ ...w }))
    const other = words[i + by]
    if (!other) return
    ;[words[i].word, other.word] = [other.word, words[i].word]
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
    setTab(rclip ? 'reel-text' : 'captions')
  }

  // In a reel both the captions and the reel can change; undo goes through them in the order they were made.
  const reelFrom = useRef(0)
  const lastEdit = (h: { past: React.RefObject<Step<unknown>[]> }) => h.past.current.at(-1)?.at ?? 0
  function undoReel() {
    const text = lastEdit(hist)
    if (text > reelFrom.current && text > lastEdit(reel)) hist.undo()
    else reel.undo()
  }
  function redoReel() {
    const after = Math.max(reelFrom.current, lastEdit(hist), lastEdit(reel))
    const next = (h: { future: React.RefObject<Step<unknown>[]> }) => {
      const at = h.future.current.at(-1)?.at ?? 0
      return at > after ? at : Infinity
    }
    const text = next(hist),
      clip = next(reel)
    if (text < clip) hist.redo()
    else if (clip < Infinity) reel.redo()
  }

  // While a reel plays, the text panel follows the speaker: the selection ends with its caption,
  // unless something is being typed.
  const activeId = activeIndex >= 0 ? rows[activeIndex].id : null
  useEffect(() => {
    if (!playing || !rclip || selected == null || activeId == null || activeId === selected) return
    if (!typingInList()) select(null)
  }, [playing, activeId])

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      // Space keeps controlling playback after the speed was chosen.
      const speed = el.tagName === 'SELECT' && e.code === 'Space' && el.closest('.pe-speed')
      if ((['INPUT', 'TEXTAREA', 'SELECT', 'OPTION'].includes(el.tagName) && !speed) || el.isContentEditable) return
      if (document.querySelector('.pe-modal')) return
      if (e.code === 'Space') {
        e.preventDefault()
        toggle()
      } else if (rclip) {
        const key = e.key.toLowerCase()
        if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
          e.preventDefault()
          if (key === 'y' || e.shiftKey) redoReel()
          else undoReel()
        } else if (key === 'i' && !e.ctrlKey) markIn()
        else if (key === 'o' && !e.ctrlKey) markOut()
        else if (key === 'c' && !e.ctrlKey && !e.metaKey) setClean((v) => !v)
        else if (e.key === 'Delete' && rclip.layers.some((l: Dict) => l.id === rtarget)) {
          reel.commit((c) => ({ ...c, layers: c.layers.filter((l: Dict) => l.id !== rtarget) }))
          rchoose('crop')
        } else if (e.key === 'Delete' && tab === 'reel-text') remove(selected)
        else if (e.key === 'ArrowLeft') seek(time - (e.shiftKey ? 5 : 1 / 25))
        else if (e.key === 'ArrowRight') seek(time + (e.shiftKey ? 5 : 1 / 25))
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

  const rendering = useRef(false)
  async function render(quality: string, preview = false) {
    if(rendering.current)return
    if (!rows.length) {
      report('Prvo napravite titlove (Whisper ili ručno).')
      return
    }
    rendering.current=true
    try {
      if (!(await flushRows()) || !(await flushClip())) return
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
    } finally {
      rendering.current=false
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
    'reel-clip': 'Reels · Isječak',
    'reel-text': 'Reels · Tekst titlova',
    'reel-captions': 'Reels · Stil titlova',
    'reel-library': 'Reels · Biblioteka',
    'reel-layers': 'Reels · Layeri',
  }
  const studioCaptions = clip.captions
  function openReel(id: string, clips: Dict[] = p.clip) {
    const c = clips.find((x: Dict) => x.id === id)
    video.current?.pause()
    rchoose('crop')
    select(null)
    reelFrom.current = edits.n
    sessionStorage.setItem('reels.open.' + p.id, id)
    setReelId(id)
    setTab('reel-clip')
    if (c) {
      setFocus({ start: c.start, end: c.end, key: id + Date.now() })
      seek(c.start)
    }
  }
  // Reopen the reel that was being edited before a reload.
  useEffect(() => {
    const id = sessionStorage.getItem('reels.open.' + p.id)
    if (id && p.clip.some((c: Dict) => c.id === id)) openReel(id)
  }, [])
  async function closeReel(next: string | null = 'highlights') {
    await reel.flush()
    video.current?.pause()
    sessionStorage.removeItem('reels.open.' + p.id)
    setReelId(null)
    setTab(next)
  }
  /** New reels inherit the caption look chosen in the main editor. */
  async function styleNew(clips: Dict[]) {
    for (const c of clips)
      await api(root(p) + '/clips/' + c.id, 'PUT', {
        ...c,
        captions: { ...c.captions, ...studioCaptions, visible: true },
      })
  }
  async function make(ids: string[]) {
    try {
      if (!(await flushClip())) return
      const clips = await api(root(p) + '/clips/select', 'POST', { ids })
      await styleNew(clips)
      await client.invalidateQueries({ queryKey: ['project', p.id] })
      report(clips.length > 1 ? clips.length + ' reelsa je napravljeno.' : 'Reels je napravljen.')
      openReel(clips[0].id, clips)
    } catch (e) {
      report(String(e))
    }
  }
  async function makeFromRange(r: { start: number; end: number }) {
    try {
      if (!(await flushClip())) return
      const n = p.clip.filter((c: Dict) => !c.social?.studio).length + 1
      const c = await api(root(p) + '/clips', 'POST', { title: 'Reels ' + n, start: r.start, end: r.end })
      await styleNew([c])
      await client.invalidateQueries({ queryKey: ['project', p.id] })
      setRange(null)
      openReel(c.id, [c])
    } catch (e) {
      report(String(e))
    }
  }
  async function removeSuggestions(ids: string[]) {
    try {
      await Promise.all(ids.map((id) => api(root(p) + '/suggestions/' + encodeURIComponent(id), 'DELETE')))
      await client.invalidateQueries({ queryKey: ['project', p.id] })
      report(ids.length > 1 ? ids.length + ' prijedloga uklonjeno.' : 'Prijedlog uklonjen.')
    } catch (e) {
      report(String(e))
    }
  }
  function markIn() {
    if (!rclip) return
    if (time >= rclip.end - 0.5) return report('Početak mora biti prije kraja reelsa.')
    reel.commit((c) => ({ ...c, start: round3(Math.max(0, time)) }))
  }
  function markOut() {
    if (!rclip) return
    if (time <= rclip.start + 0.5) return report('Kraj mora biti poslije početka reelsa.')
    reel.commit((c) => ({ ...c, end: round3(Math.min(duration, time)) }))
  }
  function addLayer(type: string) {
    if (!rclip) return
    // New layers cover the whole reel so they are visible wherever the playhead is.
    const l = newLayer(type, 0)
    reel.commit((c) => ({ ...c, layers: [...c.layers, l] }))
    rchoose(l.id)
    setTab('reel-layers')
    reveal()
  }
  const direct = useRenderQuality('high')
  async function renderReel(preview: boolean) {
    if (!rclip) return
    if (!(await flushRows()) || !(await reel.flush())) return
    try {
      await api(root(p) + '/render', 'POST', { ids: [rclip.id], preview, quality: preview ? 'standard' : direct.quality, confirm: true })
      report(preview ? 'Testni preview reelsa (5 s) je u redu.' : 'Generisanje reelsa je pokrenuto.')
      client.invalidateQueries()
      await closeReel('publish')
    } catch (e) {
      report(String(e))
    }
  }
  const chooseTarget = (t: string) => {
    rchoose(t)
    if (!tab) return
    if (t === 'captions') {
      if (tab === 'reel-text') select(activeId)
      else setTab('reel-captions')
    }
    else if (t !== 'crop') setTab('reel-layers')
  }

  const reels = p.clip.filter((c: Dict) => !c.social?.studio)
  const gallery = !rclip && tab === 'highlights'
  const analysing = jobs.some((j) => j.kind === 'analysis' && ['queued', 'running'].includes(j.status))
  // The reels editor saves the reel and, when its text is corrected, the captions.
  const reelSave = (['error', 'saving', 'dirty'] as const).find((s) => s === reel.state || s === saveState) ?? 'saved'
  const reelStatus =
    reelSave === 'error'
      ? 'Greška pri spremanju ' + (reel.state === 'error' ? 'reelsa' : 'titlova')
      : reelSave === 'saving'
        ? 'Spremanje…'
        : reelSave === 'dirty'
          ? 'Nespremljene izmjene'
          : 'Reels spremljen'

  return (
    <div className={'cs pe' + (tab ? '' : ' no-panel') + (rclip ? ' pe-reel-mode' : '')}>
      <header className="pe-top">
        {rclip ? (
          <div className="pe-top-l">
            <button className="pe-icon" aria-label="Nazad na highlights" title="Nazad na highlights" onClick={() => closeReel()}>
              <ArrowLeft size={17} />
            </button>
            <h1 title={p.name + ' / ' + rclip.title}>
              <span className="pe-crumb">{p.name}</span>
              <span className="pe-crumb-sep">/</span>
              <Clapperboard size={14} /> {rclip.title}
            </h1>
          </div>
        ) : (
          <div className="pe-top-l">
            <button className="pe-icon" aria-label="Nazad na projekte" title="Nazad na projekte" onClick={async() => {
              if(desktop&&(!(await flushRows())||!(await flushClip())||!(await reel.flush())))return
              desktop?.state(false)
              if(desktop){localStorage.removeItem(recoveryKey);await desktop.snapshot(null).catch(e=>report(String(e)))}
              go('Projekti')
            }}>
              <PanelLeft size={17} />
            </button>
            <h1 title={p.name}>{p.name}</h1>
          </div>
        )}
        <div className="pe-top-r">
          {running.map((j) => (
            <span className="pe-job" key={j.id}>
              <i style={{ width: Math.round((j.progress || 0) * 100) + '%' }} />
              {JOB_NAMES[j.kind] || j.kind} {Math.round((j.progress || 0) * 100)}%
            </span>
          ))}
          {rclip ? (
            <>
              <span className={'pe-icon pe-save ' + reelSave} title={reelStatus} aria-label={reelStatus}>
                {reelSave === 'saving' ? <Loader2 size={16} className="pe-spin" /> : <Check size={16} />}
              </span>
              <button className="pe-icon" aria-label="Poništi" title="Poništi (Ctrl+Z)" onClick={undoReel}>
                <Undo2 size={16} />
              </button>
              <button className="pe-icon" aria-label="Ponovi" title="Ponovi (Ctrl+Shift+Z)" onClick={redoReel}>
                <Redo2 size={16} />
              </button>
              <button
                className={'pe-icon' + (safe ? ' on' : '')}
                aria-label="Sigurne zone"
                aria-pressed={safe}
                title="Sigurne zone za Instagram/TikTok"
                onClick={() => setSafe(!safe)}
              >
                <Scan size={16} />
              </button>
              <button
                className={'pe-icon' + (clean ? ' on' : '')}
                aria-label="Prikaz kao u renderu"
                aria-pressed={clean}
                title="Prikaz kao u renderu: bez okvira i oznaka (C)"
                onClick={() => setClean(!clean)}
              >
                <Eye size={16} />
              </button>
              <button className="pe-ghost sm" onClick={() => renderReel(true)}>
                Testni preview
              </button>
              {direct.error && <small role="alert">{String(direct.error)}</small>}
              <button className="pe-download" disabled={direct.pending} onClick={() => renderReel(false)}>
                <Film size={15} /> Generiši reels
              </button>
            </>
          ) : (
            <>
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
            </>
          )}
        </div>
      </header>

      <div className="pe-main">
        <nav className="pe-rail" aria-label="Koraci projekta">
          <div className="pe-rail-group">
            {STEPS.map(([k, Icon, label, hint]) => {
              const on = rclip ? k === 'highlights' : tab === k
              return (
                <button
                  key={k}
                  aria-label={label}
                  aria-pressed={on}
                  className={on ? 'on' : ''}
                  onClick={() => (rclip ? closeReel(k) : setTab(tab === k ? null : k))}
                >
                  <Icon size={19} />
                  <span className="pe-tip" role="tooltip">
                    <b>{label}</b>
                    <small>{rclip && k === 'highlights' ? 'Nazad na listu reelsa' : hint}</small>
                  </span>
                </button>
              )
            })}
          </div>
          {rclip ? (
            <div className="pe-rail-group pe-rail-reel" aria-label="Reels editor">
              {REEL_TABS.map(([k, Icon, label, hint]) => (
                <button
                  key={k}
                  aria-label={'Reels: ' + label}
                  aria-pressed={tab === k}
                  className={tab === k ? 'on' : ''}
                  onClick={() => setTab(tab === k ? null : k)}
                >
                  <Icon size={18} />
                  <span className="pe-tip" role="tooltip">
                    <b>{label}</b>
                    <small>{hint}</small>
                  </span>
                </button>
              ))}
            </div>
          ) : (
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
          )}
        </nav>

        {rclip ? (
          <section className="pe-stage pe-stage-reel" aria-label="Reels editor">
            <ReelStage
              p={p}
              clip={rclip}
              rows={rows}
              time={time}
              video={video}
              target={rtarget}
              choose={chooseTarget}
              reel={reel}
              safe={safe}
              clean={clean}
              onPlay={() => setPlaying(true)}
              onPause={() => {
                setPlaying(false)
                if (video.current) setTime(video.current.currentTime)
              }}
              onSeeked={() => video.current && setTime(video.current.currentTime)}
            />
            <button className="pe-play" aria-label={playing ? 'Pauza' : 'Reprodukuj reels'} onClick={toggle}>
              {playing ? <Pause size={17} /> : <Play size={17} />}
            </button>
            <SpeedSelect />
            <span className="pe-reel-time">
              {stamp(Math.max(0, time - rclip.start))} / {stamp(rclip.end - rclip.start)}
            </span>
          </section>
        ) : (
          <section className="pe-stage" hidden={gallery}>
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
            <SpeedSelect />
          </section>
        )}
        {gallery && (
          <section className="pe-gallery-wrap" aria-label="Reels prijedlozi">
            <HighlightsGallery
              p={p}
              focus={focusSug}
              hover={hover}
              setHover={setHover}
              make={make}
              openReel={(id) => openReel(id)}
              remove={removeSuggestions}
              showPanel={() => document.querySelector<HTMLSelectElement>('.pe-panel .model-picker select')?.focus()}
              generating={analysing}
            />
          </section>
        )}

        {tab && (
          <aside className="pe-panel" aria-label={panelTitle[tab]}>
            <div className="pe-panel-head">
              <strong>{panelTitle[tab]}</strong>
              <button className="pe-icon" aria-label="Zatvori panel" onClick={() => setTab(null)}>
                <X size={16} />
              </button>
            </div>
            {rclip && tab === 'reel-clip' && <ClipPanel p={p} reel={reel} report={report} time={time} />}
            {rclip && tab === 'reel-captions' && (
              <CaptionsPanel p={p} reel={reel} studio={clip} editText={() => setTab('reel-text')} />
            )}
            {rclip && tab === 'reel-library' && (
              <LibraryPanel p={p} reel={reel} report={report} choose={chooseTarget} />
            )}
            {rclip && tab === 'reel-layers' && (
              <LayersPanel
                p={p}
                reel={reel}
                target={rtarget}
                choose={rchoose}
                time={time}
                openLibrary={() => {
                  sessionStorage.setItem(LIB_KIND, 'overlay')
                  setTab('reel-library')
                }}
              />
            )}
            {tab === 'generate' && (
              <GeneratePanel
                p={p}
                jobs={jobs}
                rows={rows}
                range={range}
                setRange={setRange}
                time={time}
                report={report}
                showCaptions={() => setTab('captions')}
              />
            )}
            {(tab === 'captions' || (rclip && tab === 'reel-text')) && (
              <CaptionList
                key={tab}
                rows={rows}
                time={time}
                within={rclip && tab === 'reel-text' ? { start: rclip.start, end: rclip.end } : undefined}
                split={split}
                merge={merge}
                filter={filter}
                setFilter={setFilter}
                activeId={activeId}
                selected={selected}
                select={select}
                // A caption that begins before the reel is played from the start of the reel.
                seek={rclip ? (t) => seek(Math.max(rclip.start, Math.min(rclip.end - 0.04, t))) : seek}
                editText={editText}
                editWord={editWord}
                addWord={addWord}
                moveWord={moveWord}
                updateSeg={updateSeg}
                remove={remove}
                add={add}
                duration={duration}
                openWhisper={() => (rclip ? closeReel('generate') : setTab('generate'))}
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
                time={time}
                selected={target}
                report={report}
                flush={flushRows}
                seek={seek}
              />
            )}
            {tab === 'highlights' && !rclip && (
              <HighlightsPanel
                p={p}
                jobs={jobs}
                report={report}
                flush={flushRows}
                range={range}
                setRange={setRange}
                makeFromRange={makeFromRange}
              />
            )}
            {tab === 'publish' && <PublishPanel p={p} jobs={jobs} report={report} openEditor={(id) => openReel(id)} />}
            {tab === 'settings' && (
              <div className="pe-body">
                <StylePanel
                  clip={clip}
                  setClip={setClip}
                  cap={cap}
                  setCap={setCap}
                  media={media}
                  p={p}
                  layout={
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
                  }
                />
              </div>
            )}
            {tab === 'export' && (
              <div className="pe-body">
                <ExportPanel p={p} clip={clip} jobs={jobs} render={render} report={report} />
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Step 4's highlight gallery works from its cards, so it needs no timeline. */}
      {!gallery && (
      <Timeline
        p={p}
        rows={rows}
        time={time}
        duration={duration}
        seek={seek}
        selected={target}
        select={(id) => {
          select(id)
          if (id == null) return
          if (rclip) {
            rchoose('captions')
            setTab('reel-text')
          } else if (!tab) setTab('captions')
        }}
        hist={hist}
        split={split}
        merge={merge}
        add={add}
        remove={() => remove(target)}
        video={video}
        toggle={toggle}
        range={!rclip && (tab === 'generate' || tab === 'ai' || tab === 'highlights') ? range : null}
        setRange={setRange}
        markRange={
          rclip
            ? undefined
            : (r) => {
                setRange(r)
                // The range is used and shown in steps 1 and 3; elsewhere it starts step 1.
                if (tab !== 'ai') setTab('generate')
              }
        }
        marks={proposals}
        focus={focus}
        reel={
          rclip
            ? {
                state: reel,
                clip: rclip,
                target: rtarget,
                choose: chooseTarget,
                intro: bumperLength(p, rclip.intro, catalog.data),
                outro: bumperLength(p, rclip.outro, catalog.data),
                name: (l: Dict) => layerName(l, p),
              }
            : undefined
        }
        tools={
          rclip ? (
            <>
              <button onClick={() => addLayer('text')} title="Dodaj tekst na playheadu">
                <Type size={16} /> Tekst
              </button>
              <button onClick={() => addLayer('title')} title="Dodaj naslov na playheadu">
                <Plus size={16} /> Naslov
              </button>
              <button onClick={() => setTab('reel-library')} title="Intro, outro i overlay iz biblioteke">
                <Library size={16} /> Biblioteka
              </button>
              <button
                disabled={!rclip.layers.some((l: Dict) => l.id === rtarget) && !(tab === 'reel-text' && selected != null)}
                onClick={() => {
                  if (!rclip.layers.some((l: Dict) => l.id === rtarget)) return remove(selected)
                  reel.commit((c) => ({ ...c, layers: c.layers.filter((l: Dict) => l.id !== rtarget) }))
                  rchoose('crop')
                }}
                title="Obriši odabrani layer ili titl (Delete)"
              >
                <Trash2 size={16} /> Obriši
              </button>
              <span className="cs-sep" />
              <button onClick={markIn} title="Početak reelsa na playheadu (I)">
                <ArrowLeftToLine size={16} /> Početak
              </button>
              <button onClick={markOut} title="Kraj reelsa na playheadu (O)">
                <ArrowRightToLine size={16} /> Kraj
              </button>
            </>
          ) : undefined
        }
        undo={rclip ? undoReel : hist.undo}
        redo={rclip ? redoReel : hist.redo}
        highlights={
          gallery
            ? {
                items: p.suggestion,
                hover: hover ?? focusSug,
                setHover,
                pick: (id: string) => {
                  setFocusSug(id)
                  const s = p.suggestion.find((x: Dict) => x.id === id)
                  if (s) seek(s.start)
                },
              }
            : undefined
        }
        reels={!rclip && (tab === 'highlights' || tab === 'publish') ? reels : undefined}
        openReel={(id) => openReel(id)}
      />
      )}
    </div>
  )
}

/** Something is being typed in the caption list, so it must not move or change selection. */
const typingInList = () => {
  const el = document.activeElement
  return !!el && ['INPUT', 'TEXTAREA'].includes(el.tagName) && !!el.closest('.cs-list')
}

function CaptionList(props: {
  rows: Seg[]
  time: number
  /** Show only captions inside this part of the recording (the open reel). */
  within?: { start: number; end: number }
  split: () => void
  merge: () => void
  filter: string
  setFilter: (s: string) => void
  activeId: number | null
  selected: number | null
  select: (n: number | null) => void
  seek: (t: number) => void
  editText: (s: Seg, t: string) => void
  editWord: (s: Seg, i: number, v: string) => void
  addWord: (s: Seg, i: number, v: string) => void
  moveWord: (s: Seg, i: number, by: number) => void
  updateSeg: (id: number, p: Partial<Seg>) => void
  remove: (id: number) => void
  add: () => void
  duration: number
  openWhisper: () => void
  proposals: Map<number, Dict>
  resolve: (ids: string[], ok: boolean) => void
}) {
  const { rows, activeId, selected, resolve, within } = props
  const inside = (s: Seg) => !within || s.id === selected || (s.end > within.start && s.start < within.end)
  const shown = within ? rows.filter(inside) : rows
  const proposals = within
    ? new Map([...props.proposals].filter(([id]) => shown.some((s) => s.id === id)))
    : props.proposals
  const [onlyAi, setOnlyAi] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (activeId == null || selected != null || typingInList()) return
    const el = list.current?.querySelector('[data-active="true"]') as HTMLElement | null
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activeId, selected])
  // Selecting on the timeline brings the card into view, once more after it has opened.
  useEffect(() => {
    if (selected == null) return
    const show = () =>
      list.current?.querySelector('.cs-card.selected')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    show()
    const t = setTimeout(show, 280)
    return () => clearTimeout(t)
  }, [selected])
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
        <span>{shown.length} titlova</span>
      </div>
      {within && (
        <div className="pe-text-tools">
          <button className="pe-ghost sm" onClick={props.add} title="Dodaj titl na poziciji playheada">
            <Plus size={13} /> Dodaj titl
          </button>
          <button className="pe-ghost sm" onClick={props.split} title="Podijeli titl na playheadu">
            <Scissors size={13} /> Podijeli
          </button>
          <button className="pe-ghost sm" onClick={props.merge} title="Spoji sa sljedećim titlom">
            <Merge size={13} /> Spoji
          </button>
          <p className="pe-hint">
            {shown.length
              ? 'Kliknite na titl ovdje ili na timeline-u. Ispravke se vide odmah i važe za cijeli projekat.'
              : 'U ovom dijelu snimka nema titlova.'}
          </p>
        </div>
      )}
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
            inside(s) &&
            (!q || s.text.toLowerCase().includes(q)) &&
            (!onlyAi || proposals.has(s.id)) && (
              <CaptionCard
                key={s.id}
                {...props}
                proposal={proposals.get(s.id)}
                s={s}
                n={i + 1}
                active={s.id === activeId}
                now={s.id === activeId ? props.time : null}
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
  addWord,
  moveWord,
  now,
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
  /** Playback time while this caption is on screen. */
  now: number | null
  selected: boolean
  select: (n: number | null) => void
  seek: (t: number) => void
  editText: (s: Seg, t: string) => void
  editWord: (s: Seg, i: number, v: string) => void
  addWord: (s: Seg, i: number, v: string) => void
  moveWord: (s: Seg, i: number, by: number) => void
  updateSeg: (id: number, p: Partial<Seg>) => void
  remove: (id: number) => void
}) {
  // Local draft only while the textarea is focused; otherwise always show the committed text.
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? s.text
  const setText = (v: string) => setDraft(v)
  // Selected word, the word being rewritten and the place where a new word is being typed.
  const [word, setWord] = useState<number | null>(null)
  const [wordEdit, setWordEdit] = useState<number | null>(null)
  const [insert, setInsert] = useState<number | null>(null)
  // Keep the timing row mounted briefly after deselection so it can animate closed.
  const [closing, setClosing] = useState(false)
  const [wasSelected, setWasSelected] = useState(selected)
  if (wasSelected !== selected) {
    setWasSelected(selected)
    setClosing(!selected)
    if (!selected) {
      setWord(null)
      setInsert(null)
    }
  }
  React.useEffect(() => {
    if (!closing) return
    const t = setTimeout(() => setClosing(false), 260)
    return () => clearTimeout(t)
  }, [closing])
  // Captions without word times (SRT) get estimated ones, so their words can be edited the same way.
  const words = s.words.length || selected || closing ? timedWords(s) : []
  let spoken = -1
  if (now != null) words.forEach((w, i) => w.start <= now && (spoken = i))
  const picked = word != null && word < words.length ? word : null
  function drop(i: number) {
    editWord(s, i, '')
    setWord(words.length > 1 ? Math.min(i, words.length - 2) : null)
  }
  const adder = (
    <input
      key="new"
      autoFocus
      className="cs-chip-input"
      aria-label="Nova riječ"
      placeholder="Nova riječ"
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => {
        if (insert == null) return
        addWord(s, insert, e.target.value)
        if (e.target.value.trim()) setWord(insert)
        setInsert(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = ''
          e.currentTarget.blur()
        }
      }}
    />
  )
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
        {words.length > 0 && (
          <div className="cs-chips-wrap">
          <div className="cs-chips">
            {words.map((w, i) => (
              <React.Fragment key={i}>
                {insert === i && adder}
                {wordEdit === i ? (
                  <input
                    autoFocus
                    className="cs-chip-input"
                    aria-label="Izmjena riječi"
                    data-segment={s.id}
                    data-word={i}
                    defaultValue={w.word.trim()}
                    onClick={(e) => e.stopPropagation()}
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
                    className={'cs-chip' + (picked === i ? ' picked' : '') + (spoken === i ? ' live' : '')}
                    title={stamp(w.start) + ' – ' + stamp(w.end) + ' · dvoklik za izmjenu, Delete briše riječ'}
                    onClick={(e) => {
                      e.stopPropagation()
                      select(s.id)
                      setWord(i)
                      seek(w.start + 0.001)
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      setWordEdit(i)
                    }}
                    onKeyDown={(e) => {
                      // Without this the editor shortcut would delete the whole caption.
                      if (e.key !== 'Delete') return
                      e.stopPropagation()
                      drop(i)
                    }}
                  >
                    {w.word.trim()}
                  </button>
                )}
              </React.Fragment>
            ))}
            {insert === words.length ? (
              adder
            ) : (
              <button
                className="cs-chip add"
                aria-label="Dodaj riječ na kraj"
                title="Dodaj riječ na kraj"
                onClick={(e) => {
                  e.stopPropagation()
                  setInsert(words.length)
                }}
              >
                <Plus size={13} />
              </button>
            )}
            {selected && picked != null && (
              <div className="cs-word-tools" role="toolbar" aria-label="Odabrana riječ" onClick={(e) => e.stopPropagation()}>
                <button aria-label="Pomjeri riječ lijevo" title="Pomjeri lijevo" disabled={picked === 0} onClick={() => (moveWord(s, picked, -1), setWord(picked - 1))}>
                  <ArrowLeft size={14} />
                </button>
                <button aria-label="Pomjeri riječ desno" title="Pomjeri desno" disabled={picked === words.length - 1} onClick={() => (moveWord(s, picked, 1), setWord(picked + 1))}>
                  <ArrowRight size={14} />
                </button>
                <button aria-label="Izmijeni riječ" title="Izmijeni riječ" onClick={() => setWordEdit(picked)}>
                  <Pencil size={13} />
                </button>
                <button aria-label="Dodaj riječ iza" title="Dodaj riječ iza odabrane" onClick={() => setInsert(picked + 1)}>
                  <Plus size={14} />
                </button>
                <button aria-label="Obriši riječ" title="Obriši riječ" onClick={() => drop(picked)}>
                  <Trash2 size={13} />
                </button>
              </div>
            )}
          </div>
          </div>
        )}
        <textarea
          aria-label={'Tekst titla ' + n}
          data-segment={s.id}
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
              seek={seek}
              accept={() => resolve([proposal.id], true)}
              reject={() => resolve([proposal.id], false)}
            />
          </ul>
        )}
        {(selected || closing) && (
          <div className={'cs-times-wrap' + (selected ? '' : ' closing')} inert={!selected}>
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

function StylePanel({
  clip,
  setClip,
  cap,
  setCap,
  media,
  p,
  layout,
}: {
  clip: Dict
  setClip: React.Dispatch<React.SetStateAction<Dict>>
  cap: Dict
  setCap: (p: Dict) => void
  media: Dict
  p: any
  layout: React.ReactNode
}) {
  const fmt = formatOf(clip, media)
  const video = (
    <>
      <Group title="Format videa">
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
      </Group>
      {clip.mode === 'crop' && (
        <Group title="Kadar">
          <Slider label="Horizontalni kadar" value={clip.x * 100} min={0} max={100} fine={0.1} onChange={(v) => setClip((c) => ({ ...c, x: v / 100 }))} unit="%" />
          <Slider label="Zoom" value={clip.zoom} min={1} max={3} step={0.05} fine={0.01} onChange={(v) => setClip((c) => ({ ...c, zoom: v }))} unit="×" />
        </Group>
      )}
      {clip.mode === 'color' && (
        <Group title="Pozadina">
          <ColorRow label="Boja pozadine" value={clip.background} onChange={(v) => setClip((c) => ({ ...c, background: v }))} />
        </Group>
      )}
    </>
  )
  return (
    <CaptionStyleEditor
      cap={cap}
      setCap={setCap}
      p={p}
      extra={[
        ['video', 'Video', video],
        ['layout', 'SRT', layout],
      ]}
    />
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
    <>
      <Group title="Raspored titlova">
      <p className="cs-hint">
        Iz vremena riječi napravi kraće titlove, idealne za Reels i TikTok. Ponovo pravi listu titlova.
      </p>
      <Slider label="Najviše riječi po titlu" value={maxWords} min={1} max={14} onChange={setMaxWords} />
      <button className="wide" onClick={() => regroup(maxWords)}>
        <Scissors size={16} /> Preformatiraj titlove
      </button>
      </Group>
      <Group title="Uvoz i izvoz titlova">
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
      </Group>
    </>
  )
}

function ExportPanel({
  report,
  p,
  clip,
  jobs,
  render,
}: {
  p: any
  clip: Dict
  jobs: Dict[]
  render: (q: string, preview?: boolean) => void
  report: Report
}) {
  const { quality, setQuality, amf, pending, error } = useRenderQuality('standard')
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
        <select disabled={pending} value={quality} onChange={(e) => setQuality(e.target.value)}>
          <option value="preview">Brzi (manji fajl)</option>
          <option value="standard">Standardni</option>
          {amf && <option value="optimized">Optimizovano</option>}
          <option value="high">{amf ? 'Visoki (maksimalni kvalitet)' : 'Visoki (sporije)'}</option>
        </select>
      </Field>
      {error && <small role="alert">{String(error)}</small>}
      <button className="cs-accent wide" disabled={pending || active.length>0} onClick={() => render(quality)}>
        <Film size={16} /> Renderuj video
      </button>
      <button className="wide" disabled={active.length>0} onClick={() => render('preview', true)}>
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
      {exports.length > 0 && (
        <div className="pe-speed-line">
          <span>Brzina slušanja</span>
          <SpeedSelect />
        </div>
      )}
      {exports.map((e: Dict) => (
        <div className="cs-export" key={e.id}>
          <ResultVideo src={'/api' + root(p) + '/exports/' + e.id} />
          <div>
            <b>{e.kind === 'preview' ? 'Preview' : 'Finalni MP4'}</b>
            <small>
              {e.meta?.width}×{e.meta?.height} · {stamp(e.meta?.duration || 0, false)} · {e.quality === 'optimized' ? 'Optimizovano' : e.quality} · {e.encoder === 'amf' ? 'AMD AMF' : 'CPU x264'}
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
                onClick={() => api(root(p) + '/exports/' + e.id + '/folder', 'POST').catch(e=>report(String(e)))}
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
  const current = cap.visible ? captionAt(rows, time, cap) : null

  // Exact server-side overlay (same rasterizer as the MP4 render), debounced.
  const [png, setPng] = useState('')
  const [previewError, setPreviewError] = useState(false)
  const key = exact ? JSON.stringify([clip.captions, W, H, current?.seg.id, current?.highlight, current?.words.join(' ')]) : ''
  useEffect(() => {
    setPng('')
    setPreviewError(false)
    if (!exact) return
    const controller = new AbortController()
    let url = ''
    const t = setTimeout(async () => {
      try {
        const token = (await api('/session')).token
        const r = await fetch('/api' + root(p) + '/overlay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Studio-Token': token },
          body: JSON.stringify({ clip: { ...clip, layers: [] }, time: Math.min(time, clip.end - clip.start) }),
          signal: controller.signal,
        })
        if (!r.ok) throw Error('overlay')
        const image = await r.blob()
        if (controller.signal.aborted) return
        url = URL.createObjectURL(image)
        setPng(url)
      } catch {
        if (!controller.signal.aborted) setPreviewError(true)
      }
    }, 120)
    return () => {
      clearTimeout(t)
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [key])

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
        {exact && previewError && <p role="alert" className="notice">Tačan prikaz nije dostupan. Isključite i ponovo uključite pregled.</p>}
        {exact && png ? (
          <img className="cs-exact" src={png} alt="" onError={() => setPreviewError(true)} />
        ) : (
          current && (
            <CaptionText
              cap={{ ...CAPTION_DEFAULTS, ...cap }}
              current={current}
              size={size}
              W={W}
              onMove={(patch) => setCap(patch)}
            />
          )
        )}
      </div>
    </div>
  )
}

type ReelTrack = {
  state: ReelState
  clip: Dict
  target: string
  choose: (t: string) => void
  intro: number
  outro: number
  name: (l: Dict) => string
}

/** Greedy lanes so overlapping ranges stack instead of covering each other. */
function lanes(items: Dict[], max = 3): [Dict, number][] {
  const ends: number[] = []
  return [...items]
    .sort((a, b) => a.start - b.start)
    .map((it) => {
      let lane = ends.findIndex((e) => e <= it.start + 0.001)
      if (lane < 0) lane = ends.length < max ? ends.length : ends.indexOf(Math.min(...ends))
      ends[lane] = Math.max(ends[lane] ?? 0, it.end)
      return [it, lane] as [Dict, number]
    })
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
  video,
  toggle,
  range,
  setRange,
  markRange,
  marks,
  focus,
  reel,
  tools,
  undo,
  redo,
  highlights,
  reels,
  openReel,
}: {
  range: Range
  setRange: (r: Range) => void
  /** Set the range from the right-click menu; without it there is no menu. */
  markRange?: (r: Range) => void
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
  video: React.RefObject<HTMLVideoElement | null>
  /** Play or pause. */
  toggle: () => void
  focus?: { start: number; end: number; key: string }
  reel?: ReelTrack
  tools?: React.ReactNode
  undo: () => void
  redo: () => void
  highlights?: { items: Dict[]; hover: string | null; setHover: (id: string | null) => void; pick: (id: string) => void }
  reels?: Dict[]
  openReel: (id: string) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const [viewW, setViewW] = useState(800)
  const [zoom, setZoom] = useState(0) // 0 = fit whole video
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    // React delegates wheel events passively. Ctrl+wheel must zoom only the timeline.
    const zoomTimeline = (event: WheelEvent) => {
      if (!event.ctrlKey || !event.deltaY) return
      event.preventDefault()
      setZoom((z) => Math.max(0, Math.min(14, z + (event.deltaY < 0 ? 1 : -1))))
    }
    el.addEventListener('wheel', zoomTimeline, { passive: false })
    return () => el.removeEventListener('wheel', zoomTimeline)
  }, [])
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
  // Opening a reel zooms so the reel fills a little over half of the timeline.
  useEffect(() => {
    if (!focus || viewW < 100) return
    const span = Math.max(1, focus.end - focus.start)
    const z = Math.log((viewW * 0.55) / span / fit) / Math.log(1.6)
    setZoom(Math.max(0, Math.min(14, Math.round(z))))
  }, [focus?.key])

  // The playhead stays fixed in the centre; the content scrolls under it.
  const pad = Math.round(viewW / 2)
  const [scrollX, setScrollX] = useState(0)
  useEffect(() => {
    const el = scroller.current
    if (!el || drag.current || rdrag.current || ldrag.current || cdrag.current) return
    el.scrollLeft = time * pps
  }, [time, pps, pad])

  const wave = useQuery({
    queryKey: ['waveform', p.id],
    gcTime: 0,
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
  // Pulling an empty part of the timeline moves the recording under the playhead; a click seeks there.
  const pan = useRef<{ x: number; t: number; moved: boolean; resume: boolean } | null>(null)
  const [panning, setPanning] = useState(false)
  function panMove(e: React.PointerEvent) {
    const d = pan.current,
      el = scroller.current
    if (!d || !el) return
    if (!d.moved) {
      if (Math.abs(e.clientX - d.x) < 4) return
      // Capturing earlier would take the click away from suggestions and reels on the timeline.
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      const v = video.current
      d.moved = true
      d.resume = !!v && !v.paused
      if (d.resume) v!.pause()
      // Start from what is on screen, also after the scrollbar was used.
      d.t = Math.abs(el.scrollLeft - time * pps) > 2 ? el.scrollLeft / pps : time
      d.x = e.clientX
      setPanning(true)
    }
    seek(d.t - (e.clientX - d.x) / pps)
  }
  function panEnd(e: React.PointerEvent) {
    const d = pan.current
    pan.current = null
    if (!d) return
    setPanning(false)
    if (d.moved) {
      if (d.resume) toggle()
    } else if (e.type === 'pointerup' && !(e.target as HTMLElement).closest('.pe-hblock, .pe-cblock')) seek(fromEvent(e))
  }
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
    if (d.kind === 'l') start = Math.max(0, Math.min(end - GAP, start + dt))
    else if (d.kind === 'r') end = Math.min(duration, Math.max(start + GAP, end + dt))
    else {
      const len = end - start
      start = Math.max(0, Math.min(duration - len, start + dt))
      end = start + len
    }
    setRange({ start: round3(start), end: round3(end) })
  }
  const [menu, setMenu] = useState<{ x: number; y: number; t: number } | null>(null)
  const nextEdge = useRef<Edge>('start')

  /* Reel: trim/slide the reel range and move/trim its layers. */
  const rc = reel?.clip
  const rlen = rc ? rc.end - rc.start : 0
  const cdrag = useRef<{ kind: 'l' | 'r' | 'm'; x0: number; s0: number; e0: number; before: Dict; moved: boolean } | null>(null)
  function clipDown(e: React.PointerEvent, kind: 'l' | 'r' | 'm') {
    if (!rc) return
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    cdrag.current = { kind, x0: e.clientX, s0: rc.start, e0: rc.end, before: rc, moved: false }
  }
  function clipMove(e: React.PointerEvent) {
    const d = cdrag.current
    if (!d || !reel) return
    if (Math.abs(e.clientX - d.x0) > 2) d.moved = true
    if (!d.moved) return
    const dt = (e.clientX - d.x0) / pps
    let start = d.s0,
      end = d.e0
    if (d.kind === 'l') start = Math.max(0, Math.min(d.e0 - 0.5, d.s0 + dt))
    else if (d.kind === 'r') end = Math.min(duration, Math.max(d.s0 + 0.5, d.e0 + dt))
    else {
      const len = d.e0 - d.s0
      start = Math.max(0, Math.min(duration - len, d.s0 + dt))
      end = start + len
    }
    reel.state.live((c) => ({ ...c, start: round3(start), end: round3(end) }))
    seek(d.kind === 'r' ? end - 0.04 : start)
  }
  function clipUp() {
    const d = cdrag.current
    cdrag.current = null
    if (!d || !reel) return
    if (d.moved) reel.state.commit((c) => c, d.before)
    else seek(d.s0)
  }
  const ldrag = useRef<{ id: string; kind: 'move' | 'l' | 'r'; x0: number; l: Dict; before: Dict; moved: boolean } | null>(null)
  function layerDown(e: React.PointerEvent, l: Dict, kind: 'move' | 'l' | 'r') {
    if (!rc || !reel) return
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    ldrag.current = { id: l.id, kind, x0: e.clientX, l, before: rc, moved: false }
    reel.choose(l.id)
  }
  function layerMove(e: React.PointerEvent) {
    const d = ldrag.current
    if (!d || !reel) return
    if (Math.abs(e.clientX - d.x0) > 2) d.moved = true
    if (!d.moved) return
    const dt = (e.clientX - d.x0) / pps
    const l = d.l,
      end0 = l.end ?? rlen
    let start = l.start,
      end = end0
    if (d.kind === 'move') {
      start = Math.max(0, Math.min(rlen - (end0 - l.start), l.start + dt))
      end = start + (end0 - l.start)
    } else if (d.kind === 'l') start = Math.max(0, Math.min(end0 - 0.1, l.start + dt))
    else end = Math.min(rlen, Math.max(l.start + 0.1, end0 + dt))
    const patch = { start: round3(start), end: end >= rlen - 0.001 ? null : round3(end) }
    reel.state.live((c) => ({ ...c, layers: c.layers.map((x: Dict) => (x.id === d.id ? { ...x, ...patch } : x)) }))
  }
  function layerUp() {
    const d = ldrag.current
    ldrag.current = null
    if (!d || !reel || !rc) return
    if (d.moved) reel.state.commit((c) => c, d.before)
    else seek(rc.start + d.l.start)
  }
  const hl = highlights ? lanes(highlights.items) : []
  const hlLanes = Math.max(1, ...hl.map(([, n]) => n + 1))
  const rl = reels ? lanes(reels) : []
  const rlLanes = Math.max(1, ...rl.map(([, n]) => n + 1))

  return (
    <section className={'cs-timeline' + (rc ? ' pe-tl-reel' : '')}>
      <div className="cs-toolbar">
        <div className="cs-tools">
          {tools ?? (
            <>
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
            </>
          )}
        </div>
        <div className="cs-tools">
          <button aria-label="Poništi" title="Poništi (Ctrl+Z)" onClick={undo}>
            <Undo2 size={16} />
          </button>
          <button aria-label="Ponovi" title="Ponovi (Ctrl+Shift+Z)" onClick={redo}>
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
          <NumberField label="Nivo uvećanja" value={zoom} min={0} max={14} onChange={setZoom} />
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
        >
          <div
            className={'cs-inner' + (panning ? ' panning' : '')}
            style={{ width: width + 2 * pad }}
            // Only the main button seeks and drags; the right one opens the range menu.
            onPointerDownCapture={(e) => e.button !== 0 && e.stopPropagation()}
            onPointerDown={(e) => (pan.current = { x: e.clientX, t: time, moved: false, resume: false })}
            onPointerMove={panMove}
            onPointerUp={panEnd}
            onPointerCancel={panEnd}
            onContextMenu={(e) => {
              if (!markRange) return
              e.preventDefault()
              setMenu({ x: e.clientX, y: e.clientY, t: fromEvent(e) })
            }}
          >
            <div className="cs-ruler" title="Povucite lijevo ili desno da premotate">
              {ticks.map((t) => (
                <span key={t} style={{ left: pad + t * pps }}>
                  {stamp(t, step < 1)}
                </span>
              ))}
              <i className="cs-progressbar" style={{ width: time * pps }} />
            </div>
            {rc && reel && (
              <div className="cs-track pe-rtrack" aria-label="Reels traka" onPointerMove={clipMove} onPointerUp={clipUp}>
                {reel.intro > 0 && (
                  <div
                    className="pe-bumper"
                    style={{ left: pad + rc.start * pps - reel.intro * pps, width: reel.intro * pps }}
                    title={'Intro · ' + stamp(reel.intro, false)}
                  >
                    <span>Intro</span>
                  </div>
                )}
                <div
                  className="pe-reel-block"
                  style={{ left: pad + rc.start * pps, width: Math.max(6, rlen * pps) }}
                  onPointerDown={(e) => clipDown(e, 'm')}
                  title="Povucite da pomjerite reels · rubovi mijenjaju trajanje"
                >
                  <i className="h l" aria-label="Početak reelsa" onPointerDown={(e) => clipDown(e, 'l')} />
                  <span>
                    <Clapperboard size={12} /> {rc.title} · {stamp(rlen, false)}
                  </span>
                  <i className="h r" aria-label="Kraj reelsa" onPointerDown={(e) => clipDown(e, 'r')} />
                </div>
                {reel.outro > 0 && (
                  <div
                    className="pe-bumper"
                    style={{ left: pad + rc.end * pps, width: reel.outro * pps }}
                    title={'Outro · ' + stamp(reel.outro, false)}
                  >
                    <span>Outro</span>
                  </div>
                )}
              </div>
            )}
            {rc &&
              reel &&
              [...rc.layers].reverse().map((l: Dict) => {
                const end = l.end ?? rlen
                return (
                  <div className="cs-track pe-ltrack" key={l.id} onPointerMove={layerMove} onPointerUp={layerUp}>
                    <div
                      className={
                        'cs-block pe-lblock t-' + l.type + (reel.target === l.id ? ' selected' : '') + (l.visible ? '' : ' off')
                      }
                      style={{ left: pad + (rc.start + l.start) * pps, width: Math.max(4, (end - l.start) * pps) }}
                      title={reel.name(l)}
                      onPointerDown={(e) => layerDown(e, l, 'move')}
                    >
                      <span>{reel.name(l)}</span>
                      <i className="h l" onPointerDown={(e) => layerDown(e, l, 'l')} />
                      <i className="h r" onPointerDown={(e) => layerDown(e, l, 'r')} />
                    </div>
                  </div>
                )
              })}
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
            {highlights && (
              <div className="cs-track pe-htrack" aria-label="Prijedlozi" style={{ height: 8 + hlLanes * 15 }}>
                {hl.map(([s, lane]) => (
                  <div
                    key={s.id}
                    className={'pe-hblock' + (highlights.hover === s.id ? ' hot' : '')}
                    style={{ left: pad + s.start * pps, width: Math.max(4, (s.end - s.start) * pps), top: 4 + lane * 15 }}
                    title={s.title + ' · ' + stamp(s.start, false) + '–' + stamp(s.end, false)}
                    onMouseEnter={() => highlights.setHover(s.id)}
                    onMouseLeave={() => highlights.setHover(null)}
                    onClick={() => highlights.pick(s.id)}
                  >
                    <span>{s.title}</span>
                  </div>
                ))}
              </div>
            )}
            {reels && reels.length > 0 && (
              <div className="cs-track pe-ctrack" aria-label="Reelsi" style={{ height: 8 + rlLanes * 15 }}>
                {rl.map(([c, lane]) => (
                  <div
                    key={c.id}
                    className="pe-cblock"
                    style={{ left: pad + c.start * pps, width: Math.max(4, (c.end - c.start) * pps), top: 4 + lane * 15 }}
                    title={c.title + ' · dvoklik otvara reels editor'}
                    onClick={() => seek(c.start)}
                    onDoubleClick={() => openReel(c.id)}
                  >
                    <span>{c.title}</span>
                  </div>
                ))}
              </div>
            )}
            {p.media.video && (
              <div className="cs-track film">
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
                {!rc &&
                  rows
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
            <div className="cs-track audio">
              <canvas ref={canvas} style={{ left: pad, width }} />
            </div>
            {rc && (
              <>
                <div className="pe-reel-shade" style={{ left: pad, width: Math.max(0, rc.start * pps) }} />
                <div
                  className="pe-reel-shade"
                  style={{ left: pad + rc.end * pps, width: Math.max(0, (duration - rc.end) * pps) }}
                />
                <div className="pe-reel-box" style={{ left: pad + rc.start * pps, width: rlen * pps }} />
              </>
            )}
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
                  {clock(range.start)} – {clock(range.end)}
                </span>
                <i className="r" aria-label="Kraj raspona" onPointerDown={(e) => rangeDown(e, 'r')} />
              </div>
            )}
            {menu && <div className="pe-menu-mark" style={{ left: pad + menu.t * pps }} />}
            <div className="cs-playhead" style={{ left: pad + time * pps }}>
              <i />
              <em className="pe-pill">
                {stamp(time)} / {stamp(duration, false)}
              </em>
            </div>
          </div>
        </div>
      </div>
      {menu && markRange && (
        <RangeMenu
          at={menu}
          range={range}
          next={nextEdge.current}
          set={(edge) => {
            nextEdge.current = edge === 'start' ? 'end' : 'start'
            markRange(moveEdge(range, edge, menu.t, duration))
          }}
          clear={() => {
            nextEdge.current = 'start'
            setRange(null)
          }}
          close={() => setMenu(null)}
        />
      )}
    </section>
  )
}
