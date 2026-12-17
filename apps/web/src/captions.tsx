/** Caption style patterns shared by the caption editor (steps 1–3) and the reels editor.
 *  The CSS preview mirrors studio/graphics.py (text_tile), which renders the MP4. */
import React, { useEffect } from 'react'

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
    name: 'CaptionForge karaoke',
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

export function captionAt(rows: Seg[], t: number, cap: Dict) {
  const s = rows.find((s) => s.start <= t && t < s.end)
  if (!s) return null
  if (cap.mode === 'modern' && s.words.length) {
    const pos = s.words.findIndex((w) => w.start <= t && t < w.end)
    if (pos < 0) return null
    const begin = Math.floor(pos / cap.group) * cap.group
    return {
      seg: s,
      words: s.words.slice(begin, begin + cap.group).map((w) => w.word.trim()),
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

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  unit = '',
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  unit?: string
}) {
  return (
    <label className="cs-field cs-slider">
      <span>
        {label} <b>{Math.round(value * 100) / 100 + unit}</b>
      </span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
      />
    </label>
  )
}

/** Small "Aa riječ" sample of a caption style for pattern tiles. */
function Sample({ style }: { style: Dict }) {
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
      <span style={wordStyle(style, false, k)}>Aa</span>{' '}
      <span style={wordStyle(style, true, k)}>riječ</span>{' '}
      <span style={wordStyle(style, false, k)}>ovdje</span>
    </span>
  )
}

export function fontOptions(p: any): string[][] {
  return [
    ['Blinker', 'Blinker (CaptionForge)'],
    ['Arial', 'Arial'],
    ['Georgia', 'Georgia'],
    ...p.asset.filter((a: Dict) => a.type === 'font').map((a: Dict) => [a.id, a.name]),
  ]
}

/** Pattern tiles + every configurable caption property. */
export function CaptionStyleEditor({
  cap: raw,
  setCap,
  p,
}: {
  cap: Dict
  setCap: (patch: Dict) => void
  p: any
}) {
  const cap: Dict = { ...CAPTION_DEFAULTS, ...raw }
  const fonts = fontOptions(p)
  const active = PRESETS.findIndex((pr) =>
    ['font', 'effect', 'mode', 'highlight', 'uppercase', 'group', 'opacity'].every((k) => pr.style[k] === cap[k]),
  )
  return (
    <div className="cs-style">
      <h3>Stil titlova</h3>
      <div className="cs-presets" role="group" aria-label="Stilovi titlova">
        {PRESETS.map((pr, i) => (
          <button
            key={pr.name}
            className={'cs-preset' + (i === active ? ' on' : '')}
            aria-pressed={i === active}
            onClick={() => setCap({ ...pr.style, y: cap.y })}
          >
            <Sample style={{ ...CAPTION_DEFAULTS, ...pr.style }} />
            <b>{pr.name}</b>
            <small>{pr.hint}</small>
          </button>
        ))}
      </div>

      <h3>Animacija</h3>
      <div className="pe-seg" role="radiogroup" aria-label="Način prikaza">
        {[
          ['modern', 'Riječ po riječ'],
          ['classic', 'Cijela rečenica'],
        ].map(([k, n]) => (
          <button key={k} role="radio" aria-checked={cap.mode === k} onClick={() => setCap({ mode: k })}>
            {n}
          </button>
        ))}
      </div>
      {cap.mode === 'modern' && (
        <>
          <Slider label="Riječi na ekranu" value={cap.group} min={1} max={8} onChange={(v) => setCap({ group: v })} />
          <span className="cs-sub">Isticanje aktivne riječi</span>
          <div className="pe-seg" role="radiogroup" aria-label="Isticanje aktivne riječi">
            {EFFECTS.map(([k, n]) => (
              <button key={k} role="radio" aria-checked={cap.effect === k} onClick={() => setCap({ effect: k })}>
                {n}
              </button>
            ))}
          </div>
        </>
      )}

      <h3>Tekst</h3>
      <div className="cs-grid2">
        <Field label="Font">
          <select value={cap.font} onChange={(e) => setCap({ font: e.target.value })}>
            {fonts.map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Poravnanje">
          <select value={cap.align} onChange={(e) => setCap({ align: e.target.value })}>
            <option value="left">Lijevo</option>
            <option value="center">Centar</option>
            <option value="right">Desno</option>
          </select>
        </Field>
        <Field label="Boja teksta">
          <input type="color" value={cap.color} onChange={(e) => setCap({ color: e.target.value })} />
        </Field>
        <Field label="Aktivna riječ">
          <input type="color" value={cap.highlight || '#ffda6b'} onChange={(e) => setCap({ highlight: e.target.value })} />
        </Field>
        {cap.effect === 'box' && cap.mode === 'modern' && (
          <Field label="Tekst u pilulu">
            <input type="color" value={cap.activeText} onChange={(e) => setCap({ activeText: e.target.value })} />
          </Field>
        )}
        <Field label="Boja podloge">
          <input type="color" value={cap.background} onChange={(e) => setCap({ background: e.target.value })} />
        </Field>
        <label className="cs-check">
          <input type="checkbox" checked={cap.bold} onChange={(e) => setCap({ bold: e.target.checked })} />
          Podebljano
        </label>
        <label className="cs-check">
          <input type="checkbox" checked={cap.uppercase} onChange={(e) => setCap({ uppercase: e.target.checked })} />
          VELIKA SLOVA
        </label>
      </div>
      <Slider label="Veličina" value={cap.size} min={16} max={180} onChange={(v) => setCap({ size: v })} unit=" px" />
      <Slider label="Prozirnost podloge" value={cap.opacity} min={0} max={1} step={0.05} onChange={(v) => setCap({ opacity: v })} />
      <div className="cs-grid2 cs-pair">
        <Slider label="Obrub" value={cap.outline} min={0} max={18} onChange={(v) => setCap({ outline: v })} />
        <Field label="Boja obruba">
          <input type="color" value={cap.outlineColor} onChange={(e) => setCap({ outlineColor: e.target.value })} />
        </Field>
        <Slider label="Sjena" value={cap.shadow} min={0} max={32} onChange={(v) => setCap({ shadow: v })} />
        <Field label="Boja sjene">
          <input type="color" value={cap.shadowColor} onChange={(e) => setCap({ shadowColor: e.target.value })} />
        </Field>
      </div>
      <Slider label="Maks. redova" value={cap.lines} min={1} max={5} onChange={(v) => setCap({ lines: v })} />

      <h3>Pozicija</h3>
      <Slider label="Vertikalno" value={Math.round(cap.y * 100)} min={0} max={95} onChange={(v) => setCap({ y: v / 100 })} unit="%" />
      <Slider
        label="Širina titla"
        value={Math.round(cap.w * 100)}
        min={20}
        max={100}
        onChange={(v) => setCap({ w: v / 100, x: Math.max(0, (1 - v / 100) / 2) })}
        unit="%"
      />
      <p className="cs-hint">Titl možete i povući mišem direktno na videu.</p>
    </div>
  )
}
