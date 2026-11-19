export type WorkspaceProps={page:string,p:any,report:(s:string)=>void,go:(s:string)=>void}
export function Workspace({p}:WorkspaceProps){return <p>{p?'Otvorite radni modul nakon instalacije.':'Odaberite projekat.'}</p>}

