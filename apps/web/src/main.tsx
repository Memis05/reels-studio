import { Player } from './player'
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import {
  AudioLines,
  Upload,
  MonitorPlay,
  Captions,
  PanelLeft,
} from 'lucide-react'
import { api, useAction, root, source, clock } from './api'
import { DialogRequest, LibraryDialog, useLibrary } from './library'
import { Sidebar } from './sidebar'
import { Home } from './home'
import { Workspace } from './workspace'
import './style.css'
import './home.css'

function App() {
  const [pid, setPid] = useState(location.hash.slice(1)),
    [page, go] = useState('Projekti'),
    [notice, report] = useState(''),
    [busy, setBusy] = useState(false),
    [dialog, ask] = useState<DialogRequest | null>(null),
    [hidden, setHidden] = useState(() => {
      try {
        return localStorage.getItem('sidebar-hidden') === '1'
      } catch {
        return false
      }
    })
  const searchRef = React.useRef<HTMLInputElement>(null)
  const client = useQueryClient()
  const { projects, folders } = useLibrary()
  const detail = useQuery({
    queryKey: ['project', pid],
    queryFn: () => api('/projects/' + pid),
    enabled: !!pid,
  })
  const p = detail.data,
    act = useAction(report)
  const pendingTab = React.useRef('')
  function hide(value: boolean) {
    setHidden(value)
    try {
      localStorage.setItem('sidebar-hidden', value ? '1' : '0')
    } catch {}
  }
  function open(id: string, tab = 'Projekti') {
    pendingTab.current = tab
    location.hash = id
    setPid(id)
    go(tab)
    report('')
  }
  const home = () => open('')
  function search() {
    if (pid || page !== 'Projekti') home()
    requestAnimationFrame(() => searchRef.current?.focus())
  }
  React.useEffect(() => {
    if (!pid) return
    api('/projects/' + pid + '/opened', 'POST')
      .then(() => client.invalidateQueries({ queryKey: ['projects'] }))
      .catch(() => {})
  }, [pid])
  React.useEffect(() => {
    const f = () => {
      setPid(location.hash.slice(1))
      go(pendingTab.current || 'Projekti')
      pendingTab.current = ''
    }
    const keys = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault()
        search()
      } else if (e.key.toLowerCase() === 'b') {
        e.preventDefault()
        setHidden((v) => {
          try {
            localStorage.setItem('sidebar-hidden', v ? '0' : '1')
          } catch {}
          return !v
        })
      }
    }
    window.addEventListener('hashchange', f)
    window.addEventListener('keydown', keys)
    return () => {
      window.removeEventListener('hashchange', f)
      window.removeEventListener('keydown', keys)
    }
  })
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
  React.useEffect(() => {
    if (!notice || notice.startsWith('Error')) return
    const t = setTimeout(() => report(''), 4500)
    return () => clearTimeout(t)
  }, [notice])
  const isHome = page === 'Projekti' && !pid
  return (
    <div
      className={
        'shell' +
        (page === 'Caption Studio' ? ' studio' : '') +
        (hidden ? ' sb-hidden' : '')
      }
    >
      {!hidden && (
        <Sidebar
          projects={projects.data ?? []}
          folders={folders.data ?? []}
          pid={pid}
          page={page}
          current={p}
          go={(label) => {
            go(label)
            report('')
          }}
          open={open}
          home={home}
          search={search}
          hide={() => hide(true)}
          ask={ask}
          act={act}
        />
      )}
      <main className={isHome ? 'is-home' : undefined}>
        {hidden && (
          <button
            className="sb-show"
            aria-label="Prikaži bočnu traku"
            title="Prikaži bočnu traku (Ctrl+B)"
            onClick={() => hide(false)}
          >
            <PanelLeft />
          </button>
        )}
        <span className="local-badge" title="Sve se obrađuje lokalno na ovom računaru">
          <i /> Lokalni studio
        </span>
        {page !== 'Caption Studio' && !isHome && (
          <header>
            <div>
              <small>{pid && p ? p.name : 'Radni prostor'}</small>
              <h1>{page === 'Projekti' && p ? 'Pregled projekta' : page}</h1>
            </div>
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
        {(projects.error || detail.error) && (
          <p role="alert">{String(projects.error || detail.error)}</p>
        )}
        {isHome && (
          <Home
            projects={projects.data ?? []}
            folders={folders.data ?? []}
            loading={projects.isLoading}
            open={open}
            ask={ask}
            act={act}
            report={report}
            searchRef={searchRef}
          />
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
      <LibraryDialog request={dialog} close={() => ask(null)} />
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
