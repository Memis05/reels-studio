import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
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
  analysis: 'AI analiza',
  review: 'AI revizija titlova',
  download: 'Preuzimanje modela',
  transcribe: 'Transkripcija',
  compare: 'Poređenje',
}
export function Jobs({
  pid,
  report,
}: {
  pid?: string
  report: (s: string) => void
}) {
  const [, tick] = useState(0)
  const [rows, setRows] = useState<any[]>([]),
    client = useQueryClient(),
    act = useAction(report)
  useEffect(() => {
    const stream = new EventSource('/api/events' + (pid ? '?pid=' + pid : ''))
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
  const active = rows.some((j) => j.status === 'running')
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [active])
  if (!rows.length) return null
  return (
    <section className="panel">
      <h2>Poslovi</h2>
      {rows.map((j) => (
        <details key={j.id}>
          <summary>
            {labels[j.kind]} · {labels[j.status]}{' '}
            {j.started
              ? ' · ' +
                Math.round((j.ended || Date.now() / 1000) - j.started) +
                ' s'
              : ''}
          </summary>
          {typeof j.progress === 'number' && (
            <progress value={j.progress} max={1} />
          )}
          <pre>{j.log}</pre>
          {['queued', 'running'].includes(j.status) ? (
            <button
              onClick={() =>
                act(
                  () => api('/jobs/' + j.id + '/cancel', 'POST'),
                  'Posao prekinut.',
                )
              }
            >
              Prekini
            </button>
          ) : (
            ['error', 'cancelled'].includes(j.status) && (
              <button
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
                Pokušaj ponovo
              </button>
            )
          )}
        </details>
      ))}
    </section>
  )
}
