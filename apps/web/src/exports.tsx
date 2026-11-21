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
              </div>
              {v.kind !== 'preview' && <Publish v={v} act={act} />}
            </article>
          )
        })}
      </div>
    </>
  )
}

const platforms = [
  {
    id: 'instagram',
    name: 'Instagram Reels',
    upload: 'https://business.facebook.com/latest/reels_composer',
    text: (s: any, title: string) => [s.instagram_description || s.description || title],
  },
  {
    id: 'facebook',
    name: 'Facebook Reels',
    upload: 'https://business.facebook.com/latest/reels_composer',
    text: (s: any, title: string) => [title, s.description],
  },
  {
    id: 'youtube',
    name: 'YouTube Shorts',
    upload: 'https://www.youtube.com/upload',
    text: (s: any, title: string) => [s.youtube_title || title, s.youtube_description || s.description],
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    upload: 'https://www.tiktok.com/upload',
    text: (s: any, title: string) => [s.tiktok_description || s.description || title],
  },
]

function Publish({ v, act }: { v: any; act: (f: () => Promise<unknown>, m?: string) => Promise<boolean> }) {
  const social = v.social || {}
  const tags = (social.hashtags || [])
    .map((t: string) => (t.startsWith('#') ? t : '#' + t))
    .join(' ')
  return (
    <details className="publish">
      <summary>Objava na mrežama</summary>
      <p className="muted">
        Preuzmite MP4, otvorite stranicu za objavu i zalijepite pripremljeni
        tekst. Direktna objava iz aplikacije zahtijeva poslovne API pristupe
        platformi (vidi docs/workflow.md).
      </p>
      {platforms.map((pl) => {
        const text = [...pl.text(social, v.title), tags].filter(Boolean).join('\n\n')
        return (
          <div key={pl.id} className="publish-row">
            <strong>{pl.name}</strong>
            <pre>{text}</pre>
            <div className="row">
              <button
                onClick={() =>
                  act(() => navigator.clipboard.writeText(text), 'Tekst za ' + pl.name + ' kopiran.')
                }
              >
                Kopiraj tekst
              </button>
              <a className="button" href={pl.upload} target="_blank" rel="noreferrer">
                Otvori objavu
              </a>
            </div>
          </div>
        )
      })}
    </details>
  )
}
