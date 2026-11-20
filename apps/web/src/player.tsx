import React, { forwardRef, useState } from 'react'
import { api, root, source } from './api'

type Props = React.VideoHTMLAttributes<HTMLVideoElement> & { project: any }
export const Player = forwardRef<HTMLVideoElement, Props>(function Player(
  { project, src, ...attrs },
  ref,
) {
  const [status, setStatus] = useState(''),
    [fallback, setFallback] = useState(false),
    [failed, setFailed] = useState(false)
  const cancelled = React.useRef(false)
  React.useEffect(() => {
    cancelled.current = false
    return () => {
      cancelled.current = true
    }
  }, [])
  async function recover() {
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
        ref={ref}
        src={
          fallback
            ? '/api' +
              root(project) +
              '/playback' +
              (src?.includes('#') ? '#' + src.split('#')[1] : '')
            : src || source(project)
        }
        onError={recover}
      />
      {status && <p role="status">{status}</p>}
    </>
  )
})
