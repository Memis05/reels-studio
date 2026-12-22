import { Spinner } from './components/ui/spinner'
import React from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import { desktop } from './desktop'

type Choice = { encoder: 'cpu' | 'amf'; encoder_mode: 'auto' | 'cpu' | 'amf' }
const key = ['video-encoder']

export function useGpu() {
  return useQuery({
    queryKey: ['gpu-diagnostics'],
    queryFn: async () => {
      const [hw, display] = await Promise.all([
        api<{ adapters: string[]; encoders: Record<string, boolean>; cuda: number | null }>('/system/gpu'),
        desktop?.graphics(),
      ])
      return { ...hw, display }
    },
    staleTime: Infinity,
  })
}

export function useEncoder() {
  return useQuery({ queryKey: key, queryFn: () => api<Choice>('/settings') })
}

export function useSavingEncoder() {
  return useIsMutating({ mutationKey: key }) > 0
}

export function useRenderQuality(cpuDefault: 'standard' | 'high') {
  const selected = useEncoder()
  const saving = useSavingEncoder()
  const encoder = selected.data?.encoder
  const amf = encoder === 'amf'
  const [choice, setChoice] = React.useState<string>()
  React.useEffect(() => setChoice(undefined), [encoder])
  return {
    amf, quality: choice ?? (amf ? 'optimized' : cpuDefault), setQuality: setChoice,
    pending: saving || !encoder, error: selected.error,
  }
}

export function EncoderSelect() {
  const client = useQueryClient()
  const selected = useEncoder()
  const gpu = useGpu()
  const save = useMutation({
    mutationKey: key,
    mutationFn: (encoder: string) => api<Choice>('/settings/encoder', 'PUT', { encoder }),
    onSuccess: async (value) => {
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, value)
    },
  })
  const amf = gpu.data?.encoders.h264_amf
  const unavailable = gpu.isError || (gpu.data && !amf)
  return (
    <div className="encoder-select">
      {((!selected.data && !selected.error) || save.isPending) && <Spinner label="Učitavanje enkodera" />}
      <select aria-label="Video enkoder" disabled={!selected.data || save.isPending}
        value={selected.data?.encoder_mode ?? 'auto'} onChange={e => save.mutate(e.target.value)}>
        <option value="auto">Automatski · {selected.data?.encoder === 'amf' ? 'AMD AMF' : selected.data ? 'CPU' : '…'}</option>
        <option value="cpu">CPU · x264</option>
        <option value="amf" disabled={!amf}>GPU · AMD AMF{amf ? '' : unavailable ? ' (nedostupan)' : ' (provjera…)'}</option>
      </select>
      {(selected.error || save.error) && <small role="alert">{String(selected.error || save.error)}</small>}
      {selected.data?.encoder_mode === 'amf' && selected.data.encoder === 'cpu' && <small role="alert">AMF nije dostupan. Koristi se CPU.</small>}
    </div>
  )
}
