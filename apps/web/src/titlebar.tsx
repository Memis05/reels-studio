import React from 'react'
import { Clapperboard, Copy, Minus, Square, X } from 'lucide-react'
import { desktop, type WindowState } from './desktop'

/** Custom frame for the frameless desktop window: drag area plus window controls. */
export function Titlebar() {
  const [state, setState] = React.useState<WindowState>({ maximized: false, fullscreen: false })
  React.useEffect(() => {
    if (!desktop) return
    desktop.window('state').then(setState).catch(() => {})
    return desktop.framing(setState)
  }, [])
  React.useEffect(() => {
    document.documentElement.classList.toggle('framed', !!desktop && !state.fullscreen)
  }, [state.fullscreen])
  if (!desktop || state.fullscreen) return null
  const run = (action: 'minimize' | 'maximize' | 'close') =>
    desktop!.window(action).then(setState).catch(() => {})
  return (
    <div className="titlebar">
      <span className="titlebar-brand">
        <Clapperboard aria-hidden />
        Reels Studio AI
      </span>
      <div className="titlebar-controls">
        <button type="button" aria-label="Minimiziraj" title="Minimiziraj" onClick={() => run('minimize')}>
          <Minus />
        </button>
        <button
          type="button"
          aria-label={state.maximized ? 'Vrati veličinu' : 'Maksimiziraj'}
          title={state.maximized ? 'Vrati veličinu' : 'Maksimiziraj'}
          onClick={() => run('maximize')}
        >
          {state.maximized ? <Copy className="restore" /> : <Square />}
        </button>
        <button type="button" className="close" aria-label="Zatvori" title="Zatvori" onClick={() => run('close')}>
          <X />
        </button>
      </div>
    </div>
  )
}
