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
  Upload,
  Captions,
  PanelLeft,
} from 'lucide-react'
import { api, useAction, root, source, clock } from './api'
import { DialogRequest, LibraryDialog, useLibrary } from './library'
import { Sidebar, modules, pageTitle } from './sidebar'
import { Settings } from './settings'
import { Home } from './home'
import { Workspace } from './workspace'
import './style.css'
import './home.css'

const stepHints: Record<number, string> = {
  1: 'Generišite titlove za cijeli snimak i pregledajte ih.',
  2: 'Uredite titlove ručno ili ih pošaljite na AI reviziju.',
  3: 'Preuzmite transkript i dobijte prijedloge dijelova i naslova.',
  4: 'Isijecite reelse, podesite kadar, layere, intro i outro.',
  5: 'Renderujte finalni MP4 i pripremite objavu.',
}
function stepDone(p: any, step: number) {
  const edited = p.transcript?.some((d: any) => d.id === 'edited')
  return [
    false,
    edited,
    edited && !p.revision?.length && p.transcript.length > 0,
    p.suggestion?.length > 0 || p.clip?.length > 0,
    p.clip?.length > 0,
    p.export?.some((e: any) => e.kind === 'render'),
  ][step]
}

function App() {
  const [pid, setPid] = useState(location.hash.slice(1)),
    [page, go] = useState('Projekti'),
    [notice, report] = useState(''),
    [busy, setBusy] = useState(false),
    [dialog, ask] = useState<DialogRequest | null>(null),
    [section, setSection] = useState('profil'),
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
  const isSettings = page === 'Postavke'
  return (
    <div
      className={
        'shell' +
        (page === 'Caption Studio' ? ' studio' : '') +
        (hidden ? ' sb-hidden' : '')
      }
    >
      <Sidebar
          hidden={hidden}
          section={section}
          setSection={setSection}
          projects={projects.data ?? []}
          folders={folders.data ?? []}
          pid={pid}
          page={page}
          current={p}
          go={(label) => {
            if (label === 'Postavke') setSection('profil')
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
      <main className={isHome ? 'is-home' : isSettings ? 'is-settings' : undefined}>
        <button
            className="sb-show"
            tabIndex={hidden ? 0 : -1}
            aria-hidden={!hidden}
            aria-label="Prikaži bočnu traku"
            title="Prikaži bočnu traku (Ctrl+B)"
            onClick={() => hide(false)}
          >
            <PanelLeft />
          </button>
        <span className="local-badge" title="Sve se obrađuje lokalno na ovom računaru">
          <i /> Lokalni studio
        </span>
        {page !== 'Caption Studio' && !isHome && !isSettings && (
          <header>
            <div>
              <small>{pid && p ? p.name : 'Radni prostor'}</small>
              <h1>{page === 'Projekti' && p ? 'Pregled projekta' : pageTitle(page)}</h1>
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
                <ol className="steps" aria-label="Tok rada">
                  {modules
                    .filter((m) => m[3])
                    .map(([key, label, , step]) => {
                      const done = stepDone(p, step)
                      return (
                        <li key={key} className={done ? 'done' : undefined}>
                          <button onClick={() => go(key)}>
                            <span className="step-n">{done ? '✓' : step}</span>
                            <span>
                              <strong>{label}</strong>
                              <small>{stepHints[step]}</small>
                            </span>
                          </button>
                        </li>
                      )
                    })}
                </ol>
                <button onClick={() => go('Caption Studio')}>
                  <Captions /> Caption Studio (napredno)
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
        {isSettings && <Settings section={section} report={report} />}
        {page !== 'Projekti' && !isSettings && (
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
