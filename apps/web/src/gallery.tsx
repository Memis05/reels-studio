/** Step 4 main area: every generated reel suggestion as a card, with filters and a preview modal. */
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CheckSquare, Clapperboard, Pause, Pencil, Play, Search, Sparkles, Trash2, X } from 'lucide-react'
import { root, source } from './api'
import { Player } from './player'
import { NumberField } from './captions'
import { SpeedSelect, speedMenuOpen } from './speed'
import { fmt } from './steps'

type Dict = Record<string, any>

export const BUCKETS: [string, string, number, number][] = [
  ['all', 'Sve', 0, Infinity],
  ['30', 'do 30 s', 0, 30],
  ['60', '30–60 s', 30, 60],
  ['90', '60–90 s', 60, 90],
  ['180', '1,5–3 min', 90, 180],
  ['long', '3 min +', 180, Infinity],
]
const inBucket = (d: number, [, , lo, hi]: (typeof BUCKETS)[number]) => (lo === 0 ? d >= 0 : d > lo) && d <= hi

export function HighlightsGallery({
  p,
  focus,
  hover,
  setHover,
  make,
  openReel,
  remove,
  showPanel,
  generating,
}: {
  p: any
  focus: string | null
  hover: string | null
  setHover: (id: string | null) => void
  make: (ids: string[]) => void
  openReel: (clipId: string) => void
  remove: (ids: string[]) => void
  showPanel: () => void
  generating: boolean
}) {
  const [bucket, setBucket] = useState('all')
  const [sort, setSort] = useState('score')
  const [q, setQ] = useState('')
  const [state, setState] = useState('all')
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [preview, setPreview] = useState<Dict | null>(null)
  const all: Dict[] = p.suggestion
  const reelOf = useMemo(() => {
    const m = new Map<string, Dict>()
    for (const c of p.clip) if (c.social?.id && !c.social?.studio) m.set(c.social.id, c)
    return m
  }, [p.clip])
  const dur = (s: Dict) => s.duration ?? s.end - s.start
  const counts = Object.fromEntries(BUCKETS.map((b) => [b[0], all.filter((s) => inBucket(dur(s), b)).length]))
  const needle = q.trim().toLowerCase()
  const list = all
    .filter((s) => inBucket(dur(s), BUCKETS.find((b) => b[0] === bucket)!))
    .filter((s) => state === 'all' || (state === 'made') === reelOf.has(s.id))
    .filter((s) => !needle || [s.title, s.description, s.hook, s.category].join(' ').toLowerCase().includes(needle))
    .sort((a, b) =>
      sort === 'time'
        ? a.start - b.start
        : sort === 'new'
          ? (b.created ?? 0) - (a.created ?? 0) || b.relevance_score - a.relevance_score
          : (b.relevance_score ?? 0) - (a.relevance_score ?? 0),
    )
  const grid = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!focus) return
    grid.current?.querySelector(`[data-id="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [focus])
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const chosen = [...picked].filter((id) => all.some((s) => s.id === id))

  if (!all.length)
    return (
      <div className="pe-gallery-empty">
        <Sparkles size={34} />
        <h3>{generating ? 'Tražim najbolje dijelove…' : 'Još nema prijedloga za reels'}</h3>
        <p>
          AI čita titlove i predlaže najjače isječke. Svako novo generisanje dodaje prijedloge u ovu listu, a nepotrebne
          možete ukloniti.
        </p>
        {!generating && (
          <button className="pe-primary" onClick={showPanel}>
            <Sparkles size={15} /> Generiši prijedloge
          </button>
        )}
      </div>
    )

  return (
    <div className="pe-gallery">
      <div className="pe-gallery-bar">
        <div className="pe-chips" role="radiogroup" aria-label="Dužina isječka">
          {BUCKETS.map(([k, n]) => (
            <button key={k} role="radio" aria-checked={bucket === k} onClick={() => setBucket(k)} disabled={!counts[k] && k !== 'all'}>
              {n} <small>{counts[k]}</small>
            </button>
          ))}
        </div>
        <div className="pe-gallery-tools">
          <label className="pe-search">
            <Search size={14} />
            <input aria-label="Pretraži prijedloge" placeholder="Pretraži…" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <select aria-label="Status" value={state} onChange={(e) => setState(e.target.value)}>
            <option value="all">Svi</option>
            <option value="new">Bez reelsa</option>
            <option value="made">Napravljeni reelsi</option>
          </select>
          <select aria-label="Poredaj" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="score">Najbolja ocjena</option>
            <option value="time">Redoslijed u videu</option>
            <option value="new">Najnoviji</option>
          </select>
          <button
            className={'pe-ghost sm' + (picking ? ' on' : '')}
            aria-pressed={picking}
            onClick={() => {
              setPicking(!picking)
              setPicked(new Set())
            }}
          >
            <CheckSquare size={14} /> {picking ? 'Gotovo' : 'Odaberi'}
          </button>
        </div>
      </div>
      {picking && (
        <div className="pe-pickbar">
          <span>
            Odabrano <b>{chosen.length}</b> od {list.length}
          </span>
          <button className="pe-ghost sm" onClick={() => setPicked(new Set(list.map((s) => s.id)))}>
            Odaberi sve
          </button>
          <button className="pe-ghost sm" disabled={!chosen.length} onClick={() => make(chosen)}>
            <Clapperboard size={14} /> Napravi reelse
          </button>
          <button
            className="pe-danger sm"
            disabled={!chosen.length}
            onClick={() => {
              if (!confirm('Ukloniti ' + chosen.length + ' prijedloga? Napravljeni reelsi ostaju.')) return
              remove(chosen)
              setPicked(new Set())
            }}
          >
            <Trash2 size={14} /> Ukloni odabrane
          </button>
        </div>
      )}
      <div className="pe-cards" ref={grid}>
        {list.map((s) => {
          const reel = reelOf.get(s.id)
          return (
            <article
              key={s.id}
              data-id={s.id}
              className={
                'pe-hcard' + (focus === s.id || hover === s.id ? ' hot' : '') + (picked.has(s.id) ? ' picked' : '')
              }
              onMouseEnter={() => setHover(s.id)}
              onMouseLeave={() => setHover(null)}
              onClick={() => picking && toggle(s.id)}
            >
              <div className="pe-hthumb">
                <img src={'/api' + root(p) + '/suggestions/' + encodeURIComponent(s.id) + '/thumbnail'} alt="" loading="lazy" />
                <span className="pe-dur">{fmt(dur(s))}</span>
                {s.relevance_score != null && <span className="pe-score">{s.relevance_score}</span>}
                {reel && <span className="pe-made">Reels napravljen</span>}
                {picking ? (
                  <input
                    type="checkbox"
                    className="pe-pick-box"
                    aria-label={'Odaberi ' + s.title}
                    checked={picked.has(s.id)}
                    onChange={() => toggle(s.id)}
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  <button className="pe-thumb-play" aria-label={'Pogledaj ' + s.title} onClick={() => setPreview(s)}>
                    <Play size={20} />
                  </button>
                )}
              </div>
              <div className="pe-hbody">
                <small className="pe-when">
                  {fmt(s.start)} – {fmt(s.end)}
                  {s.category ? ' · ' + s.category : ''}
                </small>
                <h3 title={s.title}>{s.title}</h3>
                {s.description && <p>{s.description}</p>}
              </div>
              {!picking && (
                <div className="pe-hactions">
                  <button className="pe-ghost sm" onClick={() => setPreview(s)}>
                    <Play size={14} /> Pogledaj
                  </button>
                  {reel ? (
                    <button className="pe-primary sm" onClick={() => openReel(reel.id)}>
                      <Pencil size={14} /> Uredi reels
                    </button>
                  ) : (
                    <button className="pe-primary sm" onClick={() => make([s.id])}>
                      <Clapperboard size={14} /> Napravi reels
                    </button>
                  )}
                  <button
                    className="pe-icon"
                    aria-label={'Ukloni prijedlog ' + s.title}
                    title="Ukloni prijedlog"
                    onClick={() => confirm('Ukloniti prijedlog „' + s.title + '”?') && remove([s.id])}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </article>
          )
        })}
        {!list.length && <p className="pe-hint pe-nomatch">Nijedan prijedlog ne odgovara filterima.</p>}
      </div>
      {preview && (
        <PreviewModal
          p={p}
          s={preview}
          reel={reelOf.get(preview.id)}
          close={() => setPreview(null)}
          make={() => {
            const r = reelOf.get(preview.id)
            setPreview(null)
            if (r) openReel(r.id)
            else make([preview.id])
          }}
        />
      )}
    </div>
  )
}

/** Plays only the suggested range of the source video. */
function PreviewModal({
  p,
  s,
  reel,
  close,
  make,
}: {
  p: any
  s: Dict
  reel?: Dict
  close: () => void
  make: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [t, setT] = useState(s.start)
  const [issue,setIssue]=useState('')
  const [playing, setPlaying] = useState(false)
  const len = s.end - s.start
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (speedMenuOpen()) return
      if (e.key === 'Escape') close()
      else if (e.code === 'Space') {
        e.preventDefault()
        e.stopPropagation()
        toggle()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  useEffect(() => {
    let frame = 0
    const tick = () => {
      const v = video.current
      if (v) {
        if (v.currentTime >= s.end && !v.seeking) {
          v.pause()
          if (v.currentTime > s.end) v.currentTime = s.end
        }
        if (!v.seeking) setT(v.currentTime)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [s.end])
  function move(offset: number) {
    const target = s.start + offset
    setT(target)
    if (video.current) video.current.currentTime = target
  }
  function toggle() {
    const v = video.current
    if (!v) return
    if (!v.paused) return v.pause()
    if (v.currentTime < s.start || v.currentTime >= s.end - 0.05) v.currentTime = s.start
    setIssue('')
    v.play().catch(e=>{if(e.name!=='AbortError')setIssue('Reprodukcija nije dostupna. Provjerite original i kompatibilnu kopiju.')})
  }
  return (
    <div className="pe-modal" role="dialog" aria-modal="true" aria-label={'Pregled reelsa: ' + s.title} onClick={close}>
      <div className="pe-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="pe-modal-head">
          <div>
            <strong>{s.title}</strong>
            <small>
              {fmt(s.start)} – {fmt(s.end)} · {fmt(len)}
            </small>
          </div>
          <button className="pe-icon" aria-label="Zatvori pregled" onClick={close}>
            <X size={17} />
          </button>
        </div>
        {issue&&<p role="alert">{issue}</p>}
        <div className="pe-modal-video" onClick={toggle}>
          <Player
            project={p}
            ref={video}
            src={source(p)}
            preload="auto"
            playsInline
            autoPlay
            onLoadedMetadata={(e) => {
              e.currentTarget.currentTime = s.start
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
        </div>
        <div className="pe-modal-controls">
          <button className="pe-icon" aria-label={playing ? 'Pauza' : 'Reprodukuj pregled'} onClick={toggle}>
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <input
            type="range"
            aria-label="Pozicija u isječku"
            min={0}
            max={len}
            step={0.05}
            value={Math.max(0, Math.min(len, t - s.start))}
            onChange={(e) => move(e.currentTarget.valueAsNumber)}
          />
          <NumberField
            label="Pozicija u sekundama"
            value={Math.max(0, Math.min(len, t - s.start))}
            min={0}
            max={len}
            step={0.01}
            pad
            unit="s"
            onChange={move}
          />
          <span className="pe-modal-time">
            {fmt(Math.max(0, t - s.start))} / {fmt(len)}
          </span>
          <SpeedSelect />
        </div>
        {(s.hook || s.description) && (
          <div className="pe-modal-text">
            {s.hook && <p className="pe-hook">„{s.hook}”</p>}
            {s.description && <p>{s.description}</p>}
          </div>
        )}
        <div className="pe-modal-foot">
          <button className="pe-ghost" onClick={close}>
            Zatvori
          </button>
          <button className="pe-primary" onClick={make}>
            {reel ? <Pencil size={15} /> : <Clapperboard size={15} />} {reel ? 'Uredi reels' : 'Napravi reels'}
          </button>
        </div>
      </div>
    </div>
  )
}
