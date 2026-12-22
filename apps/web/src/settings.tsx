import { EncoderSelect, useEncoder, useGpu } from './encoder'
import React, { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, useAction } from './api'
import { Jobs } from './jobs'
import { settingsSections } from './sidebar'
import { byEffort, effortNames, useCodexModels } from './aimodel'
import { CircleHelp } from 'lucide-react'
import {desktop, type UpdateState} from './desktop'
import { Loading, Spinner } from './components/ui/spinner'

function read(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) || fallback
  } catch {
    return fallback
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {}
}

function Info({ text }: { text: string }) {
  const id = React.useId()
  return (
    <span className="info">
      <button type="button" aria-label="Više informacija" aria-describedby={id}>
        <CircleHelp />
      </button>
      <span role="tooltip" id={id}>
        {text}
      </span>
    </span>
  )
}

function Row({
  label,
  hint,
  info,
  narrow,
  children,
}: {
  label: string
  hint?: React.ReactNode
  info?: string
  narrow?: boolean
  children?: React.ReactNode
}) {
  return (
    <div className={'set-row' + (narrow ? ' set-row-narrow' : '')}>
      <div>
        <strong className="set-label">
          {label}
          {info && <Info text={info} />}
        </strong>
        {hint && <small>{hint}</small>}
      </div>
      <div className="set-value">{children}</div>
    </div>
  )
}

export function Settings({
  section,
  report,
}: {
  section: string
  report: (s: string) => void
}) {
  const title =
    settingsSections.find(([id]) => id === section)?.[1] ?? 'Postavke'
  return (
    <div className="set-page">
      <h1>{title}</h1>
      {section === 'ai' ? (
        <AiAccount report={report} />
      ) : section === 'modeli' ? (
        <Models report={report} />
      ) : section === 'sistem' ? (
        <><SystemInfo /><DesktopOptions report={report}/></>
      ) : section === 'poslovi' ? (
        <Jobs report={report} />
      ) : (
        <Profile report={report} />
      )}
    </div>
  )
}

function Profile({ report }: { report: (s: string) => void }) {
  const [name, setName] = useState(() => read('profile-name', ''))
  const [language, setLanguage] = useState(() =>
    read('default-language', 'bs'),
  )
  const system = useQuery({ queryKey: ['system'], queryFn: () => api('/system') })
  return (
    <>
      <div className="set-group">
        <Row label="Ime prikaza">
          <input
            aria-label="Ime prikaza"
            value={name}
            placeholder="Vaše ime"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              write('profile-name', name.trim())
              report('Ime je sačuvano.')
            }}
          />
        </Row>
        <Row label="Izgled" hint="Studio trenutno koristi tamnu temu.">
          <div className="seg" role="group" aria-label="Izgled">
            <button disabled aria-pressed="true">Tamna</button>
          </div>
        </Row>
        <Row label="Zadani jezik transkripcije">
          <select
            aria-label="Zadani jezik transkripcije"
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value)
              write('default-language', e.target.value)
              report('Jezik je sačuvan.')
            }}
          >
            <option value="bs">Bosanski</option>
            <option value="hr">Hrvatski</option>
            <option value="sr">Srpski</option>
            <option value="en">Engleski</option>
            <option value="auto">Automatski</option>
          </select>
        </Row>
      </div>
      <div className="set-group">
        <Row
          label="Lokalna pohrana"
          hint="Projekti, mediji i baza ostaju na ovom računaru."
        >
          {system.data ? <code>{system.data.storage}</code> : <Spinner />}
        </Row>
      </div>
    </>
  )
}

