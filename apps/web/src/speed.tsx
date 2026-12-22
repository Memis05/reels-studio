/** One playback speed for every player: the editor, the reels preview and finished videos. */
import React, { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { Gauge } from 'lucide-react'

export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
const KEY = 'reels.speed'

let speed = Number(localStorage.getItem(KEY))
if (!SPEEDS.includes(speed)) speed = 1
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useSpeed = () => useSyncExternalStore(subscribe, () => speed)

function setSpeed(next: number) {
  speed = next
  try {
    localStorage.setItem(KEY, String(next))
  } catch {
    // The speed still applies until the app is closed.
  }
  listeners.forEach((listener) => listener())
}

/** Keep a media element on the chosen speed, also after its source is replaced. */
export function useRate(ref: React.RefObject<HTMLMediaElement | null>) {
  const rate = useSpeed()
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // Loading a new source resets playbackRate to defaultPlaybackRate.
    el.defaultPlaybackRate = rate
    el.playbackRate = rate
  }, [rate])
}

/** Finished video with the browser's own controls. */
export function ResultVideo({ src }: { src: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useRate(ref)
  return <video ref={ref} src={src} controls preload="metadata" />
}

export function SpeedSelect() {
  const rate = useSpeed()
  return (
    <label className={'pe-speed' + (rate === 1 ? '' : ' on')} title="Brzina reprodukcije">
      <Gauge size={14} aria-hidden />
      <select aria-label="Brzina reprodukcije" value={rate} onChange={(e) => setSpeed(+e.target.value)}>
        {SPEEDS.map((v) => (
          <option key={v} value={v}>
            {v}×
          </option>
        ))}
      </select>
    </label>
  )
}
