import React from 'react'
import {
  ArrowRight,
  ChevronsUpDown,
  Film,
  Folder,
  MoreHorizontal,
  Paperclip,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { api, clock, root, source } from './api'
import {
  ago,
  DialogRequest,
  FolderItem,
  Menu,
  Project,
  projectMenu,
  recency,
} from './library'
import { startTab } from './sidebar'

const ACCEPT = '.mp4,.mov,.mkv,.webm,.mp3,.wav,.m4a'
const starts = [
  ['Transkripcija', '1 · Titlovi cijelog snimka'],
  ['Caption Studio', 'Caption Studio (napredno)'],
  ['Projekti', 'Pregled projekta'],
] as const
const states: Record<string, string> = {
  queued: 'Čeka obradu',
  running: 'Transkripcija u toku',
  done: 'Transkribovano',
  error: 'Greška',
  cancelled: 'Prekinuto',
}
const filters = [
  ['all', 'Svi'],
  ['recent', 'Nedavno otvoreni'],
  ['done', 'Transkribovani'],
  ['media', 'Sa snimkom'],
  ['empty', 'Čekaju snimak'],
] as const
type Filter = (typeof filters)[number][0]

const size = (b: number) =>
  b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : (b / 1e6).toFixed(1) + ' MB'

type Props = {
  projects: Project[]
  folders: FolderItem[]
  loading: boolean
  open: (id: string, tab?: string) => void
  ask: (r: DialogRequest) => void
  act: (action: () => Promise<unknown>, message?: string) => Promise<boolean>
  report: (s: string) => void
  searchRef: React.RefObject<HTMLInputElement | null>
}

export function Home(props: Props) {
  const { projects, folders, open, ask, act } = props
  const [file, setFile] = React.useState<File | null>(null)
  const [name, setName] = React.useState('')
  const [folder, setFolder] = React.useState('')
  const [start, setStart] = React.useState<string>(() => {
    try {
      return localStorage.getItem('home-start') || 'Transkripcija'
    } catch {
      return 'Transkripcija'
    }
  })
  const [busy, setBusy] = React.useState('')
  const [drag, setDrag] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const [filter, setFilter] = React.useState<Filter>('all')
  const [compact, setCompact] = React.useState(false)
  const sentinel = React.useRef<HTMLDivElement>(null)
  const picker = React.useRef<HTMLInputElement>(null)

  // The composer shrinks once its sentinel scrolls past the top and grows back
  // only well below that point. Shrinking makes the page shorter, which near the
  // bottom pulls the scroll position back; without this gap the two would toggle
  // each other on every frame.
  React.useEffect(() => {
    const el = sentinel.current
    const root = el?.closest('main')
    if (!el || !root) return
    let frame = 0
    let on = false
    const check = () => {
      frame = 0
      const d = el.getBoundingClientRect().top - root.getBoundingClientRect().top
      const next = on ? d < 150 : d < -10
      if (next !== on) setCompact((on = next))
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check)
    }
    check()
    root.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      root.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [])

  function choose(f?: File | null) {
    if (!f) return
    const ext = f.name.slice(f.name.lastIndexOf('.')).toLowerCase()
    if (!ACCEPT.split(',').includes(ext))
      return props.report('Nepodržan format snimka: ' + (ext || f.name))
    setFile(f)
  }

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    const title = name.trim() || file?.name.replace(/\.[^.]+$/, '') || ''
    if (!title) return
    let pid = ''
    setBusy('Kreiranje projekta…')
    const ok = await act(async () => {
      const p = await api<Project>('/projects', 'POST', { name: title.slice(0, 150) })
      pid = p.id
      if (folder) await api(root(p), 'PATCH', { folder, move: true })
      if (file) {
        setBusy('Učitavanje i analiza snimka…')
        await api(root(p) + '/media?name=' + encodeURIComponent(file.name), 'PUT', file, true)
      }
    }, file ? 'Projekat je kreiran i snimak je učitan.' : 'Projekat je kreiran.')
    setBusy('')
    if (pid) {
      setFile(null)
      setName('')
      open(pid, ok && file ? start : 'Projekti')
    }
  }

  const q = query.trim().toLocaleLowerCase('bs')
  const visible = projects
    .filter((p) => !q || p.name.toLocaleLowerCase('bs').includes(q))
    .filter((p) =>
      filter === 'recent'
        ? p.opened
        : filter === 'done'
          ? p.status === 'done'
          : filter === 'media'
            ? p.media
            : filter === 'empty'
              ? !p.media
              : true,
    )
    .sort((a, b) =>
      filter === 'recent' ? recency(b) - recency(a) : b.created - a.created,
    )
  const ctx = { ask, act, open: (id: string) => open(id, 'Projekti'), deleted: () => {} }
  const canCreate = !busy && !!(name.trim() || file)
  const folderName = folders.find((f) => f.id === folder)?.name

  return (
    <div className="home">
      <div className="home-hero" aria-hidden="true" />
      <div className="home-inner">
        <div className="home-head">
          <div>
            <h1>Dobrodošli u Reels Studio</h1>
            <p>Uvezite snimak i odaberite gdje želite početi uređivanje</p>
          </div>
          <label className="pill-select" title="Gdje se projekat otvara nakon kreiranja">
            <select
              aria-label="Početni modul"
              value={start}
              onChange={(e) => {
                setStart(e.target.value)
                try {
                  localStorage.setItem('home-start', e.target.value)
                } catch {}
              }}
            >
              {starts.map(([v, hint]) => (
                <option key={v} value={v} title={hint}>
                  {v === 'Projekti' ? 'Pregled' : v}
                </option>
              ))}
            </select>
            <ChevronsUpDown aria-hidden="true" />
          </label>
        </div>

        <div ref={sentinel} className="home-sentinel" />
        <form className={'composer' + (compact ? ' compact' : '')} onSubmit={create}>
          <div
            className={'composer-drop' + (drag ? ' drag' : '') + (file ? ' has-file' : '')}
            onDragOver={(e) => {
              e.preventDefault()
              setDrag(true)
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDrag(false)
              choose(e.dataTransfer.files[0])
            }}
          >
            {file ? (
              <div className="composer-file">
                <span className="composer-file-icon">
                  <Film />
                </span>
                <span>
                  <strong>{file.name}</strong>
                  <small>{size(file.size)}</small>
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Ukloni snimak"
                  disabled={!!busy}
                  onClick={() => setFile(null)}
                >
                  <X />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="composer-add"
                onClick={() => picker.current?.click()}
              >
                <span className="stack" aria-hidden="true">
                  <i />
                  <i>
                    <Plus />
                  </i>
                </span>
                <strong>Dodaj snimak</strong>
                <small>(video ili audio: MP4, MOV, MKV, WEBM, MP3, WAV, M4A)</small>
              </button>
            )}
            <input
              ref={picker}
              hidden
              type="file"
              aria-label="Snimak za novi projekat"
              accept={ACCEPT}
              onChange={(e) => {
                choose(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>
          <label className="sr-only" htmlFor="composer-name">
            Naziv projekta
          </label>
          <textarea
            id="composer-name"
            rows={1}
            maxLength={150}
            placeholder="Kako se zove vaš video? (naziv projekta)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <div className="composer-bar">
            <button
              type="button"
              className="icon-btn round"
              aria-label="Priloži snimak"
              title="Priloži snimak"
              onClick={() => picker.current?.click()}
            >
              <Paperclip />
            </button>
            <Menu
              className="chip"
              label={'Folder: ' + (folderName || 'bez foldera')}
              items={[
                {
                  label: 'Bez foldera',
                  icon: <Folder />,
                  checked: !folder,
                  onSelect: () => setFolder(''),
                },
                ...folders.map((f) => ({
                  label: f.name,
                  icon: <Folder />,
                  checked: folder === f.id,
                  onSelect: () => setFolder(f.id),
                })),
              ]}
            >
              <Folder /> {folderName || 'Dodaj u folder'}
            </Menu>
            <button className="create" disabled={!canCreate}>
              {busy || 'Kreiraj projekat'} {!busy && <ArrowRight />}
            </button>
          </div>
        </form>

        <div className="home-tools">
          <label className="home-search">
            <Search aria-hidden="true" />
            <span className="sr-only">Pretraži projekte</span>
            <input
              ref={props.searchRef}
              type="search"
              placeholder="Pretraži projekte"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="chips" role="group" aria-label="Filter projekata">
            {filters.map(([v, label]) => (
              <button
                key={v}
                type="button"
                className="chip"
                aria-pressed={filter === v}
                onClick={() => setFilter(v)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {props.loading ? (
          <div className="tiles" aria-busy="true">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="tile skeleton" />
            ))}
          </div>
        ) : visible.length ? (
          <ul className="tiles" aria-label="Svi projekti">
            {visible.map((p) => (
              <li key={p.id} className="tile">
                <button
                  className="tile-open"
                  onClick={() => open(p.id, startTab(p))}
                >
                  {p.media?.thumb ? (
                    <img src={source(p) + '?thumbnail=true'} alt="" loading="lazy" />
                  ) : (
                    <span className="tile-empty">
                      <Film />
                      Čeka snimak
                    </span>
                  )}
                  <span className="tile-text">
                    <strong>{p.name}</strong>
                    <small>
                      {[
                        p.media && clock(p.media.duration),
                        p.status && states[p.status],
                        ago(recency(p)),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                </button>
                <Menu className="tile-more" label={'Opcije projekta ' + p.name} items={projectMenu(p, folders, ctx)}>
                  <MoreHorizontal />
                </Menu>
              </li>
            ))}
          </ul>
        ) : (
          <div className="home-empty">
            <strong>{projects.length ? 'Nema rezultata' : 'Još nema projekata'}</strong>
            <span>
              {projects.length
                ? 'Promijenite pretragu ili filter.'
                : 'Dodajte snimak iznad i kreirajte prvi projekat.'}
            </span>
          </div>
        )}
      </div>
      <div className="home-foot" aria-hidden="true">
        <div className="home-pattern" />
      </div>
    </div>
  )
}
