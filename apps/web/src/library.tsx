import React from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ChevronRight,
  CopyPlus,
  Folder,
  FolderMinus,
  FolderPlus,
  Pencil,
  Trash2,
  Check,
} from 'lucide-react'
import { api, root } from './api'

export type Project = {
  id: string
  name: string
  created: number
  opened: number | null
  folder: string | null
  media: any
  status?: string | null
  suggestions?: number
}
export type FolderItem = { id: string; name: string; created: number }

export function useLibrary() {
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: () => api<Project[]>('/projects'),
  })
  const folders = useQuery({
    queryKey: ['folders'],
    queryFn: () => api<FolderItem[]>('/folders'),
  })
  return { projects, folders }
}

/** Most recently opened first, never-opened projects ordered by creation. */
export const recency = (p: Project) => p.opened ?? p.created

/** Bosnian relative time, e.g. "prije 20 sati" (Intl lacks full `bs` data in Chromium). */
export function ago(seconds: number) {
  const diff = Math.max(0, Date.now() / 1000 - seconds)
  const plural = (n: number, one: string, few: string, many: string) =>
    n % 10 === 1 && n % 100 !== 11
      ? one
      : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)
        ? few
        : many
  const units: [number, string, string, string][] = [
    [31536000, 'godinu', 'godine', 'godina'],
    [2592000, 'mjesec', 'mjeseca', 'mjeseci'],
    [604800, 'sedmicu', 'sedmice', 'sedmica'],
    [86400, 'dan', 'dana', 'dana'],
    [3600, 'sat', 'sata', 'sati'],
    [60, 'minutu', 'minute', 'minuta'],
  ]
  for (const [size, ...forms] of units)
    if (diff >= size) {
      const n = Math.floor(diff / size)
      return `prije ${n} ${plural(n, ...(forms as [string, string, string]))}`
    }
  return 'upravo sada'
}

/* ---------- Dialog (rename / new folder / confirm) ---------- */

export type DialogRequest = {
  cancel?:string
  dismiss?:()=>void
  title: string
  description?: string
  label?: string
  value?: string
  confirm: string
  danger?: boolean
  run: (value: string) => Promise<unknown>
}

export function LibraryDialog({
  request,
  close,
}: {
  request: DialogRequest | null
  close: () => void
}) {
  const ref = React.useRef<HTMLDialogElement>(null)
  const [value, setValue] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => {
    const d = ref.current
    if (!d) return
    if (request) {
      setValue(request.value ?? '')
      if (!d.open) d.showModal()
    } else if (d.open) d.close()
  }, [request])
  return (
    <dialog
      ref={ref}
      className="lib-dialog"
      onClose={close}
        onCancel={e=>{if(request?.dismiss)e.preventDefault()}}
        onClick={(e) => !request?.dismiss && e.target === ref.current && close()}
    >
      {request && (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try {
              await request.run(value.trim())
              close()
            } finally {
              setBusy(false)
            }
          }}
        >
          <h2>{request.title}</h2>
          {request.description && <p>{request.description}</p>}
          {request.label && (
            <label>
              {request.label}
              <input
                autoFocus
                required
                maxLength={150}
                value={value}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
          )}
          <div className="lib-dialog-actions">
            <button type="button" className="ghost" onClick={()=>{request.dismiss?.();close()}}>
              {request.cancel||'Odustani'}
            </button>
            <button
              className={request.danger ? 'danger' : 'solid'}
              disabled={busy || (!!request.label && !value.trim())}
              autoFocus={!request.label}
            >
              {request.confirm}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}

/* ---------- Popover menu with keyboard support ---------- */

type MenuEntry =
  | {
      label: string
      icon: React.ReactNode
      onSelect?: () => void
      danger?: boolean
      checked?: boolean
      submenu?: MenuEntry[]
    }
  | 'separator'

function MenuList({
  items,
  at,
  onClose,
  depth = 0,
}: {
  items: MenuEntry[]
  at: { x: number; y: number }
  onClose: () => void
  depth?: number
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [sub, setSub] = React.useState<{ index: number; x: number; y: number } | null>(null)
  const [pos, setPos] = React.useState(at)
  React.useLayoutEffect(() => {
    const el = ref.current!
    const r = el.getBoundingClientRect()
    setPos({
      x: Math.max(8, Math.min(at.x, innerWidth - r.width - 8)),
      y: Math.max(8, Math.min(at.y, innerHeight - r.height - 8)),
    })
    if (depth === 0) el.querySelector<HTMLElement>('[role=menuitem]')?.focus()
  }, [at.x, at.y, depth])
  const openSub = (index: number, el: HTMLElement, focus = false) => {
    const r = el.getBoundingClientRect()
    setSub({ index, x: r.right + 4, y: r.top - 6 })
    if (focus)
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(`.lib-menu[data-depth="${depth + 1}"] [role=menuitem]`)
          ?.focus(),
      )
  }
  function keys(e: React.KeyboardEvent) {
    const all = [...ref.current!.querySelectorAll<HTMLElement>(':scope > [role=menuitem]')]
    const i = all.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus()
    } else if (e.key === 'ArrowLeft' && depth > 0) {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
  }
  return (
    <div
      ref={ref}
      role="menu"
      className="lib-menu"
      data-depth={depth}
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={keys}
    >
      {items.map((item, i) => {
        if (item === 'separator') return <hr key={i} />
        return (
          <button
            key={i}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-haspopup={item.submenu ? 'menu' : undefined}
            aria-expanded={item.submenu ? sub?.index === i : undefined}
            className={item.danger ? 'danger' : undefined}
            onMouseEnter={(e) =>
              item.submenu ? openSub(i, e.currentTarget) : setSub(null)
            }
            onKeyDown={(e) => {
              if (item.submenu && (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault()
                openSub(i, e.currentTarget, true)
              }
            }}
            onClick={(e) => {
              if (item.submenu) return openSub(i, e.currentTarget, true)
              item.onSelect?.()
              onClose()
            }}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.checked && <Check className="lib-menu-end" />}
            {item.submenu && <ChevronRight className="lib-menu-end" />}
          </button>
        )
      })}
      {sub && (items[sub.index] as any).submenu && (
        <MenuList
          items={(items[sub.index] as any).submenu}
          at={{ x: sub.x, y: sub.y }}
          depth={depth + 1}
          onClose={() => {
            setSub(null)
            ref.current
              ?.querySelectorAll<HTMLElement>(':scope > [role=menuitem]')
              [sub.index]?.focus()
          }}
        />
      )}
    </div>
  )
}

