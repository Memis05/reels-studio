import { Player } from './player'
import { useState, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, root, source, clock, useAction } from './api'
import { Jobs } from './jobs'
import { ProjectModel } from './aimodel'
export function Suggestions({
  p,
  report,
  go,
}: {
  p: any
  report: (s: string) => void
  go: (s: string) => void
}) {
  const [consent, setConsent] = useState(false),
    [range, setRange] = useState([30, 60]),
    [search, find] = useState(''),
    [cat, filter] = useState(''),
    [sort, order] = useState('score'),
    [selected, select] = useState<string[]>([]),
    [play, setPlay] = useState<any>(null)
  const player = useRef<HTMLVideoElement>(null),
    act = useAction(report),
    status = useQuery({ queryKey: ['codex'], queryFn: () => api('/codex') })
  const rows = p.suggestion
    .filter(
      (x: any) =>
        (!cat || x.category === cat) &&
        (x.title + ' ' + x.description)
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a: any, b: any) =>
      sort === 'score'
        ? b.relevance_score - a.relevance_score
        : a.start - b.start,
    )
  async function add(ids: string[]) {
    if (
      await act(async () => {
        const clips = await api(root(p) + '/clips/select', 'POST', { ids })
        sessionStorage.setItem('reels.clip.' + p.id, clips[0].id)
      }, 'Isječci dodani u montažu.')
    )
      go('Video editor')
  }
  return (
    <>
      <section className="panel">
        <h2>Kompletan transkript</h2>
        <p className="muted">
          Transkript se pravi iz trenutno uređenih titlova, grupisan u pasuse
          sa vremenskim oznakama.
        </p>
        {p.transcript.some((d: any) => d.id === 'edited') ? (
          <div className="row">
            <a className="button primary" href={'/api' + root(p) + '/transcript.docx'} download>
              Preuzmi .docx
            </a>
            <a className="button" href={'/api' + root(p) + '/transcript.txt'} download>
              Preuzmi .txt
            </a>
            <a className="button" href={'/api' + root(p) + '/subtitles/srt'} download>
              Preuzmi .srt
            </a>
          </div>
        ) : (
          <small>Prvo generišite i pregledajte titlove.</small>
        )}
      </section>
      <section className="panel">
        <h2>AI prijedlozi dijelova i naslova</h2>
        <p className="muted">
          Codex predlaže najbolje dijelove i naslove. Kratki formati su za
          Reels/TikTok/Shorts, a duži za YouTube ili Facebook video.
        </p>
        <ProjectModel p={p} report={report} />
        <p>
          {status.data?.message ||
            String(status.error || 'Provjera Codex prijave…')}
        </p>
        <div className="row">
          {[
            [15, 30],
            [30, 60],
            [60, 90],
            [180, 600],
            [300, 900],
          ].map((r) => (
            <button key={r[0]} onClick={() => setRange(r)}>
              {r[1] > 120
                ? 'Duži video ' + r[0] / 60 + '–' + r[1] / 60 + ' min'
                : 'Reels ' + r.join('–') + ' s'}
            </button>
          ))}
        </div>
        <div className="fields">
          {['Najkraći isječak (s)', 'Najduži isječak (s)'].map((v, i) => (
            <label key={v}>
              {v}
              <input
                type="number"
                value={range[i]}
                onChange={(e) =>
                  setRange(range.map((n, k) => (k === i ? +e.target.value : n)))
                }
              />
            </label>
          ))}
        </div>
        <label className="row">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          Odobravam slanje teksta titlova OpenAI servisu putem moje ChatGPT
          prijave. Audio i video ostaju na računaru.
        </label>
        <button
          className="primary"
          disabled={!consent || !status.data?.logged_in}
          onClick={async () => {
            if (
              await act(
                () =>
                  api(root(p) + '/analysis', 'POST', {
                    consent,
                    minimum: range[0],
                    maximum: range[1],
                  }),
                'Analiza je u redu.',
              )
            )
              setConsent(false)
          }}
        >
          Predloži dijelove
        </button>
      </section>
      <div className="fields">
        <label>
          Pretraži prijedloge
          <input value={search} onChange={(e) => find(e.target.value)} />
        </label>
        <label>
          Kategorija
          <select value={cat} onChange={(e) => filter(e.target.value)}>
            <option value="">Sve</option>
            {Array.from(
              new Set<string>(p.suggestion.map((x: any) => x.category)),
            ).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Sortiranje
          <select value={sort} onChange={(e) => order(e.target.value)}>
            <option value="score">Relevantnost</option>
            <option value="time">Početak</option>
          </select>
        </label>
      </div>
      {selected.length > 0 && (
        <button onClick={() => add(selected)}>
          Dodaj odabrane u montažu ({selected.length})
        </button>
      )}
      {play && (
        <section className="panel">
          <h3>{play.title}</h3>
          <Player
            project={p}
            className="source"
            ref={player}
            key={play.id}
            controls
            autoPlay
            src={source(p) + '#t=' + play.start + ',' + play.end}
            onTimeUpdate={(e) => {
              if (e.currentTarget.currentTime >= play.end)
                e.currentTarget.pause()
            }}
          />
        </section>
      )}
      <div className="cards">
        {rows.map((v: any) => (
          <article className="card" key={v.id}>
            <img
              src={'/api' + root(p) + '/suggestions/' + v.id + '/thumbnail'}
              alt=""
              style={{ width: '100%', borderRadius: 6 }}
            />
            <label className="row">
              <input
                type="checkbox"
                checked={selected.includes(v.id)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...selected, v.id]
                      : selected.filter((x) => x !== v.id),
                  )
                }
              />
              <strong>{v.title}</strong>
            </label>
            <small>
              {clock(v.start)}–{clock(v.end)} · {v.duration} s · {v.category}
            </small>
            <p>{v.reason}</p>
            <p>AI ocjena · {v.relevance_score}/100</p>
            <div className="row">
              <button onClick={() => setPlay(v)}>Reprodukuj</button>
              <button onClick={() => add([v.id])}>Dodaj u montažu</button>
              <button
                onClick={() =>
                  act(async () => {
                    await api(root(p) + '/suggestions/' + v.id, 'DELETE')
                    select(selected.filter((x) => x !== v.id))
                  })
                }
              >
                Odbaci
              </button>
            </div>
            <details>
              <summary>Naslovi i opisi</summary>
              {[
                'alternate_title',
                'hook',
                'youtube_title',
                'youtube_description',
                'instagram_description',
                'tiktok_description',
                'hashtags',
              ].map((k) => (
                <p key={k}>{String(v[k])}</p>
              ))}
            </details>
          </article>
        ))}
      </div>
      {!rows.length && <p className="muted">Nema prijedloga za prikaz.</p>}
      <Jobs pid={p.id} report={report} />
    </>
  )
}
