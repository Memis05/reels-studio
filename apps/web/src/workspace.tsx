import { Speech, Settings } from './speech'
import { Suggestions } from './analysis'
import { Editor } from './editor'
import { Exports } from './exports'
import { Studio } from './studio'
export type WorkspaceProps = {
  page: string
  p: any
  report: (s: string) => void
  go: (s: string) => void
}
export function Workspace({ page, p, report, go }: WorkspaceProps) {
  if (page === 'Postavke') return <Settings report={report} />
  if (!p?.media) return <p>Prvo učitajte snimak u projekat.</p>
  if (page === 'Caption Studio') return <Studio p={p} report={report} go={go} />
  if (page === 'Exporti') return <Exports p={p} report={report} />
  if (page === 'Video editor') return <Editor p={p} report={report} go={go} />
  if (page === 'AI prijedlozi')
    return <Suggestions p={p} report={report} go={go} />
  if (page === 'Transkripcija') return <Speech p={p} report={report} />
  return <p>Odaberite radni modul.</p>
}
