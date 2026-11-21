import { Player } from './player'
import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, clock, root, source, useAction } from './api'
import { Jobs } from './jobs'
const defaults = {
  profile: 'medium',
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
  start: 0,
  duration: 60,
  reference: '',
}
export function Speech({
  p,
  report,
  go,
}: {
  p: any
  report: (s: string) => void
  go?: (s: string) => void
}) {
  const [opt, set] = useState({
      ...defaults,
      ...p.preferences.find((v: any) => v.id === 'speech'),
    }),
    act = useAction(report)
  const change = (k: string, v: any) => set({ ...opt, [k]: v })
  const schedule = (op: string) =>
    act(async () => {
      await api(root(p) + '/speech', 'PUT', opt)
      return api(root(p) + '/speech/' + op, 'POST', opt)
    }, 'Posao je u redu.')
  return (
    <>
      <section className="panel">
        <h2>Transkripcija snimka</h2>
        <div className="fields">
          {Object.entries({
            profile: [
              ['medium', 'Faster-Whisper Medium'],
              ['large', 'Faster-Whisper Large-v3'],
              ['whisperx', 'WhisperX Large-v3'],
              ['original', 'OpenAI Whisper Large-v3'],
            ],
            language: [
              ['bs', 'Bosanski'],
              ['auto', 'Automatski'],
              ['hr', 'Hrvatski'],
              ['sr', 'Srpski'],
              ['en', 'Engleski'],
            ],
            device: [
              ['auto', 'Automatski'],
              ['cpu', 'CPU'],
              ['cuda', 'CUDA GPU'],
            ],
          }).map(([key, options], i) => (
            <label key={key}>
              {['Model', 'Jezik', 'Uređaj'][i]}
              <select
                value={opt[key]}
                onChange={(e) => change(key, e.target.value)}
              >
                {options.map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            Beam size
            <input
              type="number"
              min="1"
              max="20"
              value={opt.beam}
              onChange={(e) => change('beam', +e.target.value)}
            />
          </label>
          <label>
            Stručni termini
            <input
              value={opt.prompt}
              onChange={(e) => change('prompt', e.target.value)}
            />
          </label>
          <label>
            Faster-Whisper VAD
            <input
              type="checkbox"
              checked={opt.vad}
              onChange={(e) => change('vad', e.target.checked)}
            />
          </label>
          {opt.profile === 'whisperx' && (
            <label>
              Razlikovanje govornika
              <input
                type="checkbox"
                checked={opt.diarize}
                onChange={(e) => change('diarize', e.target.checked)}
              />
            </label>
          )}
        </div>
        <div className="row">
          <button
            onClick={() => act(() => api(root(p) + '/speech', 'PUT', opt))}
          >
            Sačuvaj izbor
          </button>
          <button className="primary" onClick={() => schedule('transcribe')}>
            Transkribuj snimak
          </button>
        </div>
        <details>
          <summary>Testiraj modele na kratkom segmentu</summary>
          <div className="fields">
            {['start', 'duration'].map((k, i) => (
              <label key={k}>
                {['Početak (s)', 'Trajanje testa (s)'][i]}
                <input
                  type="number"
                  value={opt[k]}
                  onChange={(e) => change(k, +e.target.value)}
                />
              </label>
            ))}
          </div>
          <label>
            Referentni tekst (opcionalno)
            <textarea
              value={opt.reference}
              onChange={(e) => change('reference', e.target.value)}
            />
            <input
              type="file"
              accept=".txt"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (f) change('reference', await f.text())
              }}
            />
          </label>
          <button onClick={() => schedule('compare')}>
            Testiraj dostupne modele
          </button>
        </details>
        {p.comparison.map((v: any) => (
          <div key={v.id}>
            {v.results.map((r: any) => (
              <details key={r.profile}>
                <summary>
                  {r.profile} ·{' '}
                  {r.error || r.device + ' · ' + r.elapsed.toFixed(1) + ' s'}
                </summary>
                <p>{r.text}</p>
                <p>
                  {r.warnings?.join(' ')}{' '}
                  {r.peak_bytes
                    ? Math.round(r.peak_bytes / 2 ** 20) + ' MiB'
                    : ''}{' '}
                  {r.wer !== undefined
                    ? 'WER ' + r.wer.toFixed(3) + ' · CER ' + r.cer.toFixed(3)
                    : ''}
                </p>
                <pre>{r.diff}</pre>
                {r.segments?.map((s: any) => (
                  <p key={s.id}>
                    {s.start}–{s.end} {s.text}
                  </p>
                ))}
              </details>
            ))}
          </div>
        ))}
      </section>
      <TranscriptPreview p={p} go={go} />
      <Jobs pid={p.id} report={report} />
    </>
  )
}
export function SubtitleEditor({
  p,
  report,
}: {
  p: any
  report: (s: string) => void
}) {
  const docs = p.transcript,
    base = docs.find((d: any) => d.id === 'edited'),
    [rows, set] = useState<any[]>(base?.segments || []),
    [filter, search] = useState(''),
    video = useRef<HTMLVideoElement>(null),
    act = useAction(report)
  const update = (i: number, patch: any) =>
    set(rows.map((r, j) => (i === j ? { ...r, ...patch, words: [] } : r)))
  const id = () => Math.max(0, ...rows.map((s) => s.id)) + 1
  function split(i: number) {
    const s = rows[i],
      parts = s.text.trim().split(/\s+/)
    if (parts.length < 2) {
      report('Za podjelu unesite najmanje dvije riječi.')
      return
    }
    const half = Math.ceil(parts.length / 2),
      mid = (s.start + s.end) / 2
    set([
      ...rows.slice(0, i),
      { ...s, end: mid, text: parts.slice(0, half).join(' '), words: [] },
      {
        ...s,
        id: id(),
        start: mid,
        text: parts.slice(half).join(' '),
        words: [],
      },
      ...rows.slice(i + 1),
    ])
  }
  function merge(i: number) {
    const a = rows[i],
      b = rows[i + 1]
    set([
      ...rows.slice(0, i),
      {
        ...a,
        end: Math.max(a.end, b.end),
        text: a.text + ' ' + b.text,
        words: [],
      },
      ...rows.slice(i + 2),
    ])
  }
  return (
    <section className="panel">
      <h2>Editor titlova</h2>
      <Player
        project={p}
        ref={video}
        src={source(p)}
        controls
        className="source"
      />
      <div className="fields">
        <label>
          Uvezi SRT
          <input
            type="file"
            accept=".srt"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (f)
                await act(
                  async () =>
                    api(root(p) + '/subtitles', 'PUT', { srt: await f.text() }),
                  'Titlovi su uvezeni.',
                )
            }}
          />
        </label>
        <label>
          Pretraži titlove
          <input value={filter} onChange={(e) => search(e.target.value)} />
        </label>
      </div>
      <div className="scroll">
        {rows.map(
          (s, i) =>
            s.text.toLowerCase().includes(filter.toLowerCase()) && (
              <div key={s.id} className="panel">
                <div className="row">
                  <button
                    onClick={() => {
                      if (video.current) video.current.currentTime = s.start
                    }}
                  >
                    Idi na titl {i + 1}
                  </button>
                  {['start', 'end'].map((k, j) => (
                    <label key={k}>
                      {j ? 'Kraj' : 'Početak'} (s)
                      <input
                        type="number"
                        step=".001"
                        value={s[k]}
                        onChange={(e) => update(i, { [k]: +e.target.value })}
                      />
                    </label>
                  ))}
                </div>
                {s.speaker && <small>{s.speaker}</small>}
                <textarea
                  aria-label={'Tekst titla ' + (i + 1)}
                  value={s.text}
                  onChange={(e) => update(i, { text: e.target.value })}
                />
                <div className="row">
                  <button onClick={() => split(i)}>Podijeli</button>
                  <button disabled={!rows[i + 1]} onClick={() => merge(i)}>
                    Spoji sa sljedećim
                  </button>
                  <button onClick={() => set(rows.filter((_, j) => j !== i))}>
                    Obriši titl
                  </button>
                </div>
              </div>
            ),
        )}
      </div>
      <div className="row">
        <button
          onClick={() => {
            const start = Math.min(
              video.current?.currentTime || 0,
              Math.max(0, p.media.duration - 0.1),
            )
            set([
              ...rows,
              {
                id: id(),
                start,
                end: Math.min(start + 2, p.media.duration),
                text: '',
                words: [],
              },
            ])
          }}
        >
          Dodaj titl
        </button>
        <button
          onClick={() =>
            act(() => api(root(p) + '/subtitles', 'PUT', { segments: rows }))
          }
        >
          Sačuvaj titlove
        </button>
        {base &&
          ['srt', 'vtt', 'json', 'words'].map((t) => (
            <a key={t} href={'/api' + root(p) + '/subtitles/' + t} download>
              {t.toUpperCase()}
            </a>
          ))}
      </div>
      {docs
        .filter((v: any) => v.id !== 'edited')
        .map((v: any) => (
          <a
            key={v.id}
            href={'/api' + root(p) + '/subtitles/srt?version=' + v.id}
          >
            Izvorni AI rezultat · {v.profile}
          </a>
        ))}
    </section>
  )
}

