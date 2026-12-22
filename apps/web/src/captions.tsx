/** Caption style patterns shared by the caption editor (steps 1–3) and the reels editor.
 *  The CSS preview mirrors studio/graphics.py (text_tile), which renders the MP4. */
import React, { useEffect, useState } from 'react'
import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react'

type Dict = Record<string, any>
export type Word = { start: number; end: number; word: string }
export type Seg = {
  id: number
  start: number
  end: number
  text: string
  words: Word[]
  speaker?: string | null
}

const SCALE = 1.18 // graphics.SCALE

/** Defaults for fields added after the first caption model, so old clips render the same. */
export const CAPTION_DEFAULTS: Dict = {
  effect: 'color',
  uppercase: false,
  outlineColor: '#111111',
  shadowColor: '#000000',
  activeText: '#111111',
}

const base = { ...CAPTION_DEFAULTS, x: 0.06, w: 0.88, align: 'center', bold: true, lines: 2 }

export const PRESETS: { name: string; hint: string; style: Dict }[] = [
  {
    name: 'Studio karaoke',
    hint: 'Blinker · riječ po riječ · zeleni highlight',
    style: {
      ...base, font: 'Blinker', size: 72, color: '#ffffff', highlight: '#128c7d',
      mode: 'modern', group: 3, opacity: 0, outline: 0, shadow: 3, y: 0.68,
    },
  },
  {
    name: 'Žuta pilula',
    hint: 'VELIKA SLOVA · aktivna riječ u žutom boxu',
    style: {
      ...base, font: 'Arial', size: 64, color: '#ffffff', highlight: '#ffd400', activeText: '#111111',
      effect: 'box', uppercase: true, mode: 'modern', group: 3, opacity: 0, outline: 4, shadow: 0, y: 0.66,
    },
  },
  {
    name: 'Zelena pilula',
    hint: 'Blinker · dvije riječi · zeleni box',
    style: {
      ...base, font: 'Blinker', size: 74, color: '#ffffff', highlight: '#16a34a', activeText: '#ffffff',
      effect: 'box', uppercase: true, mode: 'modern', group: 2, opacity: 0, outline: 3, shadow: 3, y: 0.64,
    },
  },
  {
    name: 'Pop riječ',
    hint: 'Aktivna riječ se poveća i oboji',
    style: {
      ...base, font: 'Arial', size: 66, color: '#ffffff', highlight: '#ffd400',
      effect: 'scale', uppercase: true, mode: 'modern', group: 3, opacity: 0, outline: 5, shadow: 0, y: 0.66,
    },
  },
  {
    name: 'Podvučeno',
    hint: 'Čist tekst, aktivna riječ podvučena',
    style: {
      ...base, font: 'Arial', size: 60, color: '#ffffff', highlight: '#3ec6f0',
      effect: 'underline', mode: 'modern', group: 4, opacity: 0, outline: 0, shadow: 3, y: 0.7,
    },
  },
  {
    name: 'Bold žuti',
    hint: 'Debeli obrub i žuta aktivna riječ',
    style: {
      ...base, font: 'Arial', size: 66, color: '#ffffff', highlight: '#ffd400',
      mode: 'modern', group: 4, opacity: 0, outline: 5, shadow: 0, y: 0.66,
    },
  },
  {
    name: 'Neon ljubičasti',
    hint: 'Dvije riječi, ljubičasti akcenat',
    style: {
      ...base, font: 'Blinker', size: 80, color: '#ffffff', highlight: '#a855f7', shadowColor: '#3b0764',
      mode: 'modern', group: 2, opacity: 0, outline: 3, shadow: 4, lines: 1, y: 0.62,
    },
  },
  {
    name: 'Klasični box',
    hint: 'Cijela rečenica na tamnoj podlozi',
    style: {
      ...base, font: 'Arial', size: 54, color: '#ffffff', highlight: '#ffda6b', background: '#000000',
      mode: 'classic', group: 4, opacity: 0.6, outline: 0, shadow: 0, y: 0.78, x: 0.08, w: 0.84,
    },
  },
  {
    name: 'Minimal',
    hint: 'Elegantni serif bez podloge',
    style: {
      ...base, font: 'Georgia', size: 48, color: '#f5f5f5', highlight: '#ffffff',
      mode: 'classic', group: 4, opacity: 0, outline: 0, shadow: 2, y: 0.8, x: 0.1, w: 0.8, bold: false,
    },
  },
]

