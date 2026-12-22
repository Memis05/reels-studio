/** Panels for the five project steps shown in the right-hand off-canvas of the project editor. */
import { EncoderSelect, useRenderQuality } from './encoder'
import React, { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Brain,
  Check,
  CheckCheck,
  ChevronDown,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  Film,
  Loader2,
  Pencil,
  Play,
  Sparkles,
  Wand2,
  X,
  AlertTriangle,
} from 'lucide-react'
import { api, root, useAction } from './api'
import { diff } from './diff'
import { ModelPicker, globalLabel, useCodexModels } from './aimodel'
import { Disclosure, InfoTip } from './infotip'

type Dict = Record<string, any>
type Report = (s: string) => void
export type Range = { start: number; end: number } | null

export function fmt(t: number, ms = false) {
  const v = Math.max(0, t || 0)
  const h = Math.floor(v / 3600),
    m = Math.floor(v / 60) % 60,
    s = Math.floor(v % 60)
  const base =
    (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) +
    ':' +
    String(s).padStart(2, '0')
  return ms ? base + '.' + String(Math.floor((v % 1) * 100)).padStart(2, '0') : base
}

const live = (j?: Dict) => !!j && ['queued', 'running'].includes(j.status)

/* ------------------------------------------------------------------ */
/* Reasoning feed: renders a job log written as `[kind] text` lines.   */
/* ------------------------------------------------------------------ */

type Entry = { kind: string; text: string }
export function parseLog(log = ''): Entry[] {
  const out: Entry[] = []
  for (const line of log.split('\n')) {
    if (!line.trim()) continue
    const m = line.match(/^\[(\w+)\] ?(.*)$/)
    if (m) {
      // Progress lines replace the previous progress line instead of piling up.
      if (m[1] === 'progress' && out.at(-1)?.kind === 'progress') out.at(-1)!.text = m[2]
      else out.push({ kind: m[1], text: m[2] })
    } else if (out.length && out.at(-1)!.kind === 'reasoning') out.at(-1)!.text += '\n' + line
    else out.push({ kind: 'info', text: line })
  }
  return out
}

function Reasoning({ text, open: initial }: { text: string; open: boolean }) {
  const [open, setOpen] = useState(initial)
  const title = text.match(/^\*\*(.+?)\*\*/)?.[1] ?? text.split('\n')[0].slice(0, 70)
  const body = text.replace(/^\*\*(.+?)\*\*\s*/, '')
  return (
    <div className={'pe-thought' + (open ? ' open' : '')}>
      <button onClick={() => setOpen(!open)}>
        <Brain size={14} /> <span>{title}</span> <ChevronDown size={14} />
      </button>
      {open && body && <p>{body}</p>}
    </div>
  )
}

export function ThoughtFeed({ job, title }: { job?: Dict; title: string }) {
  const [now, setNow] = useState(Date.now() / 1000)
  const running = live(job)
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(Date.now() / 1000), 1000)
    return () => clearInterval(t)
  }, [running])
  const entries = useMemo(() => parseLog(job?.log), [job?.log])
  if (!job) return null
  const elapsed = Math.max(0, (job.ended || now) - (job.started || job.created || now))
  const lastReasoning = entries.map((e) => e.kind).lastIndexOf('reasoning')
  return (
    <div className={'pe-feed ' + job.status} aria-live="polite">
      <div className="pe-feed-head">
        {running ? (
          <Loader2 size={15} className="pe-spin" />
        ) : job.status === 'done' ? (
          <Check size={15} />
        ) : (
          <AlertTriangle size={15} />
        )}
        <strong>
          {running
            ? job.status === 'queued'
              ? 'Čeka u redu…'
              : title + '…'
            : job.status === 'done'
              ? 'Završeno'
              : 'Nije uspjelo'}
        </strong>
        <small>{fmt(elapsed)}</small>
      </div>
      {running && (
        <div className="pe-bar">
          <i style={{ width: Math.max(3, Math.round((job.progress || 0) * 100)) + '%' }} />
        </div>
      )}
      <ol>
        {entries.map((e, i) =>
          e.kind === 'reasoning' ? (
            <li key={i} className="reasoning">
              <Reasoning text={e.text} open={running && i === lastReasoning} />
            </li>
          ) : (
            <li key={i} className={e.kind}>
              <i />
              <span>{e.text}</span>
            </li>
          ),
        )}
        {running && (
          <li className="pending">
            <i />
            <span className="pe-shimmer">Razmišljam…</span>
          </li>
        )}
      </ol>
    </div>
  )
}

