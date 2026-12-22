import { LoaderCircle } from 'lucide-react'

/** Small rotating icon shown while a value is still loading. */
export function Spinner({ label = 'Učitavanje' }: { label?: string }) {
  return <LoaderCircle className="spin" role="status" aria-label={label} />
}

/** Spinner followed by a short text, for whole sections that are still loading. */
export function Loading({ children }: { children: React.ReactNode }) {
  return (
    <p className="loading" role="status">
      <LoaderCircle className="spin" aria-hidden="true" />
      {children}
    </p>
  )
}