export const EFFECTS: [string, string][] = [
  ['color', 'Boja'],
  ['box', 'Pilula'],
  ['scale', 'Pop'],
  ['underline', 'Podvučeno'],
]

const tokens = (text: string) => text.trim().split(/\s+/).filter(Boolean)
const r3 = (v: number) => Math.round(v * 1000) / 1000
const norm = (t: string) => t.toLocaleLowerCase().replace(/[^\p{L}\p{N}_]/gu, '')

/** Consecutive times inside [start, end], proportional to word length (subtitles._spread). */
function spread(parts: string[], start: number, end: number): Word[] {
  const weights = parts.map((t) => t.length + 1)
  const total = weights.reduce((a, b) => a + b, 0)
  let at = start
  const out = parts.map((word, i) => {
    const stop = at + ((end - start) * weights[i]) / total
    const w = { start: r3(at), end: r3(stop), word }
    at = stop
    return w
  })
  if (out.length) out[out.length - 1].end = r3(end)
  return out
}

/** Word timings of a caption; estimated from text when it has none (subtitles.timed_words). */
export const timedWords = (s: Seg): Word[] => (s.words.length ? s.words : spread(tokens(s.text), s.start, s.end))

/** Longest common subsequence of two token lists, as matched index pairs. */
function lcs(a: string[], b: string[]): [number, number][] {
  const m = a.length,
    n = b.length
  const L = Array.from({ length: m + 1 }, () => new Int32Array(n + 1))
  for (let i = m - 1; i >= 0; i--)
    for (let j = n - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: [number, number][] = []
  for (let i = 0, j = 0; i < m && j < n; )
    if (a[i] === b[j]) out.push([i++, j++])
    else if (L[i + 1][j] >= L[i][j + 1]) i++
    else j++
  return out
}

/** New text for a caption: unchanged words keep their audio timing, new words share the
 *  time between their timed neighbours (subtitles.retime). */
export function retime(s: Seg, text: string): Word[] {
  const parts = tokens(text)
  if (!parts.length) return []
  if (!s.words.length) return spread(parts, s.start, s.end)
  const timed: (Word | null)[] = parts.map(() => null)
  for (const [a, b] of lcs(s.words.map((w) => norm(w.word)), parts.map(norm))) timed[b] = s.words[a]
  const out: Word[] = []
  for (let j = 0; j < parts.length; ) {
    const t = timed[j]
    if (t) {
      out.push({ start: t.start, end: t.end, word: parts[j++] })
      continue
    }
    let k = j
    while (k < parts.length && !timed[k]) k++
    let run = parts.slice(j, k)
    let lo = out.length ? out[out.length - 1].end : s.start
    let hi = k < parts.length ? timed[k]!.start : s.end
    if (hi - lo < 0.08 * run.length) {
      const prev = out.pop()
      if (prev) (run = [prev.word, ...run]), (lo = prev.start)
      if (k < parts.length) (run = [...run, parts[k]]), (hi = timed[k]!.end), k++
    }
    out.push(...spread(run, lo, Math.max(hi, lo)))
    j = k
  }
  return out.map((w) => {
    const start = r3(Math.min(Math.max(w.start, s.start), s.end))
    return { ...w, start, end: r3(Math.min(Math.max(w.end, start), s.end)) }
  })
}

export function captionAt(rows: Seg[], t: number, cap: Dict) {
  const s = rows.find((s) => s.start <= t && t < s.end)
  if (!s) return null
  if (cap.mode === 'modern') {
    const words = timedWords(s)
    // Between words (pauses) the last spoken word stays highlighted, as in graphics.caption_at.
    let pos = 0
    words.forEach((w, i) => {
      if (w.start <= t) pos = i
    })
    const begin = Math.floor(pos / cap.group) * cap.group
    return {
      seg: s,
      words: words.slice(begin, begin + cap.group).map((w) => w.word.trim()),
      highlight: pos - begin,
    }
  }
  return { seg: s, words: tokens(s.text), highlight: -1 }
}

const loadedFonts = new Set<string>()
export function cssFont(font: string) {
  if (font === 'Arial') return 'Arial, sans-serif'
  if (font === 'Georgia') return 'Georgia, serif'
  return `"cs-${font}", Arial, sans-serif`
}
/** Load a font into the page: Blinker, a project font asset, or a library font (lib:<id>). */
export function useFont(font: string, pid: string) {
  useEffect(() => {
    if (!font || ['Arial', 'Georgia'].includes(font) || loadedFonts.has(font)) return
    loadedFonts.add(font)
    const url =
      font === 'Blinker'
        ? '/api/fonts/blinker'
        : font.startsWith('lib:')
          ? '/api/catalog/' + font.slice(4) + '/file'
          : '/api/projects/' + pid + '/assets/' + font
    const face = new FontFace('cs-' + font, `url(${url})`)
    face.load().then((f) => document.fonts.add(f)).catch(() => loadedFonts.delete(font))
  }, [font, pid])
}

/** Inline style of one caption word; k converts output pixels to screen pixels. */
export function wordStyle(cap: Dict, active: boolean, k: number): React.CSSProperties {
  const c: Dict = { ...CAPTION_DEFAULTS, ...cap }
  const box = active && c.effect === 'box'
  const style: React.CSSProperties = {
    WebkitTextStroke: c.outline && !box ? `${c.outline * 2 * k}px ${c.outlineColor}` : undefined,
    paintOrder: 'stroke fill',
    textShadow: c.shadow && !box ? `${c.shadow * k}px ${c.shadow * k}px 0 ${c.shadowColor}` : undefined,
  }
  if (!active) return style
  if (c.effect === 'box')
    return {
      ...style,
      color: c.activeText,
      background: c.highlight,
      borderRadius: '0.18em',
      padding: '0.06em 0.14em',
      margin: '0 -0.14em',
      boxDecorationBreak: 'clone',
      WebkitBoxDecorationBreak: 'clone',
    }
  if (c.effect === 'underline')
    return {
      ...style,
      textDecoration: 'underline',
      textDecorationColor: c.highlight,
      textDecorationThickness: '0.09em',
      textUnderlineOffset: '0.1em',
    }
  if (c.effect === 'scale') return { ...style, color: c.highlight, fontSize: SCALE + 'em' }
  return { ...style, color: c.highlight || '#ffda6b' }
}

/** Live caption over a stage of size w×h (output size W×H); drag vertically to move it. */
export function CaptionText({
  cap,
  current,
  size,
  W,
  onMove,
  selected,
  onSelect,
}: {
  cap: Dict
  current: { words: string[]; highlight: number }
  size: { w: number; h: number }
  W: number
  onMove?: (patch: Dict, phase: 'live' | 'end') => void
  selected?: boolean
  onSelect?: () => void
}) {
  const drag = React.useRef<{ x0: number; y0: number; cx: number; cy: number } | null>(null)
  const k = size.w / W
  const pad = Math.max(2, Math.round(cap.w * W * 0.018)) * k
  const lh = Math.ceil(cap.size * 1.22) * k
  return (
    <div
      className={'cs-caption' + (selected ? ' selected' : '')}
      title="Povucite da pomjerite titl"
      style={{
        left: cap.x * size.w,
        top: cap.y * size.h,
        width: cap.w * size.w,
        fontFamily: cssFont(cap.font),
        fontWeight: cap.bold ? 700 : 400,
        fontSize: cap.size * k,
        lineHeight: lh + 'px',
        textAlign: cap.align,
        textTransform: cap.uppercase ? 'uppercase' : undefined,
        color: cap.color,
      }}
      onPointerDown={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onSelect?.()
        if (!onMove) return
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        drag.current = { x0: e.clientX, y0: e.clientY, cx: cap.x, cy: cap.y }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || !size.h || !onMove) return
        const y = d.cy + (e.clientY - d.y0) / size.h
        onMove({ y: Math.round(Math.max(0, Math.min(0.95, y)) * 1000) / 1000 }, 'live')
      }}
      onPointerUp={() => {
        if (drag.current && onMove) onMove({}, 'end')
        drag.current = null
      }}
    >
      <div
        className="cs-caption-box"
        style={{
          padding: pad,
          borderRadius: pad,
          background: cap.opacity
            ? cap.background + Math.round(cap.opacity * 255).toString(16).padStart(2, '0')
            : 'transparent',
          display: '-webkit-box',
          WebkitLineClamp: cap.lines,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}
      >
        {current.words.map((w, i) => (
          <React.Fragment key={i}>
            <span style={wordStyle(cap, i === current.highlight, k)}>{w}</span>
            {i < current.words.length - 1 ? ' ' : ''}
          </React.Fragment>
        ))}
      </div>
    </div>
  )
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="cs-field">
      <span>{label}</span>
      {children}
    </label>
  )
}