/** Latest job of a kind; keeps showing a finished one only if it started in this session. */
function useLatest(jobs: Dict[], kinds: string[]) {
  const [since] = useState(() => Date.now() / 1000 - 5)
  const job = jobs.find((j) => kinds.includes(j.kind))
  if (!job) return undefined
  return live(job) || (job.created ?? 0) > since || job.status === 'error' ? job : undefined
}

function Section({ title, children, hint }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="pe-sec">
      <h4>{title}</h4>
      {hint && <p className="pe-hint">{hint}</p>}
      {children}
    </section>
  )
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: [T, string][]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="pe-seg" role="radiogroup" aria-label={label}>
      {options.map(([k, name]) => (
        <button key={k} role="radio" aria-checked={value === k} onClick={() => onChange(k)}>
          {name}
        </button>
      ))}
    </div>
  )
}

function RangeFields({
  range,
  setRange,
  duration,
  timeline = true,
}: {
  range: Range
  setRange: (r: Range) => void
  duration: number
  timeline?: boolean
}) {
  const r = range ?? { start: 0, end: Math.min(duration, 60) }
  return (
    <div className="pe-range">
      {(['start', 'end'] as const).map((k) => (
        <label key={k}>
          <span>{k === 'start' ? 'Od (s)' : 'Do (s)'}</span>
          <input
            type="number"
            step="0.5"
            min={0}
            max={duration}
            value={Math.round(r[k] * 100) / 100}
            onChange={(e) => {
              const v = Math.max(0, Math.min(duration, +e.target.value))
              const next = { ...r, [k]: v }
              if (next.end > next.start) setRange(next)
            }}
          />
        </label>
      ))}
      <small>
        {fmt(r.start)} – {fmt(r.end)}
        {timeline && ' · povucite rubove plavog raspona na timeline-u'}
      </small>
    </div>
  )
}

function useAiModel(p: any, report: Report) {
  const q = useCodexModels()
  const act = useAction(report)
  const own = p.preferences.find((v: Dict) => v.id === 'ai') ?? {}
  return {
    picker: (
      <ModelPicker
        model={own.model ?? null}
        effort={own.effort ?? null}
        inherit={globalLabel(q.data?.settings)}
        change={(model, effort) =>
          act(() => api(root(p) + '/ai', 'PUT', { model, effort }), 'AI model projekta je sačuvan.')
        }
      />
    ),
  }
}

function useCodex() {
  return useQuery({ queryKey: ['codex'], queryFn: () => api('/codex'), staleTime: 60_000 })
}

/* ------------------------------------------------------------------ */
/* Step 1 · Generate subtitles                                          */
/* ------------------------------------------------------------------ */

