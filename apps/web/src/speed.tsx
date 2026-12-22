/** One playback speed for every player: the editor, the reels preview and finished videos. */
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Check, Gauge } from 'lucide-react'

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

/** Lets other key handlers leave the keyboard to the open menu. */
export const speedMenuOpen = () => !!document.querySelector('.pe-speed-menu')

/** Icon with the current speed; a click opens the list of speeds. */
export function SpeedSelect() {
  const rate = useSpeed()
  const button = useRef<HTMLButtonElement>(null)
  const [at, setAt] = useState<React.CSSProperties | null>(null)
  function toggle() {
    if (at) return setAt(null)
    const r = button.current!.getBoundingClientRect()
    const left = Math.max(8, Math.min(r.left, innerWidth - 138))
    // Opens upwards, unless the button is close to the top of the window.
    setAt(r.top > 300 ? { left, bottom: innerHeight - r.top + 6 } : { left, top: r.bottom + 6 })
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className={'pe-speed' + (rate === 1 ? '' : ' on')}
        aria-label={'Brzina reprodukcije: ' + rate}
        title="Brzina reprodukcije"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={toggle}
      >
        <Gauge size={15} aria-hidden /> x{rate}
      </button>
      {at && (
        <SpeedMenu
          at={at}
          rate={rate}
          button={button}
          close={(focus) => {
            setAt(null)
            if (focus) button.current?.focus({ preventScroll: true })
          }}
        />
      )}
    </>
  )
}

function SpeedMenu({
  at,
  rate,
  button,
  close,
}: {
  at: React.CSSProperties
  rate: number
  button: React.RefObject<HTMLButtonElement | null>
  close: (focus: boolean) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus({ preventScroll: true })
    const outside = (e: Event) => {
      const target = e.target as Node
      // The button closes the menu itself.
      if (!ref.current?.contains(target) && !button.current?.contains(target)) close(false)
    }
    const leave = () => close(false)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('wheel', outside, true)
    window.addEventListener('resize', leave)
    window.addEventListener('blur', leave)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('wheel', outside, true)
      window.removeEventListener('resize', leave)
      window.removeEventListener('blur', leave)
    }
  }, [])
  function keys(e: React.KeyboardEvent) {
    // Editor shortcuts must not run behind the open menu.
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      return close(true)
    }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const items = [...ref.current!.querySelectorAll<HTMLElement>('button')]
    const i = items.indexOf(document.activeElement as HTMLElement)
    items[(i + step + items.length) % items.length].focus()
  }
  return createPortal(
    <div ref={ref} className="pe-menu pe-speed-menu" role="menu" aria-label="Brzina reprodukcije" style={at} onKeyDown={keys}>
      {SPEEDS.map((v) => (
        <button
          key={v}
          type="button"
          role="menuitemradio"
          aria-checked={v === rate}
          onClick={() => {
            setSpeed(v)
            close(true)
          }}
        >
          <Check size={14} aria-hidden style={{ visibility: v === rate ? 'visible' : 'hidden' }} /> x{v}
        </button>
      ))}
    </div>,
    document.body,
  )
}