function TranscriptPreview({ p, go }: { p: any; go?: (s: string) => void }) {
  const edited = p.transcript.find((d: any) => d.id === 'edited'),
    video = useRef<HTMLVideoElement>(null),
    [time, setTime] = useState(0)
  if (!edited)
    return (
      <section className="panel">
        <h2>Pregled titlova</h2>
        <p className="muted">
          Pokrenite transkripciju cijelog snimka. Predavanje od 45–60 minuta
          se obrađuje lokalno; napredak pratite ispod.
        </p>
      </section>
    )
  const rows: any[] = edited.segments
  const origin = p.transcript.find((d: any) => d.id === edited.version)
  const current = rows.find((s) => s.start <= time && s.end > time)
  return (
    <section className="panel">
      <div className="review-head">
        <div>
          <h2>Pregled titlova · {rows.length} segmenata</h2>
          <small className="made-by">
            {origin
              ? (origin.source === 'codex' ? 'Poboljšao: ' : 'Transkribovao: ') +
                (origin.label || origin.profile)
              : 'Uvezeni ili ručno uneseni titlovi'}
            {edited.modified ? ' · ručno uređeno' : ''}
          </small>
        </div>
        {go && (
          <button className="primary" onClick={() => go('Revizija')}>
            Nastavi na reviziju →
          </button>
        )}
      </div>
      <div className="preview-wrap">
        <Player
          project={p}
          ref={video}
          src={source(p)}
          controls
          className="source"
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        />
        {current && <div className="preview-caption">{current.text}</div>}
      </div>
      <ol className="preview-list">
        {rows.map((s) => (
          <li key={s.id} className={s === current ? 'on' : undefined}>
            <button
              onClick={() => {
                if (video.current) video.current.currentTime = s.start
              }}
            >
              <span>{clock(s.start)}</span> {s.text}
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
