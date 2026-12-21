import {expect} from '@playwright/test'
import {launch} from './desktop.mjs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {mkdtempSync} from 'node:fs'
import {rm} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
const repo=fileURLToPath(new URL('../../../',import.meta.url))
const scratch=mkdtempSync(join(tmpdir(),'reels-asr-'))
const file=join(scratch,'Glas ž.wav')
execFileSync('powershell.exe',['-NoProfile','-File',join(repo,'scripts/test-voice.ps1'),'-Output',file])
const env={...process.env,REELS_STORAGE:join(scratch,'data'),REELS_MODEL_LIBRARY:process.env.REELS_MODEL_LIBRARY||join(process.env.LOCALAPPDATA,'ReelsStudioAI','models'),HF_HUB_OFFLINE:'1'}
const {app,page,errors}=await launch(repo,scratch,env)
const btn=name=>page.getByRole('button',{name,exact:true})
const requests=[]
page.on('request',r=>{if(r.url().endsWith('/speech/transcribe'))requests.push(r.url())})
try{
 await page.locator('input[type=file]').setInputFiles(file)
 await btn('Kreiraj projekat').click()
 const model=page.getByRole('radio',{name:/Faster-Whisper Medium/})
 await model.click({timeout:60000})
 await expect(model).toHaveAttribute('aria-checked','true')
 await page.getByLabel('Jezik',{exact:true}).selectOption('en')
 await page.getByText('Napredno',{exact:true}).click()
 await page.getByLabel('Uređaj').selectOption('cpu')
 await page.getByLabel('Beam size').fill('5')
 await page.getByLabel('Imena i stručni termini').fill('video, project, sound')
 const id=new URL(page.url()).hash.slice(1)
 const get=path=>page.evaluate(async path=> (await fetch('/api/'+path)).json(),path)
 const jobs=async()=> (await get('jobs?pid='+id)).filter(j=>j.kind==='transcribe')
 const generate=async count=>{
 await btn('Generiši titlove').click()
 await expect.poll(async()=> (await jobs()).length).toBe(count)
 await expect.poll(async()=>['done','error','cancelled'].includes((await jobs())[0].status),{timeout:180000}).toBe(true)
 const result=(await jobs())[0]
 expect(result.status,result.log).toBe('done')
 expect(requests.length).toBe(count)
 const p=await get('projects/'+id)
 const transcript=p.transcript.find(t=>t.id===result.id)
 expect(transcript.device).toBe('cpu')
 expect(transcript.segments.map(r=>r.text).join(' ')).toMatch(/project|sound|video|subtitles/i)
 expect(p.preferences.find(v=>v.id==='speech').language).toBe('en')
 console.log('ASR PASS',count,transcript.device,transcript.elapsed,transcript.peak_bytes,transcript.segments.length)
 return transcript.segments
 }
 await generate(1)
 const tab=btn('1 · Generiši titlove')
 if(await tab.getAttribute('aria-pressed')!=='true')await tab.click()
 await page.getByRole('radio',{name:'Odabrani raspon'}).click()
 await page.locator('.pe-range input').last().fill('6')
 page.once('dialog',d=>d.accept())
 const rows=await generate(2)
 expect(rows.every(s=>s.start>=0&&s.end<=6.001&&s.end>s.start)).toBe(true)
 expect(errors).toEqual([])
 console.log('PASS full and range CPU speech without provider')
}finally{
 const t=setTimeout(()=>app.process().kill('SIGKILL'),15000)
 try{await app.close()}finally{clearTimeout(t)}
 await rm(scratch,{recursive:true,force:true,maxRetries:20,retryDelay:500})
}
