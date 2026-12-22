import React, { forwardRef, useState } from 'react'
import { api, root, source } from './api'
import { decoder, streamable, forceCpu } from './decoder'
import { useRate } from './speed'

type Props = React.VideoHTMLAttributes<HTMLVideoElement> & { project: any }
export const Player = forwardRef<HTMLVideoElement, Props>(function Player(
  { project, src, ...attrs },
  ref,
) {
  const [status, setStatus] = useState(''),
    [mode, setMode] = useState(() => decoder(project)),
    [fallback, setFallback] = useState(false),
    [failed, setFailed] = useState(false)
  const element = React.useRef<HTMLVideoElement>(null)
  React.useImperativeHandle(ref, () => element.current!, [])
  useRate(element)
  const cancelled = React.useRef(false)
  React.useEffect(() => {
    const player = element.current
    cancelled.current = false
    return () => {
      cancelled.current = true
      // A detached video can retain its decoder and surfaces until GC.
      // Leave a connected element alone during React effect replays.
      if (player && !player.isConnected) {
        player.pause()
        player.removeAttribute('src')
        player.load()
      }
    }
  }, [])
  // Position to restore after the source is replaced mid-session.
  const resume = React.useRef(0)
  React.useEffect(() => {
    if (typeof mode === 'string') return
    let active = true
    mode.then((m) => active && setMode(m))
    return () => {
      active = false
    }
  }, [mode])
  async function recover() {
    resume.current = element.current?.currentTime || resume.current
    if (mode === 'gpu' && !fallback && project.media?.video && streamable()) {
      forceCpu(project)
      setMode('cpu')
      return
    }
    if (fallback || failed) {
      setStatus('Browser nije mogao reproducirati pripremljeni snimak.')
      return
    }
    setFailed(true)
    setStatus('Priprema kompatibilne kopije za browser…')
    try {
      const r = await api(root(project) + '/playback', 'POST', {})
      if (!r.ready) {
        while (!cancelled.current) {
          await new Promise((resolve) => setTimeout(resolve, 650))
          if (cancelled.current) return
          const jobs = await api('/jobs?pid=' + project.id),
            job = jobs.find((j: any) => j.id === r.id)
          if (job?.status === 'done') break
          if (!job || ['error', 'cancelled'].includes(job.status))
            throw Error(job?.log || 'Posao prekinut.')
        }
      }
      if (!cancelled.current) {
        setFallback(true)
        setStatus('')
      }
    } catch (e) {
      if (!cancelled.current) setStatus(String(e))
    }
  }
  return (
    <>
      <video
        {...attrs}
        ref={element}
        data-decoder={typeof mode === 'string' ? mode : undefined}
        src={
          typeof mode !== 'string'
            ? undefined
            : fallback
              ? '/api' + root(project) + '/playback'
              : mode === 'cpu'
                ? '/api' + root(project) + '/playback/index.m3u8'
                : src || source(project)
        }
        onLoadedMetadata={(e) => {
          if (resume.current) e.currentTarget.currentTime = resume.current
          resume.current = 0
          attrs.onLoadedMetadata?.(e)
        }}
        onError={recover}
      />
      {status ? (
        <p role="status">{status}</p>
      ) : (
        typeof mode !== 'string' && <p role="status">Provjera prikaza snimka…</p>
      )}
    </>
  )
})
