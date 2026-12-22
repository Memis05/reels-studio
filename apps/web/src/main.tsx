import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { Upload, PanelLeft, ArrowLeft } from 'lucide-react'
import { api, useAction, root } from './api'
import { DialogRequest, LibraryDialog, useLibrary } from './library'
import { Sidebar } from './sidebar'
import { Settings } from './settings'
import { Home } from './home'
import { Studio } from './studio'
import './style.css'
import './home.css'
import '@fontsource/outfit/300.css'
import '@fontsource/outfit/400.css'
import { desktop, recoveryKey } from './desktop'
import { Titlebar } from './titlebar'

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
    gcTime: 0,
    queryFn: () => api('/projects/' + pid),
    enabled: !!pid,
  })
  const p = detail.data,
    act = useAction(report)
  const pendingTab = React.useRef('')
  React.useEffect(()=>{
    if(!desktop)return
    try{
      const snapshot=localStorage.getItem(recoveryKey)
      if(!snapshot)return
      const draft=JSON.parse(snapshot)
      ask({title:'Oporavak projekta',description:'Pronađene su nesačuvane izmjene. Vratite ih ili odbacite kopiju za oporavak.',confirm:'Vrati izmjene',cancel:'Odbaci kopiju',dismiss:()=>{
        localStorage.removeItem(recoveryKey)
        desktop?.snapshot(null).catch(e=>report(String(e)))
      },run:async()=>open(draft.pid)})
    }catch{report('Kopija za oporavak nije čitljiva.')}
  },[])
  React.useEffect(()=>desktop?.subscribe(command=>{
    if(command==='settings'||command==='open'){
      if(pid){report('Prvo se vratite na projekte.');return}
      go(command==='open'?'Projekti':'Postavke')
      if(command==='open')requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('input[type=file]')?.click())
    }else if(!pid&&(command==='save'||command==='copy'))report('Otvorite projekat za spremanje.')
  }))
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
    if(desktop&&pid&&localStorage.getItem(recoveryKey)){report('Prvo sačuvajte izmjene.');return}
    if (pid || page !== 'Projekti') home()
    requestAnimationFrame(() => searchRef.current?.focus())
  }
  React.useEffect(() => {
    if (!pid) return
    api('/projects/' + pid + '/opened', 'POST')
      .then(() => client.invalidateQueries({ queryKey: ['projects'] }))
      .catch(e => report(String(e)))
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
          root(p) + (p.missing ? '/relink' : '/media?name=' + encodeURIComponent(file.name)),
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
  const isProject = !!pid && !isSettings
  const toast = notice && (
    <div role="status" className="notice">
      {notice}
      <button onClick={() => report('')} aria-label="Zatvori obavijest">
        ×
      </button>
    </div>
  )
  if (isProject)
    return (
      <div className="project-shell">
        {toast}
        {detail.error && <p role="alert">{String(detail.error)}</p>}
        {p && p.media && !p.missing && <Studio key={p.id} p={p} report={report} go={home} />}
        {p && (!p.media||p.missing) && (
          <div className="project-empty">
            <button className="pe-back" onClick={home}>
              <ArrowLeft size={16} /> Projekti
            </button>
            <h1>{p.name}</h1>
            {p.missing && <p>Nedostaje original. Ponovo povežite snimak {p.media.name}.</p>}
            <label
              className="drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                upload(e.dataTransfer.files[0])
              }}
            >
              <Upload size={30} />
              <strong>{busy ? 'Učitavanje i analiza snimka…' : 'Učitajte ili dovucite snimak'}</strong>
              <small>MP4, MOV, MKV, WEBM, MP3, WAV, M4A</small>
              <input
                disabled={busy}
                type="file"
                accept=".mp4,.mov,.mkv,.webm,.mp3,.wav,.m4a"
                onChange={(e) => upload(e.target.files?.[0])}
              />
            </label>
          </div>
        )}
        {!p && !detail.error && <div className="project-loading">Učitavanje projekta…</div>}
        <LibraryDialog request={dialog} close={() => ask(null)} />
      </div>
    )
  return (
    <div className={'shell' + (hidden ? ' sb-hidden' : '')}>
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
        {toast}
        {projects.error && <p role="alert">{String(projects.error)}</p>}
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
        {isSettings && <Settings section={section} report={report} />}
      </main>
      <LibraryDialog request={dialog} close={() => ask(null)} />
    </div>
  )
}
async function mount(){
if(desktop){
  try{
    const draft=await desktop.recover()
    if(draft){
      // A renderer reload can race the final snapshot deletion. Never apply
      // a draft through the URL before an explicit restore decision.
      const saved=JSON.parse(draft)
      const project=await api('/projects/'+saved.pid)
      const rows=project.transcript.find((t:any)=>t.id==='edited')?.segments||[]
      const clip=project.clip.find((c:any)=>c.id===saved.clip.id)
      const reel=saved.reel&&project.clip.find((c:any)=>c.id===saved.reel.id)
      const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
      if(same(rows,saved.rows)&&same(clip,saved.clip)&&same(reel,saved.reel)){
        await desktop.snapshot(null)
        localStorage.removeItem(recoveryKey)
      }else{
        history.replaceState(null,'',location.pathname)
        localStorage.setItem(recoveryKey,draft)
      }
    }else localStorage.removeItem(recoveryKey)
  }catch{alert('Kopija za oporavak nije dostupna. Provjerite slobodan prostor.')}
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
    <Titlebar />
    <App />
  </QueryClientProvider>,
)
}
void mount()
