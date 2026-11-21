import React from 'react'
import {
  AudioLines,
  Captions,
  ChevronRight,
  Clapperboard,
  Film,
  Folder,
  FolderOpen,
  FolderPlus,
  Home,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  ArrowLeft,
  SpellCheck,
  UserRound,
  Bot,
  Cpu,
  HardDrive,
  ListChecks,
} from 'lucide-react'
import { api, source } from './api'
import {
  ago,
  DialogRequest,
  FolderItem,
  Menu,
  Project,
  projectMenu,
  recency,
} from './library'

/** The five workflow steps, in order, plus the advanced word-level Caption Studio. */
export const modules = [
  ['Transkripcija', 'Titlovi', AudioLines, 1],
  ['Revizija', 'Revizija titlova', SpellCheck, 2],
  ['AI prijedlozi', 'Transkript i prijedlozi', Sparkles, 3],
  ['Video editor', 'Reels editor', SlidersHorizontal, 4],
  ['Exporti', 'Export i objava', Film, 5],
  ['Caption Studio', 'Caption Studio', Captions, 0],
] as const
export const pageTitle = (page: string) =>
  modules.find((m) => m[0] === page)?.[1] ?? page

export const settingsSections = [
  ['profil', 'Profil', UserRound],
  ['ai', 'AI nalog', Bot],
  ['modeli', 'Modeli', Cpu],
  ['sistem', 'Sistem', HardDrive],
  ['poslovi', 'Poslovi', ListChecks],
] as const

type Props = {
  projects: Project[]
  folders: FolderItem[]
  pid: string
  page: string
  current?: Project
  go: (page: string) => void
  open: (id: string, tab?: string) => void
  home: () => void
  search: () => void
  hide: () => void
  hidden: boolean
  section: string
  setSection: (s: string) => void
  ask: (r: DialogRequest) => void
  act: (action: () => Promise<unknown>, message?: string) => Promise<boolean>
}

export const startTab = (p: Project) =>
  !p.media ? 'Projekti' : p.status === 'done' ? 'Revizija' : 'Transkripcija'

