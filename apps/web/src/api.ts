import {useQueryClient} from '@tanstack/react-query'
let token = ''
export async function api<T=any>(path:string, method='GET', body?:unknown, raw=false):Promise<T> {
  if (method !== 'GET' && !token) token = (await api('/session')).token
  const response = await fetch('/api'+path, {method,headers:{'X-Studio-Token':token,...(body && !raw ? {'Content-Type':'application/json'}:{})},body:raw ? body as BodyInit : body===undefined ? undefined : JSON.stringify(body)})
  if (!response.ok) {
    if(response.status===403) token=''
    const info=await response.json().catch(()=>({detail:response.statusText}))
    throw Error(typeof info.detail==='string'?info.detail:JSON.stringify(info.detail))
  }
  return response.json()
}
export function useAction(report:(s:string)=>void) {
  const client=useQueryClient()
  return async (action:()=>Promise<unknown>, message='Sačuvano.')=>{
    try { await action(); await client.invalidateQueries(); report(message); return true }
    catch(e) { report(String(e)); return false }
  }
}
export const clock=(s:number)=>new Date(Math.max(0,s)*1000).toISOString().slice(11,19)
export const root=(p:any)=>'/projects/'+p.id
export const source=(p:any)=>'/api'+root(p)+'/source'