export function GeneratePanel({
  p,
  jobs,
  rows,
  range,
  setRange,
  report,
  showCaptions,
}: {
  p: any
  jobs: Dict[]
  rows: { start: number; end: number }[]
  range: Range
  setRange: (r: Range) => void
  report: Report
  showCaptions: () => void
}) {
  const duration = p.media.duration as number
  const system = useQuery({ queryKey: ['system'], queryFn: () => api('/system') })
  const pref = p.preferences.find((v: Dict) => v.id === 'speech') || {}
  const [opt, set] = useState<Dict>(() => ({
    profile: 'large',
    language: (() => {
      try {
        return localStorage.getItem('default-language') || 'bs'
      } catch {
        return 'bs'
      }
    })(),
    device: 'auto',
    beam: 5,
    prompt: '',
    vad: true,
    diarize: false,
    ...pref,
  }))
  const ids = React.useId()
  const scope = range ? 'range' : 'all'
  const job = useLatest(jobs, ['transcribe'])
  const profiles: Dict[] = system.data?.profiles || []
  const chosen = profiles.find((m) => m.id === opt.profile)
  async function start() {
    const inside = range ? rows.filter((s) => s.end > range.start && s.start < range.end).length : rows.length
    if (
      inside &&
      !confirm(
        range
          ? 'Postojeći titlovi u odabranom rasponu (' + inside + ') biće zamijenjeni. Nastaviti?'
          : 'Whisper će zamijeniti sve postojeće titlove (' + inside + '). Nastaviti?',
      )
    )
      return
    const body = {
      ...opt,
      range_start: range ? range.start : 0,
      range_end: range ? range.end : 0,
    }
    try {
      await api(root(p) + '/speech', 'PUT', body)
      await api(root(p) + '/speech/transcribe', 'POST', body)
      report('Generisanje titlova je pokrenuto.')
    } catch (e) {
      report(String(e))
    }
  }
  return (
    <div className="pe-body">
      <Section title="AI model" hint="Prepoznavanje govora radi lokalno na ovom računaru. Ništa se ne šalje na internet.">
        <div className="pe-models" role="radiogroup" aria-label="Model">
          {(profiles.length ? profiles : [{ id: 'large', name: 'Faster-Whisper Large-v3', available: true }]).map(
            (m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={opt.profile === m.id}
                className={m.available ? '' : 'off'}
                onClick={() => set({ ...opt, profile: m.id })}
              >
                <b>{m.name}</b>
                <small>
                  {m.available
                    ? m.id === 'large'
                      ? 'Najtačniji · preporučeno za duge snimke'
                      : m.id === 'medium'
                        ? 'Brži · dobra tačnost'
                        : m.id === 'whisperx'
                          ? 'Precizno poravnanje riječi'
                          : 'Originalni OpenAI Whisper'
                    : 'Nije preuzet · Postavke → Modeli'}
                </small>
              </button>
            ),
          )}
        </div>
        {chosen && !chosen.available && <p className="pe-warn">{chosen.reason}</p>}
      </Section>
      <Section title="Jezik">
        <select aria-label="Jezik" value={opt.language} onChange={(e) => set({ ...opt, language: e.target.value })}>
          <option value="bs">Bosanski</option>
          <option value="hr">Hrvatski</option>
          <option value="sr">Srpski</option>
          <option value="en">Engleski</option>
          <option value="auto">Automatski</option>
        </select>
      </Section>
      <Section title="Dio snimka">
        <Segmented
          label="Dio snimka"
          value={scope}
          options={[
            ['all', 'Cijeli video'],
            ['range', 'Odabrani raspon'],
          ]}
          onChange={(v) => setRange(v === 'all' ? null : { start: 0, end: Math.min(duration, 60) })}
        />
        {range && <RangeFields range={range} setRange={setRange} duration={duration} />}
      </Section>
      <Disclosure title="Napredno">
        <label className="pe-field">
          <span>Uređaj</span>
          <select value={opt.device} onChange={(e) => set({ ...opt, device: e.target.value })}>
            <option value="auto">Automatski</option>
            <option value="cpu">CPU</option>
            <option value="cuda">CUDA GPU</option>
          </select>
        </label>
        <div className="pe-field">
          <span className="pe-field-label">
            <label htmlFor={ids + 'beam'}>Beam size</label>
            <InfoTip label="Beam size">
              Koliko varijanti teksta model istovremeno uspoređuje prije nego što odabere najvjerovatniju.
              Veća vrijednost (npr. 8–10) može dati malo tačnije titlove, ali je prepoznavanje sporije i
              troši više memorije. Manja (1–3) je najbrža. Preporučeno: 5.
            </InfoTip>
          </span>
          <input id={ids + 'beam'} type="number" min={1} max={20} value={opt.beam} onChange={(e) => set({ ...opt, beam: +e.target.value })} />
        </div>
        <div className="pe-field">
          <span className="pe-field-label">
            <label htmlFor={ids + 'prompt'}>Imena i stručni termini</label>
            <InfoTip label="Imena i stručni termini">
              Upišite imena, nazive i stručne riječi koje se pojavljuju u snimku, odvojene zarezom (npr.
              imena govornika, arapske izraze, nazive mjesta). Model ih koristi kao nagovještaj da bi ih
              tačno napisao. Ostavite prazno ako nije potrebno.
            </InfoTip>
          </span>
          <input id={ids + 'prompt'} value={opt.prompt} onChange={(e) => set({ ...opt, prompt: e.target.value })} />
        </div>
      </Disclosure>
      <button className="pe-primary" disabled={live(job) || (chosen && !chosen.available)} onClick={start}>
        <Wand2 size={16} /> {live(job) ? 'Generišem titlove…' : 'Generiši titlove'}
      </button>
      <ThoughtFeed job={job} title="Generišem titlove" />
      {job?.status === 'done' && (
        <button className="pe-ghost" onClick={showCaptions}>
          Pregledaj titlove →
        </button>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Step 3 · AI review + resolving proposals                             */
/* ------------------------------------------------------------------ */

export function AiPanel({
  p,
  jobs,
  rows,
  range,
  setRange,
  selected,
  report,
  flush,
  seek,
}: {
  p: any
  jobs: Dict[]
  rows: { id: number; start: number; end: number; text: string }[]
  range: Range
  setRange: (r: Range) => void
  selected: number | null
  report: Report
  flush: () => Promise<boolean>
  seek: (t: number) => void
}) {
  const act = useAction(report)
  const codex = useCodex()
  const { picker } = useAiModel(p, report)
  const [scope, setScope] = useState<'all' | 'range' | 'selected'>('all')
  const [consent, setConsent] = useState(false)
  const [picked, setPicked] = useState<Set<number>>(() => new Set(selected != null ? [selected] : []))
  const [query, setQuery] = useState('')
  const last = React.useRef<number | null>(null)
  const job = useLatest(jobs, ['review'])
  const proposals: Dict[] = [...p.revision].sort((a, b) => a.start - b.start)
  const duration = p.media.duration
  const ids =
    scope === 'all'
      ? null
      : scope === 'selected'
        ? rows.filter((s) => picked.has(s.id)).map((s) => s.id)
        : rows.filter((s) => range && s.end > range.start && s.start < range.end).map((s) => s.id)
  async function start() {
    if (!(await flush())) return
    await act(
      () => api(root(p) + '/review', 'POST', { consent, ids }),
      'AI dorada titlova je pokrenuta.',
    )
  }
  const accept = (list: string[]) =>
    act(async () => {
      await flush()
      await api(root(p) + '/review/apply', 'POST', { ids: list })
    }, list.length > 1 ? 'Prihvaćeno ' + list.length + ' poboljšanja.' : 'Poboljšanje je prihvaćeno.')
  return (
    <div className="pe-body">
      <Section title="Model" hint="Dorada ide kroz vaš Codex CLI (ChatGPT prijava) i troši limit pretplate.">
        {picker}
        <small className={'pe-status' + (codex.data?.logged_in ? ' ok' : '')}>
          {codex.data?.message || 'Provjera Codex prijave…'}
        </small>
      </Section>
      <Section title="Šta dorađujem">
        <Segmented
          label="Opseg dorade"
          value={scope}
          options={[
            ['all', 'Sve'],
            ['range', 'Raspon'],
            ['selected', 'Odabrani titlovi'],
          ]}
          onChange={(v) => {
            setScope(v)
            if (v === 'range' && !range) setRange({ start: 0, end: Math.min(duration, 60) })
          }}
        />
        {scope === 'range' && <RangeFields range={range} setRange={setRange} duration={duration} />}
        {scope === 'selected' && (
          <CaptionPicker
            rows={rows}
            picked={picked}
            setPicked={setPicked}
            query={query}
            setQuery={setQuery}
            last={last}
            seek={seek}
          />
        )}
        <small className="pe-hint">
          {ids === null ? rows.length : ids.length} titlova će biti poslano.
          {scope === 'selected' && ' Shift+klik označava niz.'}
        </small>
      </Section>
      <label className="pe-check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>Pristajem da se tekst titlova s vremenima pošalje na doradu putem Codexa. Audio i video ostaju na računaru. Mogući su troškovi prema mom planu.</span>
      </label>
      <button
        className="pe-primary"
        disabled={!consent || live(job) || !codex.data?.logged_in || (ids !== null && !ids.length) || !rows.length}
        onClick={start}
      >
        <Sparkles size={16} /> {live(job) ? 'AI dorađuje…' : 'Pošalji na AI doradu'}
      </button>
      <ThoughtFeed job={job} title="Dorađujem titlove" />
      {proposals.length > 0 && (
        <Section title={'AI poboljšanja · ' + proposals.length}>
          <div className="pe-row">
            <button className="pe-primary sm" onClick={() => accept(proposals.map((v) => v.id))}>
              <CheckCheck size={15} /> Prihvati sve
            </button>
            <button
              className="pe-ghost sm"
              onClick={() =>
                confirm('Odbaciti sva poboljšanja?') &&
                act(() => api(root(p) + '/review', 'DELETE'), 'Poboljšanja odbačena.')
              }
            >
              <X size={15} /> Odbaci sve
            </button>
          </div>
          <ul className="pe-proposals">
            {proposals.map((v) => (
              <Proposal
                key={v.id}
                v={v}
                seek={seek}
                accept={() => accept([v.id])}
                reject={() => act(() => api(root(p) + '/review/' + v.id, 'DELETE'), 'Poboljšanje odbačeno.')}
              />
            ))}
          </ul>
        </Section>
      )}
      <VersionList p={p} report={report} />
    </div>
  )
}

function CaptionPicker({
  rows,
  picked,
  setPicked,
  query,
  setQuery,
  last,
  seek,
}: {
  rows: { id: number; start: number; text: string }[]
  picked: Set<number>
  setPicked: (s: Set<number>) => void
  query: string
  setQuery: (s: string) => void
  last: React.MutableRefObject<number | null>
  seek: (t: number) => void
}) {
  const q = query.trim().toLowerCase()
  const shown = q ? rows.filter((r) => r.text.toLowerCase().includes(q)) : rows
  function toggle(i: number, shift: boolean) {
    const next = new Set(picked)
    const on = !picked.has(shown[i].id)
    const from = shift && last.current != null ? Math.min(last.current, i) : i
    const to = shift && last.current != null ? Math.max(last.current, i) : i
    for (let k = from; k <= to; k++) on ? next.add(shown[k].id) : next.delete(shown[k].id)
    last.current = i
    setPicked(next)
  }
  return (
    <>
      <div className="pe-pick-head">
        <input placeholder="Pretraži titlove…" aria-label="Pretraži titlove za doradu" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="pe-ghost sm" onClick={() => setPicked(new Set([...picked, ...shown.map((r) => r.id)]))}>
          Sve
        </button>
        <button className="pe-ghost sm" onClick={() => setPicked(new Set())}>
          Očisti
        </button>
      </div>
      <ul className="pe-pick" aria-label="Titlovi za doradu">
        {shown.map((r, i) => (
          <li key={r.id} className={picked.has(r.id) ? 'on' : ''}>
            <label
              onClick={(e) => {
                e.preventDefault()
                toggle(i, e.shiftKey)
                seek(r.start + 0.001)
              }}
            >
              <input type="checkbox" readOnly checked={picked.has(r.id)} aria-label={'Titl ' + r.id} />
              <small>{fmt(r.start)}</small>
              <span>{r.text}</span>
            </label>
          </li>
        ))}
      </ul>
    </>
  )
}

export function Proposal({
  v,
  accept,
  reject,
  seek,
}: {
  v: Dict
  accept: () => void
  reject: () => void
  seek?: (t: number) => void
}) {
  return (
    <li className="pe-proposal">
      <button className="pe-time" onClick={() => seek?.(v.start + 0.001)}>
        {fmt(v.start)} – {fmt(v.end)}
      </button>
      <p className="pe-diff">
        {diff(v.original, v.proposed).map((d, i) => (
          <span key={i} className={'d-' + d.kind}>
            {d.text}{' '}
          </span>
        ))}
      </p>
      {v.reason && <small>{v.reason}</small>}
      <div className="pe-row">
        <button className="pe-ok" onClick={accept} aria-label="Prihvati">
          <Check size={14} /> Prihvati
        </button>
        <button className="pe-no" onClick={reject} aria-label="Odbaci">
          <X size={14} /> Odbaci
        </button>
      </div>
    </li>
  )
}

function VersionList({ p, report }: { p: any; report: Report }) {
  const act = useAction(report)
  const edited = p.transcript.find((d: Dict) => d.id === 'edited')
  const versions: Dict[] = p.transcript
    .filter((d: Dict) => d.id !== 'edited')
    .sort((a: Dict, b: Dict) => (a.created ?? 0) - (b.created ?? 0))
  if (!versions.length) return null
  return (
    <Disclosure title={'Verzije transkripta · ' + versions.length}>
      <ul className="pe-versions">
        {versions.map((v, i) => {
          const active = edited?.version === v.id
          return (
            <li key={v.id} className={active ? 'active' : ''}>
              <span>
                <b>V{i + 1} · {v.label || v.profile}</b>
                <small>{v.source === 'codex' ? v.changes + ' izmjena' : v.segments.length + ' titlova'}</small>
              </span>
              {active ? (
                <small>aktivna</small>
              ) : (
                <button
                  className="pe-ghost sm"
                  onClick={() =>
                    (!edited?.modified || confirm('Ručne izmjene biće zamijenjene ovom verzijom. Nastaviti?')) &&
                    act(() => api(root(p) + '/versions/' + v.id + '/activate', 'POST'), 'Verzija je aktivirana.')
                  }
                >
                  Koristi
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </Disclosure>
  )
}

/* ------------------------------------------------------------------ */
/* Step 4 · Highlights → reels                                          */
/* ------------------------------------------------------------------ */

const LENGTHS: [number, number, string][] = [
  [15, 30, 'Reels 15–30 s'],
  [30, 60, 'Reels 30–60 s'],
  [60, 90, 'Reels 60–90 s'],
  [180, 600, 'Video 3–10 min'],
]

export function HighlightsPanel({
  p,
  jobs,
  report,
  flush,
  range,
  setRange,
  makeFromRange,
}: {
  p: any
  jobs: Dict[]
  report: Report
  flush: () => Promise<boolean>
  range: Range
  setRange: (r: Range) => void
  makeFromRange: (r: { start: number; end: number }) => void
}) {
  const act = useAction(report)
  const codex = useCodex()
  const { picker } = useAiModel(p, report)
  const [len, setLen] = useState(1)
  const [consent, setConsent] = useState(false)
  const job = useLatest(jobs, ['analysis'])
  const [minimum, maximum] = LENGTHS[len]
  const duration = p.media.duration as number
  return (
    <div className="pe-body">
      <Section
        title="Novi prijedlozi"
        hint={
          'AI čita titlove i predlaže najjače dijelove. Novi prijedlozi se dodaju na postojeću listu' +
          (p.suggestion.length ? ' (' + p.suggestion.length + ').' : '.')
        }
      >
        {picker}
      </Section>
      <Section title="Dužina isječka">
        <div className="pe-chips" role="radiogroup" aria-label="Dužina novih isječaka">
          {LENGTHS.map(([, , name], i) => (
            <button key={name} role="radio" aria-checked={len === i} onClick={() => setLen(i)}>
              {name}
            </button>
          ))}
        </div>
      </Section>
      <label className="pe-check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>Odobravam slanje teksta titlova s vremenima putem moje ChatGPT prijave. Mogući su troškovi prema mom planu.</span>
      </label>
      <button
        className="pe-primary"
        disabled={!consent || live(job) || !codex.data?.logged_in}
        onClick={async () => {
          if (!(await flush())) return
          act(
            () => api(root(p) + '/analysis', 'POST', { consent, minimum, maximum }),
            'Traženje highlights dijelova je pokrenuto.',
          )
        }}
      >
        <Sparkles size={16} /> {live(job) ? 'Tražim highlights…' : 'Predloži highlights'}
      </button>
      <ThoughtFeed job={job} title="Tražim najbolje dijelove" />
      <Section title="Ručni reels" hint="Upišite početak i kraj raspona i napravite reels bez AI prijedloga.">
        {range ? (
          <RangeFields range={range} setRange={setRange} duration={duration} timeline={false} />
        ) : (
          <button
            className="pe-ghost"
            onClick={() => setRange({ start: 0, end: Math.min(duration, 30) })}
          >
            Označi raspon
          </button>
        )}
        {range && (
          <div className="pe-row">
            <button className="pe-primary sm" onClick={() => makeFromRange(range)}>
              <Clapperboard size={14} /> Napravi reels od raspona
            </button>
            <button className="pe-ghost sm" onClick={() => setRange(null)}>
              Poništi
            </button>
          </div>
        )}
      </Section>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Step 5 · Generated reels + publishing                                */
/* ------------------------------------------------------------------ */

export const platforms = [
  {
    id: 'instagram',
    name: 'Instagram',
    upload: 'https://business.facebook.com/latest/reels_composer',
    text: (s: Dict, title: string) => [s.instagram_description || s.description || title],
  },
  {
    id: 'facebook',
    name: 'Facebook',
    upload: 'https://business.facebook.com/latest/reels_composer',
    text: (s: Dict, title: string) => [title, s.description],
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    upload: 'https://www.tiktok.com/upload',
    text: (s: Dict, title: string) => [s.tiktok_description || s.description || title],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    upload: 'https://www.youtube.com/upload',
    text: (s: Dict, title: string) => [s.youtube_title || title, s.youtube_description || s.description],
  },
]

export function PublishPanel({
  p,
  jobs,
  report,
  openEditor,
}: {
  p: any
  jobs: Dict[]
  report: Report
  openEditor: (clipId: string) => void
}) {
  const act = useAction(report)
  const reels: Dict[] = p.clip.filter((c: Dict) => !c.social?.studio)
  const ids = new Set(reels.map((c) => c.id))
  const renders: Dict[] = [...p.export].filter((e: Dict) => ids.has(e.clip)).reverse()
  const running = jobs.filter((j) => j.kind === 'render' && live(j))
  const { quality, setQuality, amf, pending: savingEncoder } = useRenderQuality('high')
  const render = (ids: string[]) =>
    act(() => api(root(p) + '/render', 'POST', { ids, quality, confirm: true }), 'Generisanje reelsa je pokrenuto.')
  return (
    <div className="pe-body">
      <Section title="Generisanje" hint="Reels se renderuje lokalno sa titlovima, layerima, introm i outrom.">
        <label className="pe-field">
          <span>Kvalitet</span>
          <select disabled={savingEncoder} value={quality} onChange={(e) => setQuality(e.target.value)}>
            <option value="preview">Brzi</option>
            <option value="standard">Standardni</option>
            {amf && <option value="optimized">Optimizovano</option>}
            <option value="high">{amf ? 'Visoki (maksimalni kvalitet)' : 'Visoki'}</option>
          </select>
        </label>
        <div className="pe-field">
          <span>Video enkoder</span>
          <EncoderSelect />
        </div>
        <p className="pe-hint">Enkoder važi za sve projekte. {amf && 'Optimizovano cilja 5,59 Mb/s. '}Visoki kvalitet može povećati fajl.</p>
        {!reels.length && (
          <p className="pe-hint">Još nema reelsa. Napravite ga iz highlights prijedloga u koraku 4.</p>
        )}
        <ul className="pe-reels">
          {reels.map((c) => {
            const done = renders.filter((e) => e.clip === c.id && e.kind !== 'preview')
            return (
              <li key={c.id}>
                <span>
                  <b>{c.title}</b>
                  <small>
                    {Math.round(c.end - c.start)} s · {done.length ? 'generisano ' + done.length + '×' : 'nije generisano'}
                  </small>
                </span>
                <button className="pe-icon" aria-label={'Uredi ' + c.title} onClick={() => openEditor(c.id)}>
                  <Pencil size={14} />
                </button>
                <button className="pe-primary sm" disabled={savingEncoder} onClick={() => render([c.id])}>
                  <Film size={14} /> Generiši
                </button>
              </li>
            )
          })}
        </ul>
        {reels.length > 1 && (
          <button className="pe-ghost" disabled={savingEncoder} onClick={() => render(reels.map((c) => c.id))}>
            Generiši sve ({reels.length})
          </button>
        )}
        {running.map((j) => (
          <div className="pe-bar labeled" key={j.id}>
            <i style={{ width: Math.round((j.progress || 0) * 100) + '%' }} />
            <span>Render · {Math.round((j.progress || 0) * 100)}%</span>
          </div>
        ))}
      </Section>
      <Section title={'Generisani videi · ' + renders.length}>
        {!renders.length && <p className="pe-hint">Ovdje će se pojaviti gotovi reelsi.</p>}
        <ul className="pe-renders">
          {renders.map((e) => (
            <Rendered key={e.id} p={p} e={e} act={act} />
          ))}
        </ul>
      </Section>
    </div>
  )
}

function Rendered({ p, e, act }: { p: any; e: Dict; act: ReturnType<typeof useAction> }) {
  const [target, setTarget] = useState<string | null>(null)
  const url = '/api' + root(p) + '/exports/' + e.id
  const social = e.social || {}
  const tags = (social.hashtags || []).map((t: string) => (t.startsWith('#') ? t : '#' + t)).join(' ')
  const pl = platforms.find((x) => x.id === target)
  const text = pl ? [...pl.text(social, e.title), tags].filter(Boolean).join('\n\n') : ''
  return (
    <li className="pe-render">
      <video src={url} controls preload="metadata" />
      <div>
        <b>{e.title}</b>
        <small>
          {e.kind === 'preview' ? 'Testni preview · ' : ''}
          {e.meta?.width}×{e.meta?.height} · {fmt(e.meta?.duration || 0)} · {e.encoder === 'amf' ? 'AMD AMF' : 'CPU x264'}
          {e.quality === 'optimized' && ' · Optimizovano'}
          {e.quality === 'high' && ' · Visoki'}
        </small>
        <div className="pe-row">
          <a className="pe-ghost sm" href={url + '?download=true'} download>
            <Download size={14} /> MP4
          </a>
          <a className="pe-ghost sm" href={url + '?srt=true&download=true'} download>
            SRT
          </a>
        </div>
        <div className="pe-platforms" role="group" aria-label="Objavi na">
          {platforms.map((x) => (
            <button key={x.id} aria-pressed={target === x.id} onClick={() => setTarget(target === x.id ? null : x.id)}>
              {x.name}
            </button>
          ))}
        </div>
        {pl && (
          <div className="pe-post">
            <pre>{text || 'Nema pripremljenog teksta.'}</pre>
            <div className="pe-row">
              <button
                className="pe-ghost sm"
                onClick={() => act(() => navigator.clipboard.writeText(text), 'Tekst za ' + pl.name + ' kopiran.')}
              >
                <Copy size={14} /> Kopiraj tekst
              </button>
              <a className="pe-primary sm" href={pl.upload} target="_blank" rel="noreferrer">
                <ExternalLink size={14} /> Objavi na {pl.name}
              </a>
            </div>
          </div>
        )}
      </div>
    </li>
  )
}