/** Typed value next to a slider. It applies on Enter or when the field is left. */
export function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  unit = '',
  pad,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  unit?: string
  /** Always show all decimals, for a value that changes on its own. */
  pad?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const decimals = (String(step).split('.')[1] || '').length
  const shown = pad ? value.toFixed(decimals) : String(+value.toFixed(decimals))
  // Room for the longest possible value: the width must not follow the value while the slider moves.
  const chars = Math.max(3, ...[min, max].map((v) => String(Math.trunc(v)).length + (decimals && decimals + 1)))
  // Both a decimal comma and a decimal point are accepted.
  const typed = draft === null ? value : parseFloat(draft.replace(',', '.'))
  function commit(next: number) {
    setDraft(null)
    if (!Number.isFinite(next)) return
    const v = Math.max(min, Math.min(max, +(Math.round(next / step) * step).toFixed(decimals)))
    if (v !== value) onChange(v)
  }
  return (
    <span className="cs-num">
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        title={'Upišite vrijednost od ' + min + ' do ' + Math.round(max * 100) / 100}
        style={{ width: `calc(${chars}ch + 14px)` }}
        value={draft ?? shown}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== null && draft !== shown && commit(typed)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            if (draft !== null) commit(typed)
          } else if (e.key === 'Escape') setDraft(null)
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            commit((Number.isFinite(typed) ? typed : value) + (e.key === 'ArrowUp' ? step : -step))
          }
        }}
      />
      {unit && <small aria-hidden>{unit.trim()}</small>}
    </span>
  )
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  fine = step,
  onChange,
  unit = '',
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  /** Smallest step of a typed value, where it can be more precise than dragging. */
  fine?: number
  onChange: (v: number) => void
  unit?: string
}) {
  return (
    <div className="cs-field cs-slider">
      <div className="cs-slider-head">
        <span>{label}</span>
        <NumberField label={label + ', vrijednost'} value={value} min={min} max={max} step={fine} onChange={onChange} unit={unit} />
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
      />
    </div>
  )
}

