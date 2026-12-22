import React from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Info } from 'lucide-react'

/** Small info icon; hovering or focusing it shows a popover above every other element. */
export function InfoTip({ label, children }: { label: string; children: React.ReactNode }) {
  const ref = React.useRef<HTMLButtonElement>(null)
  const id = React.useId()
  const [at, setAt] = React.useState<{ x: number; y: number; below: boolean } | null>(null)
  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const x = Math.min(Math.max(r.left + r.width / 2, 150), innerWidth - 150)
    const below = r.top < 140
    setAt({ x, y: below ? r.bottom + 8 : r.top - 8, below })
  }
  const hide = () => setAt(null)
  React.useEffect(() => {
    if (!at) return
    const close = (e: KeyboardEvent) => e.key === 'Escape' && hide()
    window.addEventListener('keydown', close)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('keydown', close)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [at])
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="info-tip"
        aria-label={'Više o: ' + label}
        aria-describedby={at ? id : undefined}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={(e) => e.preventDefault()}
      >
        <Info aria-hidden />
      </button>
      {at &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            className={'info-pop' + (at.below ? ' below' : '')}
            style={{ left: at.x, top: at.y }}
          >
            <strong>{label}</strong>
            {children}
          </div>,
          document.body,
        )}
    </>
  )
}

/** Collapsible section with its title on the left and a rotating chevron on the right. */
export function Disclosure({ title, children, className = '' }: { title: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <details className={'pe-more ' + className}>
      <summary>
        <span>{title}</span>
        <ChevronDown className="pe-more-chevron" aria-hidden />
      </summary>
      <div className="pe-more-body">{children}</div>
    </details>
  )
}
