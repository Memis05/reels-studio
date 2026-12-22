/** Exact start/end entry for a part of the recording, shared by the step panels and the timeline. */
import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeftToLine, ArrowRightToLine, Crosshair, X } from 'lucide-react'

export type Range = { start: number; end: number } | null
export type Edge = 'start' | 'end'

/** Shortest range that typing, dragging or the timeline menu can produce, in seconds. */
export const GAP = 0.1

const round3 = (n: number) => Math.round(n * 1000) / 1000

function split(t: number) {
  const v = Math.max(0, Math.round((t || 0) * 1000))
  return [
    String(Math.floor(v / 60000)).padStart(2, '0'),
    String(Math.floor(v / 1000) % 60).padStart(2, '0'),
    String(v % 1000).padStart(3, '0'),
  ]
}

/** mm:ss.mmm; minutes keep counting past an hour, like the timeline ruler. */
export function clock(t: number) {
  const [m, s, ms] = split(t)
  return m + ':' + s + '.' + ms
}

/** Accepts mm:ss, mm:ss.mmm and h:mm:ss.mmm, also with a decimal comma as in SRT. */
function parseClock(text: string) {
  const m = text.trim().match(/^(?:(\d+):)?(\d+):(\d{1,2})(?:[.,](\d{1,3}))?$/)
  return m ? +(m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +(m[4] || '0').padEnd(3, '0') / 1000 : null
}

/**
 * Set one edge. Without a range the other edge is the start or end of the recording.
 * An edge moved past the other one pushes it along and keeps the length, so both
 * edges can be entered in any order.
 */
export function moveEdge(range: Range, edge: Edge, t: number, duration: number) {
  const r = range ?? { start: 0, end: duration }
  const len = r.end - r.start
  let { start, end } = r
  if (edge === 'start') {
    start = Math.max(0, Math.min(duration - GAP, t))
    if (end - start < GAP) end = Math.min(duration, start + len)
  } else {
    end = Math.max(GAP, Math.min(duration, t))
    if (end - start < GAP) start = Math.max(0, end - len)
  }
  return { start: round3(start), end: round3(end) }
}

const PARTS = [
  { name: 'minute', unit: 'min', step: 60 },
  { name: 'sekunde', unit: 's', step: 1 },
  { name: 'milisekunde', unit: 'ms', step: 0.01 },
]

function TimeField({
  name,
  value,
  duration,
  change,
  time,
}: {
  name: string
  value: number
  duration: number
  change: (t: number) => void
  time?: number
}) {
  // Typing stays local until the whole field is left, so a half-typed time never moves the range.
  const [draft, setDraft] = useState<string[] | null>(null)
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  const parts = draft ?? split(value)
  const typed = +parts[0] * 60 + +parts[1] + +parts[2] / 1000
  const sizes = [Math.max(2, String(Math.floor(duration / 60)).length), 2, 3]
  function commit(t = typed) {
    setDraft(null)
    change(Math.max(0, Math.min(duration, t)))
  }
  return (
    <div className="pe-clock-row">
      <span aria-hidden>{name}</span>
      <div
        className="pe-clock"
        role="group"
        aria-label={name}
        onBlur={(e) => draft && !e.currentTarget.contains(e.relatedTarget) && commit()}
        onPaste={(e) => {
          const t = parseClock(e.clipboardData.getData('text'))
          if (t === null) return
          e.preventDefault()
          commit(t)
        }}
      >
        {PARTS.map((part, i) => (
          <React.Fragment key={part.unit}>
            {i > 0 && <b aria-hidden>{i === 1 ? ':' : '.'}</b>}
            <label>
              <input
                ref={(el) => {
                  inputs.current[i] = el
                }}
                inputMode="numeric"
                autoComplete="off"
                aria-label={name + ' · ' + part.name}
                style={{ width: sizes[i] + 0.6 + 'ch' }}
                value={parts[i]}
                onFocus={(e) => e.target.select()}
                onClick={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const text = e.target.value.replace(/\D/g, '').slice(0, sizes[i])
                  const full = text.length === sizes[i] && parts[i].length < sizes[i]
                  setDraft(parts.map((v, n) => (n === i ? text : v)))
                  if (full) inputs.current[i + 1]?.focus()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commit()
                  else if (e.key === 'Escape') setDraft(null)
                  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                    e.preventDefault()
                    commit(typed + (e.key === 'ArrowUp' ? part.step : -part.step))
                  }
                }}
              />
              <small aria-hidden>{part.unit}</small>
            </label>
          </React.Fragment>
        ))}
      </div>
      {time !== undefined && (
        <button
          type="button"
          className="pe-clock-here"
          aria-label={name + ': uzmi poziciju playheada'}
          title={'Uzmi poziciju playheada · ' + clock(time)}
          onClick={() => change(time)}
        >
          <Crosshair size={15} />
        </button>
      )}
    </div>
  )
}