/** Small "Aa riječ" sample of a caption style for pattern tiles. */
function Sample({ style, only, short }: { style: Dict; only?: boolean; short?: boolean }) {
  const k = 0.3
  return (
    <span
      className="cs-preset-sample"
      style={{
        fontFamily: cssFont(style.font),
        fontWeight: style.bold ? 700 : 400,
        color: style.color,
        textTransform: style.uppercase ? 'uppercase' : undefined,
        background: style.opacity ? 'rgba(0,0,0,.6)' : undefined,
      }}
    >
      {!only && <span style={wordStyle(style, false, k)}>Aa </span>}
      <span style={wordStyle(style, true, k)}>riječ</span>
      {!only && !short && <span style={wordStyle(style, false, k)}> ovdje</span>}
    </span>
  )
}

export function fontOptions(p: any): string[][] {
  return [
    ['Blinker', 'Blinker Bold'],
    ['Arial', 'Arial'],
    ['Georgia', 'Georgia'],
    ...p.asset.filter((a: Dict) => a.type === 'font').map((a: Dict) => [a.id, a.name]),
  ]
}

/** One colour with its name and hex value, in a single row that never overflows the panel. */
export function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="st-color">
      <span>{label}</span>
      <code>{value}</code>
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

/** On/off switch rendered as a pill button. */
export function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button type="button" className="st-toggle" aria-pressed={on} onClick={() => set(!on)}>
      {label}
    </button>
  )
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  set,
}: {
  label: string
  value: T
  options: [T, React.ReactNode, string?][]
  set: (v: T) => void
}) {
  return (
    <div className="st-seg" role="radiogroup" aria-label={label}>
      {options.map(([k, n, title]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} title={title} aria-label={title} onClick={() => set(k)}>
          {n}
        </button>
      ))}
    </div>
  )
}