export function Menu({
  label,
  items,
  className,
  children,
}: {
  label: string
  items: MenuEntry[]
  className?: string
  children: React.ReactNode
}) {
  const [at, setAt] = React.useState<{ x: number; y: number } | null>(null)
  const trigger = React.useRef<HTMLButtonElement>(null)
  const close = React.useCallback((refocus = true) => {
    setAt(null)
    if (refocus) trigger.current?.focus()
  }, [])
  React.useEffect(() => {
    if (!at) return
    const outside = (e: PointerEvent) => {
      const t = e.target as Element
      if (!t.closest('.lib-menu') && !trigger.current?.contains(t)) close(false)
    }
    const away = () => close(false)
    document.addEventListener('pointerdown', outside)
    window.addEventListener('resize', away)
    window.addEventListener('blur', away)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('resize', away)
      window.removeEventListener('blur', away)
    }
  }, [at, close])
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          e.stopPropagation()
          if (at) return close()
          const r = e.currentTarget.getBoundingClientRect()
          setAt({ x: r.left, y: r.bottom + 6 })
        }}
      >
        {children}
      </button>
      {at &&
        createPortal(
          <MenuList items={items} at={at} onClose={() => close()} />,
          document.body,
        )}
    </>
  )
}

/* ---------- Project actions shared by sidebar and home grid ---------- */

export function projectMenu(
  p: Project,
  folders: FolderItem[],
  ctx: {
    ask: (r: DialogRequest) => void
    act: (action: () => Promise<unknown>, message?: string) => Promise<boolean>
    deleted: (id: string) => void
    open: (id: string) => void
  },
): MenuEntry[] {
  const move = (folder: string | null, name: string) =>
    ctx.act(
      () => api(root(p), 'PATCH', { folder, move: true }),
      folder ? `Projekat je premješten u „${name}”.` : 'Projekat je izvan foldera.',
    )
  return [
    {
      label: 'Preimenuj projekat',
      icon: <Pencil />,
      onSelect: () =>
        ctx.ask({
          title: 'Preimenuj projekat',
          label: 'Naziv projekta',
          value: p.name,
          confirm: 'Sačuvaj',
          run: (name) =>
            ctx.act(() => api(root(p), 'PATCH', { name }), 'Projekat je preimenovan.'),
        }),
    },
    {
      label: 'Dupliciraj projekat',
      icon: <CopyPlus />,
      onSelect: () =>
        ctx.act(async () => {
          const copy = await api<Project>(root(p) + '/duplicate', 'POST')
          ctx.open(copy.id)
        }, 'Projekat je dupliciran.'),
    },
    {
      label: 'Premjesti u folder…',
      icon: <Folder />,
      submenu: [
        ...folders.map((f) => ({
          label: f.name,
          icon: <Folder />,
          checked: p.folder === f.id,
          onSelect: () => move(f.id, f.name),
        })),
        ...(folders.length ? (['separator'] as const) : []),
        ...(p.folder
          ? [{ label: 'Izvadi iz foldera', icon: <FolderMinus />, onSelect: () => move(null, '') }]
          : []),
        {
          label: 'Novi folder…',
          icon: <FolderPlus />,
          onSelect: () =>
            ctx.ask({
              title: 'Novi folder',
              label: 'Naziv foldera',
              confirm: 'Kreiraj i premjesti',
              run: async (name) => {
                const f = await api<FolderItem>('/folders', 'POST', { name })
                await move(f.id, f.name)
              },
            }),
        },
      ],
    },
    'separator',
    {
      label: 'Obriši projekat',
      icon: <Trash2 />,
      danger: true,
      onSelect: () =>
        ctx.ask({
          title: 'Obrisati projekat?',
          description: `„${p.name}” i sve njegove lokalne datoteke bit će trajno obrisani.`,
          confirm: 'Obriši',
          danger: true,
          run: () =>
            ctx.act(async () => {
              await api(root(p), 'DELETE')
              ctx.deleted(p.id)
            }, 'Projekat obrisan.'),
        }),
    },
  ]
}
