import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, root, useAction } from './api'
import { diff } from './diff'

type Model = {
  id: string
  name: string
  description: string
  default_effort: string | null
  efforts: string[]
}
export const EFFORT_ORDER = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export const byEffort = (a: string, b: string) =>
  EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b)
export const effortNames: Record<string, string> = {
  minimal: 'Minimalno',
  low: 'Nisko',
  medium: 'Srednje',
  high: 'Visoko',
  xhigh: 'Ekstra visoko',
  max: 'Maksimalno',
}
const ALL = ['low', 'medium', 'high', 'xhigh']

/** Models on the user's subscription, straight from their Codex CLI. */
export function useCodexModels() {
  return useQuery({
    queryKey: ['codex-models'],
    queryFn: () =>
      api<{ models: Model[]; settings: { codex_model: string | null; codex_effort: string } }>(
        '/codex/models',
      ),
    staleTime: 5 * 60_000,
  })
}

export function ModelPicker({
  model,
  effort,
  change,
  inherit,
}: {
  model: string | null
  effort: string | null
  change: (model: string | null, effort: string | null) => void
  /** Label of the inherited (global) choice; enables the "use global" option. */
  inherit?: string
}) {
  const q = useCodexModels()
  const models = q.data?.models ?? []
  const current = models.find((m) => m.id === model)
  const efforts = [...(current?.efforts.length ? current.efforts : ALL)].sort(byEffort)
  return (
    <div className="model-picker">
      <select
        aria-label="Codex model"
        value={model ?? ''}
        onChange={(e) => {
          const next = e.target.value || null
          const m = models.find((x) => x.id === next)
          change(
            next,
            effort && (!m || m.efforts.includes(effort)) ? effort : (m?.default_effort ?? effort),
          )
        }}
      >
        <option value="">{inherit ? 'Globalno · ' + inherit : 'Zadani model Codex CLI-ja'}</option>
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
        {model && !current && <option value={model}>{model} (nije u katalogu)</option>}
      </select>
      <select
        aria-label="Reasoning effort"
        value={effort ?? ''}
        onChange={(e) => change(model, e.target.value || null)}
      >
        {inherit && <option value="">Globalni effort</option>}
        {efforts.map((v) => (
          <option key={v} value={v}>
            {effortNames[v] ?? v}
          </option>
        ))}
      </select>
      {q.isFetched && !models.length && (
        <small>Katalog nije dostupan. Provjerite Codex CLI i prijavu.</small>
      )}
    </div>
  )
}

export function globalLabel(s?: { codex_model: string | null; codex_effort: string }) {
  if (!s) return '…'
  return (s.codex_model || 'zadani') + ' · ' + (effortNames[s.codex_effort] ?? s.codex_effort)
}

/** Per-project override of the global model + effort. */
export function ProjectModel({ p, report }: { p: any; report: (s: string) => void }) {
  const act = useAction(report)
  const q = useCodexModels()
  const own = p.preferences.find((v: any) => v.id === 'ai') ?? {}
  return (
    <div className="project-model">
      <span>
        <strong>AI model za ovaj projekat</strong>
        <small>Koristi se za reviziju titlova i prijedloge dijelova.</small>
      </span>
      <ModelPicker
        model={own.model ?? null}
        effort={own.effort ?? null}
        inherit={globalLabel(q.data?.settings)}
        change={(model, effort) =>
          act(() => api(root(p) + '/ai', 'PUT', { model, effort }), 'Model projekta je sačuvan.')
        }
      />
    </div>
  )
}

const when = (t?: number) =>
  t ? new Date(t * 1000).toLocaleString('bs-BA', { dateStyle: 'short', timeStyle: 'short' }) : ''

