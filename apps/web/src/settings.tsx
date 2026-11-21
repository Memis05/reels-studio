import React, { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, useAction } from './api'
import { Jobs } from './jobs'
import { settingsSections } from './sidebar'
import { ModelPicker, useCodexModels } from './aimodel'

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

function Row({
  label,
  hint,
  children,
}: {
  label: string
  hint?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <div className="set-row">
      <div>
        <strong>{label}</strong>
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
        <SystemInfo />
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
            <button aria-pressed="true">Tamna</button>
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
          <code>{system.data?.storage ?? '…'}</code>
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
    g = models.data?.settings
  return (
    <>
      <div className="set-group">
        <Row
          label="Zadani AI model"
          hint="Globalno za sve projekte. Svaki projekat ga može promijeniti."
        >
          {g && (
            <ModelPicker
              model={g.codex_model}
              effort={g.codex_effort}
              change={(codex_model, codex_effort) =>
                act(
                  () =>
                    api('/settings', 'PUT', {
                      codex_model,
                      codex_effort: codex_effort || 'high',
                    }),
                  'Zadani model je sačuvan.',
                )
              }
            />
          )}
        </Row>
        <Row
          label="Dostupni modeli"
          hint={
            (models.data?.models ?? []).map((m) => m.name).join(', ') ||
            'Učitavanje kataloga…'
          }
        >
          <button
            onClick={() =>
              act(() => api('/codex/models?refresh=true'), 'Katalog modela osvježen.')
            }
          >
            Osvježi
          </button>
        </Row>
      </div>
      <div className="set-group">
        <Row label="Codex CLI">
          <span className={'set-pill' + (s?.installed ? ' ok' : '')}>
            {s ? (s.installed ? 'Instaliran' : 'Nije instaliran') : '…'}
          </span>
        </Row>
        <Row label="ChatGPT prijava" hint={s?.message}>
          <span className={'set-pill' + (s?.logged_in ? ' ok' : '')}>
            {s ? (s.logged_in ? 'Prijavljeni' : 'Odjavljeni') : '…'}
          </span>
        </Row>
        <Row label="Ponovo provjeri">
          <button onClick={() => q.refetch()}>Provjeri</button>
        </Row>
      </div>
      <div className="set-group set-note">
        <strong>Kako se troši limit</strong>
        <p className="muted">
          Revizija titlova i prijedlozi dijelova pokreću <code>codex exec</code>{' '}
          sa vašom ChatGPT prijavom, pa se troši limit vaše pretplate. API
          ključevi se namjerno uklanjaju iz okruženja. Prijava:{' '}
          <code>npm install -g @openai/codex</code> pa <code>codex login</code>.
          Lista modela dolazi iz <code>codex debug models</code>, pa prikazuje
          tačno ono što nudi vaša pretplata; nakon <code>codex update</code>{' '}
          osvježite katalog.
        </p>
      </div>
    </>
  )
}

function Models({ report }: { report: (s: string) => void }) {
  const q = useQuery({ queryKey: ['system'], queryFn: () => api('/system') }),
    act = useAction(report),
    s = q.data
  if (!s) return <p>{String(q.error || 'Provjera modela…')}</p>
  return (
    <div className="set-group">
      {s.profiles.map((m: any) => (
        <Row
          key={m.id}
          label={m.name}
          hint={
            (m.available ? 'Spreman za obradu' : m.reason) +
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
                  confirm('Preuzeti oko ' + m.estimated_gb + ' GB?') &&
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
  const q = useQuery({ queryKey: ['system'], queryFn: () => api('/system') }),
    s = q.data
  if (!s) return <p>{String(q.error || 'Provjera hardvera…')}</p>
  return (
    <div className="set-group">
      <Row label="Procesor">{s.cpu}</Row>
      <Row label="Slobodan RAM">{(s.ram / 2 ** 30).toFixed(1)} GB</Row>
      <Row label="GPU">{s.gpu || 'NVIDIA GPU nije detektovan'}</Row>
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