/** Titled block inside a style tab. */
export function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="st-group">
      {title && <span className="st-group-title">{title}</span>}
      {children}
    </div>
  )
}

const STYLE_TABS: [string, string][] = [
  ['anim', 'Animacija'],
  ['text', 'Tekst'],
  ['color', 'Boje'],
  ['place', 'Pozicija'],
]

/** Caption look: ready-made patterns on top, then one small tab of settings at a time. */
export function CaptionStyleEditor({
  cap: raw,
  setCap,
  p,
  extra = [],
}: {
  cap: Dict
  setCap: (patch: Dict) => void
  p: any
  /** Additional tabs (e.g. video format in the main editor): [key, label, content]. */
  extra?: [string, string, React.ReactNode][]
}) {
  const cap: Dict = { ...CAPTION_DEFAULTS, ...raw }
  const fonts = fontOptions(p)
  const [tab, setTab] = useState(() => sessionStorage.getItem('reels.styleTab') || 'anim')
  const tabs = [...STYLE_TABS, ...extra.map(([k, n]) => [k, n] as [string, string])]
  const current = tabs.some(([k]) => k === tab) ? tab : 'anim'
  const pick = (k: string) => {
    sessionStorage.setItem('reels.styleTab', k)
    setTab(k)
  }
  const active = PRESETS.findIndex((pr) =>
    ['font', 'effect', 'mode', 'highlight', 'uppercase', 'group', 'opacity'].every((k) => pr.style[k] === cap[k]),
  )
  const modern = cap.mode === 'modern'
  return (
    <div className="st">
      <div className="st-head">
        <span className="st-group-title">Gotovi stilovi</span>
        <small>{active >= 0 ? PRESETS[active].name : 'Prilagođen stil'}</small>
      </div>
      <div className="st-presets" role="group" aria-label="Stilovi titlova">
        {PRESETS.map((pr, i) => (
          <button
            key={pr.name}
            type="button"
            className={'st-preset' + (i === active ? ' on' : '')}
            aria-pressed={i === active}
            title={pr.hint}
            onClick={() => setCap({ ...pr.style, y: cap.y, x: cap.x, w: cap.w })}
          >
            <Sample style={{ ...CAPTION_DEFAULTS, ...pr.style }} short />
            <span>{pr.name}</span>
          </button>
        ))}
      </div>

      <div className="st-tabs" role="tablist" aria-label="Postavke stila">
        {tabs.map(([k, n]) => (
          <button key={k} type="button" role="tab" aria-selected={current === k} onClick={() => pick(k)}>
            {n}
          </button>
        ))}
      </div>

      <div className="st-pane" role="tabpanel" aria-label={tabs.find(([k]) => k === current)?.[1]}>
        {current === 'anim' && (
          <>
            <Group title="Prikaz">
              <Segmented
                label="Način prikaza"
                value={cap.mode}
                set={(mode) => setCap({ mode })}
                options={[
                  ['modern', 'Riječ po riječ'],
                  ['classic', 'Cijela rečenica'],
                ]}
              />
              {modern ? (
                <Slider label="Riječi na ekranu" value={cap.group} min={1} max={8} onChange={(v) => setCap({ group: v })} />
              ) : (
                <p className="cs-hint">Cijeli titl se prikazuje odjednom, bez isticanja riječi.</p>
              )}
            </Group>
            {modern && (
              <Group title="Isticanje aktivne riječi">
                <div className="st-effects" role="radiogroup" aria-label="Isticanje aktivne riječi">
                  {EFFECTS.map(([k, n]) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={cap.effect === k}
                      onClick={() => setCap({ effect: k })}
                    >
                      <Sample style={{ ...cap, effect: k, opacity: 0 }} only />
                      <span>{n}</span>
                    </button>
                  ))}
                </div>
                <ColorRow label="Boja aktivne riječi" value={cap.highlight || '#ffda6b'} onChange={(v) => setCap({ highlight: v })} />
                {cap.effect === 'box' && (
                  <ColorRow label="Tekst u piluli" value={cap.activeText} onChange={(v) => setCap({ activeText: v })} />
                )}
              </Group>
            )}
          </>
        )}

        {current === 'text' && (
          <>
            <Group title="Font">
              <Field label="Font">
                <select value={cap.font} onChange={(e) => setCap({ font: e.target.value })}>
                  {fonts.map(([k, n]) => (
                    <option key={k} value={k}>
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
              <Slider label="Veličina" value={cap.size} min={16} max={180} onChange={(v) => setCap({ size: v })} unit=" px" />
              <div className="st-row">
                <Toggle label="Podebljano" on={!!cap.bold} set={(bold) => setCap({ bold })} />
                <Toggle label="VELIKA SLOVA" on={!!cap.uppercase} set={(uppercase) => setCap({ uppercase })} />
              </div>
            </Group>
            <Group title="Raspored teksta">
              <div className="st-line">
                <span>Poravnanje</span>
                <Segmented
                  label="Poravnanje"
                  value={cap.align}
                  set={(align) => setCap({ align })}
                  options={[
                    ['left', <AlignLeft size={15} />, 'Lijevo'],
                    ['center', <AlignCenter size={15} />, 'Centar'],
                    ['right', <AlignRight size={15} />, 'Desno'],
                  ]}
                />
              </div>
              <Slider label="Najviše redova" value={cap.lines} min={1} max={5} onChange={(v) => setCap({ lines: v })} />
            </Group>
          </>
        )}

        {current === 'color' && (
          <>
            <Group title="Tekst">
              <ColorRow label="Boja teksta" value={cap.color} onChange={(v) => setCap({ color: v })} />
              {modern && (
                <ColorRow label="Aktivna riječ" value={cap.highlight || '#ffda6b'} onChange={(v) => setCap({ highlight: v })} />
              )}
            </Group>
            <Group title="Podloga">
              <ColorRow label="Boja podloge" value={cap.background} onChange={(v) => setCap({ background: v })} />
              <Slider label="Prozirnost podloge" value={cap.opacity * 100} min={0} max={100} step={5} fine={0.1} unit="%" onChange={(v) => setCap({ opacity: v / 100 })} />
            </Group>
            <Group title="Obrub">
              <ColorRow label="Boja obruba" value={cap.outlineColor} onChange={(v) => setCap({ outlineColor: v })} />
              <Slider label="Obrub" value={cap.outline} min={0} max={18} unit=" px" onChange={(v) => setCap({ outline: v })} />
            </Group>
            <Group title="Sjena">
              <ColorRow label="Boja sjene" value={cap.shadowColor} onChange={(v) => setCap({ shadowColor: v })} />
              <Slider label="Sjena" value={cap.shadow} min={0} max={32} unit=" px" onChange={(v) => setCap({ shadow: v })} />
            </Group>
          </>
        )}

        {current === 'place' && (
          <Group title="Mjesto na videu">
            <Segmented
              label="Brzo pozicioniranje"
              value={cap.y < 0.3 ? 'top' : cap.y < 0.6 ? 'mid' : 'low'}
              set={(k) => setCap({ y: k === 'top' ? 0.1 : k === 'mid' ? 0.42 : 0.7 })}
              options={[
                ['top', 'Gore'],
                ['mid', 'Sredina'],
                ['low', 'Dole'],
              ]}
            />
            <Slider label="Vertikalno" value={cap.y * 100} min={0} max={95} fine={0.1} onChange={(v) => setCap({ y: v / 100 })} unit="%" />
            <Slider
              label="Širina titla"
              value={cap.w * 100}
              min={20}
              max={100}
              fine={0.1}
              onChange={(v) => setCap({ w: v / 100, x: Math.max(0, (1 - v / 100) / 2) })}
              unit="%"
            />
            <p className="cs-hint">Titl možete i povući mišem direktno na videu.</p>
          </Group>
        )}

        {extra.find(([k]) => k === current)?.[2]}
      </div>
    </div>
  )
}
