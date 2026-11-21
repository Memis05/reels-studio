import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, RotateCcw, Square } from 'lucide-react'
import { api, useAction } from './api'
const labels: Record<string, string> = {
  proxy: 'Kopija za browser',
  queued: 'Čeka',
  running: 'U toku',
  error: 'Greška',
  done: 'Završeno',
  cancelled: 'Prekinuto',
  preview: 'Testni preview',
  render: 'Finalni MP4',
  analysis: 'AI prijedlozi dijelova',
  review: 'AI revizija titlova',
  download: 'Preuzimanje modela',
  transcribe: 'Transkripcija',
  compare: 'Poređenje modela',
}

function duration(j: any) {
  if (!j.started) return ''
  const s = Math.max(0, Math.round((j.ended || Date.now() / 1000) - j.started))
  return s >= 60 ? Math.floor(s / 60) + ' min ' + (s % 60) + ' s' : s + ' s'
}

function lastLine(log: string) {
  return (log || '').trim().split('\n').pop() || ''
}

export function Jobs({
  pid,
  report,
}: {
  pid?: string
  report: (s: string) => void
}) {
  const [, tick] = useState(0)
  const [rows, setRows] = useState<any[] | null>(null),
    [open, setOpen] = useState<string | null>(null),
    client = useQueryClient(),
    act = useAction(report)
  useEffect(() => {
    const stream = new EventSource('/api/events' + (pid ? '?pid=' + pid : '?all=true'))
    let previous = ''
    stream.onmessage = (e) => {
      const next = JSON.parse(e.data)
      setRows(next)
      const done = next
        .filter((j: any) => j.status === 'done')
        .map((j: any) => j.id)
        .join()
      if (done !== previous) {
        client.invalidateQueries()
        previous = done
      }
    }
    return () => stream.close()
  }, [pid, client])
  const active = !!rows?.some((j) => j.status === 'running')
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [active])
  if (!rows) return null
  if (!rows.length)
    return pid ? null : (
      <div className="set-group jobs">
        <p className="jobs-empty">Nema poslova.</p>
      </div>
    )
  return (
    <section className="jobs-section">
      {pid && <h2>Poslovi</h2>}
      <ul className="set-group jobs" aria-label="Poslovi">
        {rows.map((j) => {
          const progress = j.status === 'done' ? 1 : (j.progress ?? 0)
          const expanded = open === j.id
          const detail = lastLine(j.log)
          return (
            <li key={j.id} className={'job job-' + j.status}>
              <div className="job-main">
                <div className="job-text">
                  <strong>
                    {labels[j.kind] ?? j.kind}
                    {!pid && j.project_name && (
                      <span className="job-project"> · {j.project_name}</span>
                    )}
                  </strong>
                  <small>
                    <span className={'job-status s-' + j.status}>{labels[j.status]}</span>
                    {duration(j) && ' · ' + duration(j)}
                    {detail && ' · ' + detail}
                  </small>
                </div>
                <div className="job-actions">
                  {j.status === 'running' && (
                    <span className="job-pct">{Math.round(progress * 100)}%</span>
                  )}
                  {['queued', 'running'].includes(j.status) ? (
                    <button
                      aria-label="Prekini posao"
                      title="Prekini"
                      onClick={() =>
                        act(() => api('/jobs/' + j.id + '/cancel', 'POST'), 'Posao prekinut.')
                      }
                    >
                      <Square />
                    </button>
                  ) : (
                    ['error', 'cancelled'].includes(j.status) && (
                      <button
                        aria-label="Pokušaj ponovo"
                        title="Pokušaj ponovo"
                        onClick={() => {
                          if (
                            ['analysis', 'review'].includes(j.kind) &&
                            !confirm('Ponovo poslati tekst transkripta OpenAI servisu?')
                          )
                            return
                          act(
                            () => api('/jobs/' + j.id + '/retry?consent=true', 'POST'),
                            'Ponovni pokušaj je u redu.',
                          )
                        }}
                      >
                        <RotateCcw />
                      </button>
                    )
                  )}
                  {j.log && (
                    <button
                      aria-label="Detalji posla"
                      aria-expanded={expanded}
                      title="Detalji"
                      onClick={() => setOpen(expanded ? null : j.id)}
                    >
                      <ChevronDown className={expanded ? 'flip' : undefined} />
                    </button>
                  )}
                </div>
              </div>
              <div
                className="job-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
              >
                <i style={{ width: progress * 100 + '%' }} />
              </div>
              {expanded && <pre className="job-log">{j.log.trim()}</pre>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
