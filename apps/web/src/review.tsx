import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, CheckCheck, Sparkles, X } from 'lucide-react'
import { api, clock, root, useAction } from './api'
import { Jobs } from './jobs'
import { SubtitleEditor } from './speech'

type Part = { text: string; kind: 'same' | 'add' | 'del' }

/** Word-level diff (LCS) so the user sees exactly what the AI changed. */
export function diff(a: string, b: string): Part[] {
  const x = a.split(/\s+/).filter(Boolean),
    y = b.split(/\s+/).filter(Boolean)
  const t = Array.from({ length: x.length + 1 }, () =>
    new Array<number>(y.length + 1).fill(0),
  )
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      t[i][j] =
        x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
  const out: Part[] = []
  let i = 0,
    j = 0
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      out.push({ text: x[i++], kind: 'same' })
      j++
    } else if (j < y.length && (i >= x.length || t[i][j + 1] >= t[i + 1][j]))
      out.push({ text: y[j++], kind: 'add' })
    else out.push({ text: x[i++], kind: 'del' })
  }
  return out
}

export function Review({
  p,
  report,
}: {
  p: any
  report: (s: string) => void
}) {
  const act = useAction(report),
    [consent, setConsent] = useState(false),
    status = useQuery({ queryKey: ['codex'], queryFn: () => api('/codex') })
  const edited = p.transcript.find((d: any) => d.id === 'edited')
  const proposals: any[] = [...p.revision].sort((a, b) => a.start - b.start)
  const accept = (ids: string[]) =>
    act(
      () => api(root(p) + '/review/apply', 'POST', { ids }),
      ids.length > 1
        ? 'Prihvaćeno ' + ids.length + ' izmjena.'
        : 'Izmjena je prihvaćena.',
    )
  return (
    <>
      <section className="panel review-ai">
        <div className="review-head">
          <div>
            <h2>
              <Sparkles /> AI revizija titlova
            </h2>
            <p className="muted">
              Tekst titlova se šalje kroz vaš Codex CLI (ChatGPT prijava), pa
              revizija troši limit vaše pretplate. Ništa se ne mijenja dok
              izmjenu ne prihvatite.
            </p>
            <small>
              {status.data?.message ||
                String(status.error || 'Provjera Codex prijave…')}
            </small>
          </div>
        </div>
        <label className="row">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          Pristajem da se vremenski označen tekst titlova pošalje na reviziju.
        </label>
        <div className="row">
          <button
            className="primary"
            disabled={!consent || !edited || !status.data?.logged_in}
            onClick={() =>
              act(
                () => api(root(p) + '/review', 'POST', { consent }),
                'Revizija je pokrenuta.',
              )
            }
          >
            <Sparkles /> Pošalji na reviziju
          </button>
          {!edited && <small>Prvo generišite titlove u koraku 1.</small>}
        </div>
      </section>
      {proposals.length > 0 && (
        <section className="panel">
          <div className="review-head">
            <h2>Predložene izmjene · {proposals.length}</h2>
            <div className="row">
              <button
                className="primary"
                onClick={() => accept(proposals.map((v) => v.id))}
              >
                <CheckCheck /> Prihvati sve
              </button>
              <button
                onClick={() =>
                  confirm('Odbaciti sve prijedloge?') &&
                  act(() => api(root(p) + '/review', 'DELETE'), 'Prijedlozi odbačeni.')
                }
              >
                <X /> Odbaci sve
              </button>
            </div>
          </div>
          <ul className="review-list">
            {proposals.map((v) => (
              <li key={v.id}>
                <div className="review-meta">
                  <span>#{v.segment}</span>
                  <span>
                    {clock(v.start)} – {clock(v.end)}
                  </span>
                </div>
                <p className="review-diff">
                  {diff(v.original, v.proposed).map((d, i) => (
                    <span key={i} className={'d-' + d.kind}>
                      {d.text}{' '}
                    </span>
                  ))}
                </p>
                {v.reason && <small>{v.reason}</small>}
                <div className="row">
                  <button className="primary" onClick={() => accept([v.id])}>
                    <Check /> Prihvati
                  </button>
                  <button
                    onClick={() =>
                      act(
                        () => api(root(p) + '/review/' + v.id, 'DELETE'),
                        'Izmjena je odbačena.',
                      )
                    }
                  >
                    <X /> Odbaci
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <SubtitleEditor key={JSON.stringify(p.transcript)} p={p} report={report} />
      <Jobs pid={p.id} report={report} />
    </>
  )
}
