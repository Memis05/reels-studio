import { useState } from 'react'
import { api, root, useAction } from './api'
import { Jobs } from './jobs'
export function Exports({
  p,
  report,
}: {
  p: any
  report: (s: string) => void
}) {
  const [ids, select] = useState<string[]>([]),
    [quality, qualitySet] = useState('standard'),
    [preset, template] = useState(''),
    act = useAction(report)
  function batch(list: string[]) {
    if (confirm('Pokrenuti render za ' + list.length + ' isječaka?'))
      act(
        () =>
          api(root(p) + '/render', 'POST', {
            ids: list,
            quality,
            confirm: true,
          }),
        'Render je u redu.',
      )
  }
  return (
    <>
      <section className="panel">
        <h2>Red za renderovanje</h2>
        {p.clip.length === 0 && <p>Prvo napravite isječak u video editoru.</p>}
        {p.clip.map((v: any) => (
          <label className="row" key={v.id}>
            <input
              type="checkbox"
              checked={ids.includes(v.id)}
              onChange={(e) =>
                select(
                  e.target.checked
                    ? [...ids, v.id]
                    : ids.filter((id) => id !== v.id),
                )
              }
            />
            {v.title} · {(v.end - v.start).toFixed(2)} s
          </label>
        ))}
        <div className="row">
          <label>
            Predložak
            <select value={preset} onChange={(e) => template(e.target.value)}>
              <option value="">Odaberite</option>
              {p.preset.map((v: any) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={!ids.length || !preset}
            onClick={() =>
              act(() =>
                api(root(p) + '/presets/' + preset + '/apply', 'POST', { ids }),
              )
            }
          >
            Primijeni na odabrane
          </button>
          <label>
            Kvalitet
            <select
              value={quality}
              onChange={(e) => qualitySet(e.target.value)}
            >
              <option value="preview">Preview</option>
              <option value="standard">Standard</option>
              <option value="high">Visoki</option>
            </select>
          </label>
          <button
            className="primary"
            disabled={!ids.length}
            onClick={() => batch(ids)}
          >
            Generiši odabrane
          </button>
        </div>
      </section>
      <Jobs pid={p.id} report={report} />
      <div className="cards">
        {[...p.export].reverse().map((v: any) => {
          let url = '/api' + root(p) + '/exports/' + v.id
          return (
            <article className="card" key={v.id}>
              <h3>{v.title}</h3>
              <small>
                {v.kind === 'preview' ? 'Testni preview' : 'Finalni MP4'} ·{' '}
                {v.meta.width} × {v.meta.height} · {v.meta.duration.toFixed(2)}{' '}
                s
              </small>
              <video className="source" controls preload="metadata" src={url} />
              <p>Renderovanje · {v.elapsed.toFixed(1)} s</p>
              <small style={{ overflowWrap: 'anywhere' }}>{v.path}</small>
              <div className="row">
                <a download href={url + '?download=true'}>
                  Preuzmi MP4
                </a>
                <a download href={url + '?srt=true&download=true'}>
                  Preuzmi SRT
                </a>
                <button
                  onClick={() =>
                    act(
                      () =>
                        api(root(p) + '/exports/' + v.id + '/folder', 'POST'),
                      'Folder otvoren.',
                    )
                  }
                >
                  Otvori folder
                </button>
                <button onClick={() => batch([v.clip])}>Ponovi export</button>
                <button
                  onClick={() =>
                    act(
                      () =>
                        navigator.clipboard.writeText(
                          [
                            v.title,
                            v.social.youtube_description ||
                              v.social.description,
                          ]
                            .filter(Boolean)
                            .join('\n'),
                        ),
                      'Tekst kopiran.',
                    )
                  }
                >
                  Kopiraj naslov i opis
                </button>
              </div>
            </article>
          )
        })}
      </div>
    </>
  )
}
