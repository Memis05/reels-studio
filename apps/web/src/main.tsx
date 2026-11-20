import { Button } from './components/ui/button'
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
  EmptyMedia,
} from './components/ui/empty'
import { Player } from './player'
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query'
import {
  Clapperboard,
  Folder,
  AudioLines,
  Sparkles,
  SlidersHorizontal,
  Film,
  Settings2,
  Plus,
  Upload,
  Trash2,
  MonitorPlay,
  Captions,
} from 'lucide-react'
import { api, useAction, root, source, clock } from './api'
import { Workspace } from './workspace'
import './style.css'

const pages = [
  ['Projekti', Folder],
  ['Caption Studio', Captions],
  ['Transkripcija', AudioLines],
  ['AI prijedlozi', Sparkles],
  ['Video editor', SlidersHorizontal],
  ['Exporti', Film],
  ['Postavke', Settings2],
] as const
function App() {
  const [pid, setPid] = useState(location.hash.slice(1)),
    [page, go] = useState('Projekti'),
    [notice, report] = useState(''),
    [name, setName] = useState(''),
    [creating, setCreating] = useState(false),
    [busy, setBusy] = useState(false)
  const stateText: Record<string, string> = {
    queued: 'Čeka',
    running: 'Transkripcija u toku',
    done: 'Transkribovano',
    error: 'Greška',
    cancelled: 'Prekinuto',
  }
  const list = useQuery({
    queryKey: ['projects'],
    queryFn: () => api<any[]>('/projects'),
  })
  const detail = useQuery({
    queryKey: ['project', pid],
    queryFn: () => api('/projects/' + pid),
    enabled: !!pid,
  })
  const p = detail.data,
    act = useAction(report)
  const pendingTab = React.useRef('')
  function open(id: string, tab = 'Projekti') {
    pendingTab.current = tab
    location.hash = id
    setPid(id)
    go(tab)
    report('')
  }
  React.useEffect(() => {
    const f = () => {
      setPid(location.hash.slice(1))
      go(pendingTab.current || 'Projekti')
      pendingTab.current = ''
    }
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  async function upload(file?: File) {
    if (!file || busy) return
    setBusy(true)
    await act(
      () =>
        api(
          root(p) + '/media?name=' + encodeURIComponent(file.name),
          'PUT',
          file,
          true,
        ),
      'Snimak je učitan.',
    )
    setBusy(false)
  }
  return (
    <div className={'shell' + (page === 'Caption Studio' ? ' studio' : '')}>
      <aside>
        <div className="brand">
          <Clapperboard />
          <span>
            Reels Studio <b>AI</b>
          </span>
        </div>
        <nav>
          {pages.map(([label, Icon]) => (
            <button
              key={label}
              aria-current={page === label ? 'page' : undefined}
              disabled={!pid && !['Projekti', 'Postavke'].includes(label)}
              onClick={() => {
                go(label)
                report('')
                if (label === 'Projekti') open('')
              }}
            >
              <Icon size={19} />
              {label}
            </button>
          ))}
        </nav>
        <div className="local">
          <i />
          Lokalni studio
        </div>
      </aside>
      <main>
        {page !== 'Caption Studio' && (
        <header>
          <div>
            <small>{pid && p ? p.name : 'Radni prostor'}</small>
            <h1>{page === 'Projekti' && p ? 'Pregled projekta' : page}</h1>
          </div>
          {page === 'Projekti' && !pid && (
            <Button
              className="primary"
              size="lg"
              onClick={() => setCreating(true)}
            >
              <Plus data-icon="inline-start" /> Novi projekat
            </Button>
          )}
        </header>
        )}
        {notice && (
          <div role="status" className="notice">
            {notice}
            <button onClick={() => report('')} aria-label="Zatvori obavijest">
              ×
            </button>
          </div>
        )}
        {(list.error || detail.error) && (
          <p role="alert">{String(list.error || detail.error)}</p>
        )}
        {creating && (
          <form
            className="panel inline"
            onSubmit={async (e) => {
              e.preventDefault()
              if (
                await act(async () => {
                  let v = await api('/projects', 'POST', { name })
                  open(v.id)
                  setName('')
                  setCreating(false)
                }, 'Projekat je kreiran.')
              )
                return
            }}
          >
            <label>
              Naziv projekta
              <input
                autoFocus
                required
                maxLength={150}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button className="primary">Kreiraj</button>
            <button type="button" onClick={() => setCreating(false)}>
              Odustani
            </button>
          </form>
        )}
        {page === 'Projekti' && !pid && (
          <>
            {list.isLoading ? (
              <p>Učitavanje projekata…</p>
            ) : list.data?.length ? (
              <div className="cards">
                {list.data.map((v) => (
                  <article className="card" key={v.id}>
                    <button className="project" onClick={() => open(v.id, v.media ? 'Caption Studio' : 'Projekti')}>
                      {v.media ? (
                        <img src={source(v) + '?thumbnail=true'} />
                      ) : (
                        <div className="placeholder">
                          <Film />
                        </div>
                      )}
                      <strong>{v.name}</strong>
                      <small>
                        {v.media
                          ? [
                              clock(v.media.duration),
                              v.media.width
                                ? v.media.width + ' × ' + v.media.height
                                : 'Audio',
                              v.model,
                              stateText[v.status],
                              v.suggestions + ' prijedloga',
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : 'Čeka snimak'}
                      </small>
                    </button>
                    <button
                      aria-label={'Obriši ' + v.name}
                      onClick={() =>
                        confirm(
                          'Trajno obrisati projekat i njegove lokalne datoteke?',
                        ) &&
                        act(() => api(root(v), 'DELETE'), 'Projekat obrisan.')
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </article>
                ))}
              </div>
            ) : (
              <Empty className="empty">
                <EmptyHeader>
                  <EmptyMedia className="frame">
                    <Clapperboard size={56} />
                  </EmptyMedia>
                  <EmptyTitle>Vaš prvi projekat</EmptyTitle>
                  <EmptyDescription>
                    Kreirajte projekat, učitajte snimak i započnite montažu.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button
                    className="primary"
                    size="lg"
                    onClick={() => setCreating(true)}
                  >
                    <Plus data-icon="inline-start" /> Kreiraj projekat
                  </Button>
                </EmptyContent>
              </Empty>
            )}
          </>
        )}
        {page === 'Projekti' && p && (
          <section className="panel">
            <h2>{p.name}</h2>
            {p.media ? (
              <>
                <Player
                  project={p}
                  controls
                  preload="metadata"
                  src={source(p)}
                  className="source"
                />
                <p>
                  {p.media.name} · {clock(p.media.duration)} · {p.media.width} ×{' '}
                  {p.media.height} · {p.media.fps.toFixed(2)} fps ·{' '}
                  {[p.media.video, p.media.audio].filter(Boolean).join(' / ')}
                </p>
                <button className="primary" onClick={() => go('Caption Studio')}>
                  <Captions /> Otvori Caption Studio
                </button>{' '}
                <button onClick={() => go('Transkripcija')}>
                  <AudioLines /> Otvori transkripciju
                </button>{' '}
                <button onClick={() => go('Video editor')}>
                  <MonitorPlay /> Otvori editor
                </button>
              </>
            ) : (
              <label
                className="drop"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  upload(e.dataTransfer.files[0])
                }}
              >
                <Upload size={30} />
                <strong>
                  {busy
                    ? 'Učitavanje i analiza snimka…'
                    : 'Učitajte ili dovucite snimak'}
                </strong>
                <small>MP4, MOV, MKV, WEBM, MP3, WAV, M4A</small>
                <input
                  disabled={busy}
                  type="file"
                  accept=".mp4,.mov,.mkv,.webm,.mp3,.wav,.m4a"
                  onChange={(e) => upload(e.target.files?.[0])}
                />
              </label>
            )}
          </section>
        )}
        {page !== 'Projekti' && (
          <Workspace
            key={pid + page}
            page={page}
            p={p}
            report={report}
            go={go}
          />
        )}
      </main>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider
    client={
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, refetchOnWindowFocus: false },
        },
      })
    }
  >
    <App />
  </QueryClientProvider>,
)