function AiAccount({ report }: { report: (s: string) => void }) {
  const q = useQuery({ queryKey: ['codex'], queryFn: () => api('/codex') })
  const s = q.data
  const models = useCodexModels(),
    act = useAction(report),
    g = models.data?.settings,
    list = models.data?.models ?? []
  const loginState = useQuery({
    queryKey: ['codex-login'],
    queryFn: () => api('/codex/login'),
    refetchInterval: (query) => (query.state.data?.pending ? 2000 : false),
  })
  const pending = !!loginState.data?.pending
  // The login process can finish between status polls. Always check its final state.
  const wasPending = React.useRef(false)
  const refreshAccount = q.refetch
  React.useEffect(() => {
    const finished = wasPending.current && !pending
    wasPending.current = pending
    if (finished) void refreshAccount()
    if (!pending) return
    const t = setInterval(() => refreshAccount(), 2500)
    return () => clearInterval(t)
  }, [pending, refreshAccount])
  const current = list.find((m) => m.id === g?.codex_model)
  const efforts = [...(current?.efforts.length ? current.efforts : ['low', 'medium', 'high', 'xhigh'])].sort(byEffort)
  const save = (patch: Record<string, string | null>) =>
    act(
      () => api('/settings', 'PUT', { ...g, ...patch }),
      'Postavka je sačuvana.',
    )
  return (
    <>
      <div className="set-group">
        <Row
          label="Zadani AI model"
          info="Koristi se za sve projekte, osim ako projekat ima vlastiti izbor."
        >
          <select
            aria-label="Zadani AI model"
            value={g?.codex_model ?? ''}
            disabled={!g}
            onChange={(e) => {
              const id = e.target.value || null
              const m = list.find((x) => x.id === id)
              const effort =
                m && !m.efforts.includes(g!.codex_effort)
                  ? (m.default_effort ?? g!.codex_effort)
                  : g!.codex_effort
              save({ codex_model: id, codex_effort: effort })
            }}
          >
            <option value="">Zadani model Codexa</option>
            {list.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </Row>
        <Row
          label="Nivo razmišljanja"
          info="Viši nivo daje temeljitiju obradu, ali traje duže i troši više limita."
        >
          <select
            aria-label="Nivo razmišljanja"
            value={g?.codex_effort ?? 'high'}
            disabled={!g}
            onChange={(e) => save({ codex_effort: e.target.value })}
          >
            {efforts.map((v) => (
              <option key={v} value={v}>
                {effortNames[v] ?? v}
              </option>
            ))}
          </select>
        </Row>
        <div className="set-row set-row-wrap">
          <div>
            <strong>Dostupni modeli</strong>
            <ul className="tags" aria-label="Dostupni modeli">
              {list.length ? (
                list.map((m) => (
                  <li key={m.id} title={m.description}>
                    {m.name}
                  </li>
                ))
              ) : models.isFetching ? (
                [88, 64, 112, 76].map((w, i) => (
                  <li
                    key={i}
                    className="skeleton"
                    aria-hidden="true"
                    style={{ '--w': w + 'px' } as React.CSSProperties}
                  />
                ))
              ) : (
                <li className="muted">Nema dostupnih modela</li>
              )}
            </ul>
          </div>
          <div className="set-value set-fixed">
            <button
              onClick={() =>
                act(
                  () => api('/codex/models?refresh=true'),
                  'Lista modela je osvježena.',
                )
              }
            >
              Osvježi
            </button>
          </div>
        </div>
      </div>
      <div className="set-group">
        <Row label="Codex CLI">
          {s ? (
            <span className={'set-pill' + (s.installed ? ' ok' : '')}>
              {s.installed ? 'Instaliran' : 'Nije instaliran'}
            </span>
          ) : (
            <Spinner label="Provjera Codex CLI-ja" />
          )}
        </Row>
        <Row
          label="ChatGPT nalog"
          hint={
            pending
              ? 'Završite prijavu u otvorenom prozoru browsera.'
              : !s
                ? undefined
                : s.logged_in
                ? 'Prijavljeni ste.'
                : 'Niste prijavljeni.'
          }
        >
          <div className="set-actions">
            {s ? (
              <span className={'set-pill' + (s.logged_in ? ' ok' : '')}>
                {s.logged_in ? 'Prijavljeni' : 'Odjavljeni'}
              </span>
            ) : (
              <Spinner label="Provjera prijave" />
            )}
            {pending && loginState.data?.url && (
              <a className="button" href={loginState.data.url} target="_blank" rel="noreferrer">
                Otvori prijavu
              </a>
            )}
            {s?.logged_in ? (
              <button
                onClick={() =>
                  confirm('Odjaviti ChatGPT nalog iz Codex CLI-ja?') &&
                  act(() => api('/codex/logout', 'POST'), 'Odjavljeni ste.')
                }
              >
                Odjavi se
              </button>
            ) : (
              <button
                className="primary"
                disabled={!s?.installed || pending}
                onClick={() =>
                  act(
                    () => api('/codex/login', 'POST'),
                    'Prijava je otvorena u browseru.',
                  )
                }
              >
                {pending ? 'Čeka prijavu…' : 'Prijavi se'}
              </button>
            )}
          </div>
        </Row>
      </div>
      <div className="set-group set-note">
        <strong>Kako se troši limit</strong>
        <p className="muted">
          Revizija titlova i prijedlozi dijelova pokreću <code>codex exec</code>{' '}
          sa vašom ChatGPT prijavom, pa se troši limit vaše pretplate.
        </p>
      </div>
    </>
  )
}

function Models({ report }: { report: (s: string) => void }) {
  const q = useQuery({ queryKey: ['system'], queryFn: () => api('/system') }),
    act = useAction(report),
    s = q.data
  if (!s) return q.error ? <p>{String(q.error)}</p> : <Loading>Provjera modela…</Loading>
  return (
    <div className="set-group">
      {s.profiles.map((m: any) => (
        <Row
          key={m.id}
          label={m.name}
          hint={
            (m.available ? 'Spreman za obradu' : m.reason) + ' · Whisper MIT · potrebno oko '+ (m.estimated_gb*1.2).toFixed(1)+' GB' +
            ' · ' +
            (m.downloaded
              ? (m.bytes / 1e9).toFixed(2) + ' GB na disku'
              : 'oko ' + m.estimated_gb + ' GB')
          }
        >
          {m.managed ? (
            <button
              className="set-danger"
              onClick={() =>
                confirm('Ukloniti lokalne težine?') &&
                act(() => api('/models/' + m.id, 'DELETE'))
              }
            >
              Ukloni model
            </button>
          ) : (
            !m.downloaded && (
              <button
                disabled={!m.installed}
                onClick={() =>
                  confirm('Preuzeti oko ' + m.estimated_gb + ' GB preko interneta sa '+(m.engine==='original'?'OpenAI':'Hugging Face')+'? Snimak se ne šalje.') &&
                  act(
                    () =>
                      api('/models/' + m.id + '/download?confirm=true', 'POST'),
                    'Preuzimanje je u redu.',
                  )
                }
              >
                Preuzmi model
              </button>
            )
          )}
        </Row>
      ))}
    </div>
  )
}

function SystemInfo() {
  const gpu = useGpu()
  const encoder = useEncoder()
  const hw = gpu.data
  const gpuHint = hw ? [
    'Izvoz H.264: ' + (encoder.data?.encoder === 'amf' ? 'AMD AMF' : encoder.data ? 'CPU (x264)' : '…'),
    'Faster Whisper CUDA: ' + (hw.cuda == null ? 'nepoznato' : hw.cuda ? hw.cuda + ' GPU' : 'nije dostupna'),
    ...Object.entries(hw.encoders).map(([name, ok]) => name + (ok ? ' provjeren' : ' nije dostupan')),
    ...(hw.display ? ['Prikaz: ' + hw.display.compositing, 'Video: ' + hw.display.decoding, 'Canvas: ' + hw.display.canvas] : []),
  ].join(' · ') : gpu.error ? 'Provjera GPU nije uspjela.' : 'Provjera GPU…'
  const q = useQuery({ queryKey: ['system'], queryFn: () => api('/system') }),
    s = q.data
  if (!s) return q.error ? <p>{String(q.error)}</p> : <Loading>Provjera hardvera…</Loading>
  return (
    <div className="set-group">
      <Row label="Procesor">{s.cpu}</Row>
      <Row label="Arhitektura">{s.arch}</Row>
      <Row label="Slobodan disk">{(s.disk/2**30).toFixed(1)} GiB</Row>
      <Row label="Slobodan RAM">{(s.ram / 2 ** 30).toFixed(1)} GB</Row>
      <Row label="GPU" narrow hint={gpuHint}>{hw?.adapters.join(', ') || s.gpu || (hw ? 'Nema podataka o adapteru' : <Spinner label="Provjera GPU-a" />)}</Row>
      <Row label="Video enkoder" narrow hint="Automatski koristi AMD AMF s profilom Optimizovano ako probno kodiranje uspije. Inače koristi CPU.">
        <EncoderSelect />
      </Row>
      <Row label="FFmpeg">{s.ffmpeg || 'Nedostaje'}</Row>
      <Row label="FFprobe">{s.ffprobe || 'Nedostaje'}</Row>
      <Row label="WhisperX poravnanje">
        {s.aligners?.join(', ') || 'Nema lokalnih alignera'}
      </Row>
      <Row label="Razlikovanje govornika">
        {s.diarization ? 'Model instaliran' : 'Model nije instaliran'}
      </Row>
    </div>
  )
}

function DesktopOptions({report}:{report:(s:string)=>void}){
  const cache=useQuery({queryKey:['cache'],queryFn:()=>api('/cache')})
  const [update,setUpdate]=useState<UpdateState>()
  const [progress,setProgress]=useState('')
  const [working,setWorking]=useState(false)
  const [folder,setFolder]=useState('')
  const data=cache.data
  async function check(action:Parameters<NonNullable<typeof desktop>['updates']>[0]){
    if(!desktop)return
    setWorking(true)
    try{setUpdate(await desktop.updates(action))}catch(e){report(String(e))}
    finally{setWorking(false)}
  }
  React.useEffect(()=>{
    check('status')
    return desktop?.subscribe(cmd=>{if(cmd.startsWith('progress:'))setProgress(cmd.slice(9))})
  },[])
  async function clean(cat:string){
    try{
      const result=await api('/cache/'+cat,'POST')
      await cache.refetch()
      report('Oslobođeno '+result.freed.toLocaleString()+' B.')
    }catch(e){report(String(e))}
  }
  return <div className="set-group">
    {cache.error&&<p role="alert">{String(cache.error)}</p>}
    {data&&<>
      <Row label="Privremeni fajlovi" hint={data.location}>
        <form onSubmit={e=>{e.preventDefault();clean('limit?limit='+new FormData(e.currentTarget).get('limit'))}}>
          <input type="number" aria-label="Limit u MiB" name="limit" min={1} max={102400} required defaultValue={data.limit}/>
          <button>Postavi limit (MiB)</button>
        </form>
      </Row>
      {(['audio','video'] as const).map(k=><Row key={k} label={k==='audio'?'Zvučni talasi':'Sličice vremenske trake'} hint={data.usage[k].toLocaleString()+' B'}>
        <button disabled={!data.usage[k]} onClick={()=>clean(k)}>Očisti {k}</button>
      </Row>)}
    </>}
    {desktop&&<Row label="Folder za preuzimanja" hint={folder}><button onClick={()=>desktop?.folder().then(setFolder).catch(e=>report(String(e)))}>Izaberi folder</button></Row>}
    {update&&<Row label={'Nadogradnje · '+update.version} hint={update.configured?'Provjera putem interneta preuzima informacije o verziji.':'Izvor nadogradnji nije podešen.'}>
      {update.manual&&<button onClick={()=>check('manual')}>Izdanja</button>}
      {update.configured&&<><label><input type="checkbox" checked={update.auto} onChange={()=>check('toggle')}/>Provjeri pri pokretanju</label>
        <button disabled={working} onClick={()=>check('check')}>Provjeri sada</button>
        {progress&&<button onClick={()=>check('cancel')}>Prekini {progress}%</button>}</>}
    </Row>}
  </div>
}