/** Pass `time` where the timeline is visible: it adds the playhead buttons and the timeline hint. */
export function RangeFields({
  range,
  setRange,
  duration,
  time,
}: {
  range: Range
  setRange: (r: Range) => void
  duration: number
  time?: number
}) {
  const r = range ?? { start: 0, end: Math.min(duration, 60) }
  return (
    <div className="pe-range">
      {(['start', 'end'] as const).map((edge) => (
        <TimeField
          key={edge}
          name={edge === 'start' ? 'Od' : 'Do'}
          value={r[edge]}
          duration={duration}
          time={time}
          change={(t) => setRange(moveEdge(r, edge, t, duration))}
        />
      ))}
      <small>
        Trajanje <b>{clock(r.end - r.start)}</b> · snimak {clock(duration)}
      </small>
      {time !== undefined && (
        <small>Raspon možete postaviti i desnim klikom na timeline ili povlačenjem plavih rubova.</small>
      )}
    </div>
  )
}

/** Right-click menu of the timeline; `t` is the time under the pointer. */
export function RangeMenu({
  at,
  range,
  next,
  set,
  clear,
  close,
}: {
  at: { x: number; y: number; t: number }
  range: Range
  /** Edge expected next; it gets the initial focus. */
  next: Edge
  set: (edge: Edge) => void
  clear: () => void
  close: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.querySelector<HTMLElement>(`[data-edge=${next}]`)?.focus({ preventScroll: true })
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
      before?.focus({ preventScroll: true })
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('wheel', outside, true)
    window.addEventListener('keydown', escape, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('wheel', outside, true)
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [])
  function keys(e: React.KeyboardEvent) {
    // Editor shortcuts (space, delete, arrows) must not run behind the open menu.
    e.stopPropagation()
    if (e.key === 'Tab') return close()
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const items = [...ref.current!.querySelectorAll<HTMLElement>('button')]
    const i = items.indexOf(document.activeElement as HTMLElement)
    items[(i + step + items.length) % items.length].focus()
  }
  const run = (action: () => void) => () => {
    action()
    close()
  }
  // The timeline sits at the bottom of the window, so the menu usually opens upwards.
  const place = {
    left: Math.max(8, Math.min(at.x, innerWidth - 268)),
    ...(at.y + 190 > innerHeight ? { bottom: innerHeight - at.y } : { top: at.y }),
  }
  return createPortal(
    <div
      ref={ref}
      className="pe-menu"
      role="menu"
      aria-label="Raspon na timeline-u"
      style={place}
      onKeyDown={keys}
      onContextMenu={(e) => e.preventDefault()}
    >
      <p>{clock(at.t)}</p>
      <button role="menuitem" data-edge="start" aria-label="Postavi raspon od" onClick={run(() => set('start'))}>
        <ArrowRightToLine size={15} /> Postavi raspon od {range && <small>{clock(range.start)}</small>}
      </button>
      <button role="menuitem" data-edge="end" aria-label="Postavi raspon do" onClick={run(() => set('end'))}>
        <ArrowLeftToLine size={15} /> Postavi raspon do {range && <small>{clock(range.end)}</small>}
      </button>
      {range && (
        <button role="menuitem" className="clear" onClick={run(clear)}>
          <X size={15} /> Ukloni raspon
        </button>
      )}
    </div>,
    document.body,
  )
}