export function Sidebar(props: Props) {
  const { projects, folders, pid, page, current, go, open, ask, act } = props
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('sidebar-folders') || '{}')
    } catch {
      return {}
    }
  })
  const toggle = (id: string) =>
    setExpanded((v) => {
      const next = { ...v, [id]: !v[id] }
      try {
        localStorage.setItem('sidebar-folders', JSON.stringify(next))
      } catch {}
      return next
    })
  const sorted = [...projects].sort((a, b) => recency(b) - recency(a))
  const ctx = {
    ask,
    act,
    open: (id: string) => open(id, 'Projekti'),
    deleted: (id: string) => id === pid && props.home(),
  }
  const row = (p: Project) => (
    <li key={p.id} className={'sb-project' + (p.id === pid ? ' active' : '')}>
      <button
        className="sb-project-open"
        title={p.name}
        aria-current={p.id === pid ? 'true' : undefined}
        onClick={() => open(p.id, startTab(p))}
      >
        <span className="sb-thumb">
          {p.media?.thumb ? <img src={source(p) + '?thumbnail=true'} alt="" /> : <Film />}
        </span>
        <span className="sb-project-text">
          <span>{p.name}</span>
          <small>{ago(recency(p))}</small>
        </span>
      </button>
      <Menu
        className="sb-more"
        label={'Opcije projekta ' + p.name}
        items={projectMenu(p, folders, ctx)}
      >
        <MoreHorizontal />
      </Menu>
    </li>
  )
  if (page === 'Postavke')
    return (
      <aside className="sb" aria-label="Postavke" inert={props.hidden}>
        <div className="sb-inner sb-settings">
          <div className="sb-top">
            <button
              className="sb-icon"
              aria-label="Nazad na početnu"
              title="Nazad na početnu"
              onClick={props.home}
            >
              <ArrowLeft />
            </button>
            <strong className="sb-title">Postavke</strong>
            <button
              className="sb-icon"
              aria-label="Sakrij bočnu traku"
              title="Sakrij bočnu traku (Ctrl+B)"
              onClick={props.hide}
            >
              <PanelLeft />
            </button>
          </div>
          <nav className="sb-nav" aria-label="Sekcije postavki">
            {settingsSections.map(([id, label, Icon]) => (
              <button
                key={id}
                aria-current={props.section === id ? 'page' : undefined}
                onClick={() => props.setSection(id)}
              >
                <Icon /> {label}
              </button>
            ))}
          </nav>
          <button className="sb-back" onClick={props.home}>
            Nazad na početnu
          </button>
        </div>
      </aside>
    )
  return (
    <aside className="sb" aria-label="Bočna navigacija" inert={props.hidden}>
      <div className="sb-inner">
      <div className="sb-top">
        <span className="sb-logo" title="Reels Studio AI">
          <Clapperboard />
        </span>
        <button
          className="sb-icon"
          aria-label="Sakrij bočnu traku"
          title="Sakrij bočnu traku (Ctrl+B)"
          onClick={props.hide}
        >
          <PanelLeft />
        </button>
      </div>
      <nav className="sb-nav" aria-label="Glavna navigacija">
        <button
          aria-current={page === 'Projekti' && !pid ? 'page' : undefined}
          onClick={props.home}
        >
          <Home /> Početna
        </button>
        <button onClick={props.search}>
          <Search /> Pretraga
          <kbd>Ctrl K</kbd>
        </button>
        <button
          aria-current={page === 'Postavke' ? 'page' : undefined}
          onClick={() => go('Postavke')}
        >
          <Settings2 /> Postavke
        </button>
      </nav>
      {current && (
        <nav className="sb-nav sb-modules" aria-label="Moduli projekta">
          <button
            className="sb-current"
            aria-current={page === 'Projekti' ? 'page' : undefined}
            onClick={() => go('Projekti')}
            title="Pregled projekta"
          >
            <FolderOpen /> <span>{current.name}</span>
          </button>
          {modules.map(([key, label, Icon, step]) => (
            <button
              key={key}
              className={'sb-sub' + (step ? '' : ' sb-extra')}
              aria-current={page === key ? 'page' : undefined}
              disabled={!current.media}
              onClick={() => go(key)}
            >
              {step ? <span className="sb-step">{step}</span> : <Icon />} {label}
            </button>
          ))}
        </nav>
      )}
      <hr />
      <div className="sb-scroll">
        <button
          className="sb-row"
          onClick={() =>
            ask({
              title: 'Novi folder',
              label: 'Naziv foldera',
              confirm: 'Kreiraj',
              run: (name) =>
                act(async () => {
                  const f = await api<FolderItem>('/folders', 'POST', { name })
                  toggle(f.id)
                }, 'Folder je kreiran.'),
            })
          }
        >
          <FolderPlus /> Novi folder
        </button>
        <ul className="sb-list" aria-label="Folderi">
          {folders.map((f) => {
            const inside = sorted.filter((p) => p.folder === f.id)
            const isOpen = !!expanded[f.id]
            return (
              <li key={f.id} className="sb-folder">
                <div className="sb-project">
                  <button
                    className="sb-project-open"
                    aria-expanded={isOpen}
                    onClick={() => toggle(f.id)}
                  >
                    <ChevronRight className={'sb-chev' + (isOpen ? ' open' : '')} />
                    {isOpen ? <FolderOpen /> : <Folder />}
                    <span className="sb-project-text">
                      <span>{f.name}</span>
                    </span>
                    <small className="sb-count">{inside.length}</small>
                  </button>
                  <Menu
                    className="sb-more"
                    label={'Opcije foldera ' + f.name}
                    items={[
                      {
                        label: 'Preimenuj folder',
                        icon: <Pencil />,
                        onSelect: () =>
                          ask({
                            title: 'Preimenuj folder',
                            label: 'Naziv foldera',
                            value: f.name,
                            confirm: 'Sačuvaj',
                            run: (name) =>
                              act(
                                () => api('/folders/' + f.id, 'PATCH', { name }),
                                'Folder je preimenovan.',
                              ),
                          }),
                      },
                      'separator',
                      {
                        label: 'Obriši folder',
                        icon: <Trash2 />,
                        danger: true,
                        onSelect: () =>
                          ask({
                            title: 'Obrisati folder?',
                            description:
                              'Projekti iz foldera neće biti obrisani, samo vraćeni u listu projekata.',
                            confirm: 'Obriši folder',
                            danger: true,
                            run: () =>
                              act(() => api('/folders/' + f.id, 'DELETE'), 'Folder je obrisan.'),
                          }),
                      },
                    ]}
                  >
                    <MoreHorizontal />
                  </Menu>
                </div>
                {isOpen && (
                  <ul className="sb-list sb-nested">
                    {inside.length ? inside.map(row) : <li className="sb-empty">Prazan folder</li>}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
        <ul className="sb-list" aria-label="Nedavni projekti">
          {sorted.filter((p) => !p.folder).map(row)}
        </ul>
      </div>
      <div className="sb-foot">
        <span className="sb-team">
          <i aria-hidden="true">R</i> Lokalni studio
        </span>
        <span className="sb-online" title="Sve se obrađuje lokalno na ovom računaru" />
      </div>
      </div>
    </aside>
  )
}
