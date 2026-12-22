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
execFileSync('powershell.exe',['-NoProfile','-File',join(repo,'apps/api/tests/test-voice.ps1'),'-Output',file])
const env={...process.env,REELS_STORAGE:join(scratch,'data'),REELS_MODEL_LIBRARY:process.env.REELS_MODEL_LIBRARY||join(process.env.LOCALAPPDATA,'ReelsStudioAI','models'),HF_HUB_OFFLINE:'1'}
const {app,page,errors}=await launch(repo,scratch,env)
const btn=name=>page.getByRole('button',{name,exact:true})
const requests=[]
page.on('request',r=>{if(r.url().endsWith('/speech/transcribe'))requests.push(r.url())})
try{
 if(process.env.ACTIVE_CACHE){
   await page.locator('input[type=file]').setInputFiles(file)
   await page.getByLabel('Naziv projekta').fill('Miruje')
   await btn('Kreiraj projekat').click()
   await btn('Nazad na projekte').waitFor()
   await expect.poll(()=>page.evaluate(async()=> (await(await fetch('/api/cache')).json()).usage.audio)).toBeGreaterThan(0)
   await btn('Nazad na projekte').click()
   await page.getByLabel('Naziv projekta').fill('Obrada')
 }
 await page.locator('input[type=file]').setInputFiles(file)
 await btn('Kreiraj projekat').click()
 const model=page.getByRole('radio',{name:/Faster-Whisper Medium/})
 await model.click({timeout:60000})
 await expect(model).toHaveAttribute('aria-checked','true')
 await page.getByLabel('Jezik',{exact:true}).selectOption('en')
 await page.getByText('Napredno',{exact:true}).click()
 await page.getByLabel('Uređaj').selectOption('cpu')
 await page.getByLabel('Beam size',{exact:true}).fill('5')
 await page.getByLabel('Imena i stručni termini',{exact:true}).fill('video, project, sound')
 const id=new URL(page.url()).hash.slice(1)
 const get=path=>page.evaluate(async path=> (await fetch('/api/'+path)).json(),path)
 const jobs=async()=> (await get('jobs?pid='+id)).filter(j=>j.kind==='transcribe')
 const generate=async count=>{
 await btn('Generiši titlove').click()
 await expect.poll(async()=> (await jobs()).length).toBe(count)
 if(count===2 && process.env.ACTIVE_CACHE){
   await btn('Nazad na projekte').click()
   await btn('Postavke').click()
   await btn('Sistem').click()
   const before=(await get('cache')).usage.audio
   await btn('Očisti audio').click()
   await expect.poll(async()=> (await get('cache')).usage.audio).toBeLessThan(before)
   expect((await get('cache')).usage.audio).toBeGreaterThan(0)
   expect((await jobs())[0].status).toBe('running')
   console.log('PASS active cache',before,(await get('cache')).usage.audio)
 }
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
 await btn('Pregledaj titlove →').click({timeout:10000})
 await expect(page.locator('.cs-card').first()).toBeVisible()
 await tab.click()
 console.log('PASS generated captions review')
 await page.getByRole('radio',{name:'Odabrani raspon'}).click()
 await page.getByLabel('Do · sekunde').fill('6')
 await page.getByLabel('Do · milisekunde').fill('0')
 page.once('dialog',d=>d.accept())
 const rows=await generate(2)
 expect(rows.every(s=>s.start>=0&&s.end<=6.001&&s.end>s.start)).toBe(true)
 if(process.env.ACTIVE_CACHE){
   await btn('Poslovi').click()
   const details=btn('Detalji posla').first()
   await details.click()
   await expect(page.locator('.job-log')).not.toBeEmpty()
   await details.click()
   await expect(page.locator('.job-log')).toHaveCount(0)
   await btn('Nazad na početnu').first().click()
   await page.getByRole('list',{name:'Svi projekti'}).getByText('Obrada',{exact:true}).click()
   await expect(page.locator('.cs-block').first()).toBeVisible()
   console.log('PASS job log and reopen')
 }
 expect(errors).toEqual([])
 console.log('PASS full and range CPU speech without provider')
}finally{
 const t=setTimeout(()=>app.process().kill('SIGKILL'),15000)
 try{await app.close()}finally{clearTimeout(t)}
 await rm(scratch,{recursive:true,force:true,maxRetries:20,retryDelay:500})
}