/** All transcript versions (Whisper runs + Codex improvements): compare and pick one to continue with. */
export function Versions({ p, report }: { p: any; report: (s: string) => void }) {
  const act = useAction(report)
  const edited = p.transcript.find((d: any) => d.id === 'edited')
  const versions: any[] = useMemo(
    () =>
      p.transcript
        .filter((d: any) => d.id !== 'edited')
        .sort((a: any, b: any) => (a.created ?? 0) - (b.created ?? 0)),
    [p.transcript],
  )
  const [a, setA] = useState<string>(''),
    [b, setB] = useState<string>('')
  if (!versions.length) return null
  const label = (v: any, i: number) => 'V' + (i + 1) + ' · ' + (v.label || v.profile || 'Transkript')
  const pick = (id: string) =>
    id === 'edited' ? edited : versions.find((v) => v.id === id)
  const left = pick(a || versions[0].id),
    right = pick(b || (versions[1]?.id ?? 'edited'))
  const byId = new Map<number, any>((right?.segments ?? []).map((s: any) => [s.id, s]))
  const changed = (left?.segments ?? [])
    .map((s: any) => [s, byId.get(s.id)])
    .filter(([s, t]: any) => t && s.text !== t.text)
  return (
    <section className="panel">
      <h2>Verzije transkripta</h2>
      <p className="muted">
        Svaka transkripcija i svako AI poboljšanje se čuva zasebno. Uporedite verzije i
        odaberite s kojom nastavljate (prijedlozi dijelova, reels).
      </p>
      <ul className="versions">
        {versions.map((v, i) => {
          const active = edited?.version === v.id
          return (
            <li key={v.id} className={active ? 'active' : undefined}>
              <span>
                <strong>{label(v, i)}</strong>
                <small>
                  {v.source === 'codex'
                    ? v.changes + ' izmjena'
                    : v.segments.length + ' segmenata'}
                  {v.created ? ' · ' + when(v.created) : ''}
                  {active ? (edited.modified ? ' · aktivna, ručno uređena' : ' · aktivna') : ''}
                </small>
              </span>
              <div className="row">
                {!active && (
                  <button
                    className="primary"
                    onClick={() =>
                      (!edited?.modified ||
                        confirm('Ručne izmjene aktivnih titlova biće zamijenjene ovom verzijom. Nastaviti?')) &&
                      act(
                        () => api(root(p) + '/versions/' + v.id + '/activate', 'POST'),
                        'Nastavljate sa verzijom ' + label(v, i) + '.',
                      )
                    }
                  >
                    Nastavi s ovom
                  </button>
                )}
                {!active && (
                  <button
                    aria-label={'Obriši ' + label(v, i)}
                    onClick={() =>
                      confirm('Obrisati verziju?') &&
                      act(() => api(root(p) + '/versions/' + v.id, 'DELETE'), 'Verzija obrisana.')
                    }
                  >
                    Obriši
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <div className="compare-pick">
        {[
          ['Uporedi', a || versions[0].id, setA],
          ['sa', b || (versions[1]?.id ?? 'edited'), setB],
        ].map(([name, value, set]: any) => (
          <label key={name}>
            {name}
            <select aria-label={name === 'sa' ? 'Druga verzija' : 'Prva verzija'} value={value} onChange={(e) => set(e.target.value)}>
              {versions.map((v, i) => (
                <option key={v.id} value={v.id}>
                  {label(v, i)}
                </option>
              ))}
              {edited && <option value="edited">Aktivni titlovi (s ručnim izmjenama)</option>}
            </select>
          </label>
        ))}
        <small>{changed.length} različitih segmenata</small>
      </div>
      <ul className="review-list compare-list">
        {changed.slice(0, 300).map(([s, t]: any) => (
          <li key={s.id}>
            <div className="review-meta">
              <span>#{s.id}</span>
            </div>
            <p className="review-diff">
              {diff(s.text, t.text).map((d, i) => (
                <span key={i} className={'d-' + d.kind}>
                  {d.text}{' '}
                </span>
              ))}
            </p>
          </li>
        ))}
      </ul>
      {changed.length > 300 && <small>Prikazano prvih 300 razlika.</small>}
    </section>
  )
}
