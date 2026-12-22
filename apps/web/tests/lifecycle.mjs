import {expect} from '@playwright/test'
import {launch} from './desktop.mjs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {execFileSync,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {once} from 'node:events'

const repo=fileURLToPath(new URL('../../../',import.meta.url))
const scratch=mkdtempSync(join(tmpdir(),'reels-lifecycle-'))
const file=join(scratch,'Žuti čaj 你好.mp4')
const env={...process.env,REELS_STORAGE:join(scratch,'data'),PYTHONUTF8:'1'}
execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=640x360:r=25','-f','lavfi','-i','sine=frequency=300','-t','10','-c:v','libx264','-c:a','aac',file])
const original=readFileSync(file)
let app,page,errors
const btn=name=>page.getByRole('button',{name,exact:true})
const field=()=>page.getByLabel('Tekst titla 1',{exact:true})
async function boot(){
 ;({app,page,errors}=await launch(repo,scratch,env))
}
async function stay(){
 const pid=await app.evaluate(()=>process.pid)
 const answer=promisify(execFile)(join(repo,'.venv/Scripts/python.exe'),[join(repo,'apps/web/tests/qa-dialog.py'),String(pid),'cancel'],{timeout:18000,windowsHide:true})
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close())
 expect((await answer).stdout).toContain('native cancel')
 await page.waitForTimeout(350)
 await expect(page.locator('.pe')).toBeVisible()
}
async function kill(){
 expect(errors).toEqual([])
 const id=await app.evaluate(()=>process.pid)
 const closed=once(app,'close')
 process.kill(id,'SIGKILL')
 await closed
 app=null
 await new Promise(r=>setTimeout(r,4500))
}
try{
 await boot()
 await page.locator('input[type=file]').setInputFiles(file)
 await page.getByLabel('Naziv projekta').fill('Žuti čaj')
 await btn('Kreiraj projekat').click()
 await page.locator('.pe').waitFor({timeout:30000})
 const id=new URL(page.url()).hash.slice(1)
 await page.getByRole('button',{name:'Postavke titlova'}).click()
 await page.getByRole('tab',{name:'SRT'}).click()
 await page.getByLabel('Uvezi SRT').setInputFiles({name:'naslov.srt',mimeType:'text/plain',buffer:Buffer.from('1\n00:00:00,000 --> 00:00:02,000\nPočetak\n')})
 await expect(page.locator('.cs-block')).toHaveCount(1)
 if(await btn('2 · Titlovi').getAttribute('aria-pressed')!=='true')await btn('2 · Titlovi').click()
 await expect(field()).toHaveValue('Početak',{timeout:10000})
 await field().fill('Vrijednost za oporavak')
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem('studio-recovery-v1'))).toContain('Vrijednost za oporavak')
 await page.waitForTimeout(750)
 await kill()
 await boot()
 await btn('Vrati izmjene').click({timeout:8000})
 await expect(field()).toHaveValue('Vrijednost za oporavak',{timeout:10000})
 await expect.poll(()=>page.evaluate(async id=>(await (await fetch('/api/projects/'+id)).json()).transcript.find(r=>r.id==='edited').segments[0].text,id)).toBe('Vrijednost za oporavak')
 console.log('PASS crash recovery while typing')
 if(process.env.EXIT_CASES){
   await field().fill('Privremeni tekst')
   await expect.poll(()=>page.evaluate(()=>localStorage.getItem('studio-recovery-v1'))).toContain('Privremeni tekst')
   await page.waitForTimeout(500)
   await kill()
   await boot()
   await btn('Odbaci kopiju').click()
   await expect.poll(()=>page.evaluate(()=>localStorage.getItem('studio-recovery-v1'))).toBeNull()
   await page.getByRole('list',{name:'Svi projekti'}).getByText('Žuti čaj').click()
   await expect(field()).toHaveValue('Vrijednost za oporavak')
   console.log('PASS discard recovery')
   await field().fill('Potvrda spremanja')
   await page.waitForTimeout(250)
   await stay()
   await expect(field()).toHaveValue('Potvrda spremanja')
   console.log('PASS dirty close cancelled')
   for(const text of ['Sačuvani tekst','Vrijednost za oporavak']){
     await field().fill(text)
     await page.keyboard.press('Control+s')
     await expect(page.locator('.notice')).toContainText('Projekat je sačuvan.')
     await btn('Zatvori obavijest').click()
     await expect(page.locator('.notice')).toHaveCount(0)
     await expect.poll(()=>page.evaluate(async id=>(await (await fetch('/api/projects/'+id)).json()).transcript.find(r=>r.id==='edited').segments[0].text,id)).toBe(text)
   }
   console.log('PASS Ctrl S saves')
 }
 await btn('Download').click()
 await btn('Renderuj video').click()
 await expect.poll(()=>page.evaluate(async()=> (await (await fetch('/api/desktop/busy')).json()).busy)).toBe(true)
 if(process.env.EXIT_CASES){
   await stay()
   expect(await page.evaluate(async()=> (await (await fetch('/api/desktop/busy')).json()).busy)).toBe(true)
   console.log('PASS busy close cancelled')
 }
 await kill()
 await boot()
 const state=await page.evaluate(async id=>({jobs:await(await fetch('/api/jobs?pid='+id)).json(),detail:await(await fetch('/api/projects/'+id)).json()}),id)
 expect(state.jobs.find(j=>j.kind==='render').status).toBe('cancelled')
 expect(state.detail.export).toHaveLength(0)
 expect(state.detail.missing).toBe(false)
 console.log('PASS crash recovery during export')
 await btn('Postavke').click()
 if(process.env.EXIT_CASES){
   await btn('Poslovi').click()
   const renderJobs=()=>page.evaluate(async id=>(await(await fetch('/api/jobs?pid='+id)).json()).filter(j=>j.kind==='render'),id)
   const retry=async()=>{
     const rows=await renderJobs()
     expect(rows[0].status).toBe('cancelled')
     const request=page.waitForResponse(r=>r.url().includes('/jobs/'+rows[0].id+'/retry?'))
     await btn('Pokušaj ponovo').first().click({timeout:10000})
     const response=await request
     expect(response.ok()).toBe(true)
     return (await response.json()).id
   }
   const first=await retry()
   const active=page.locator('.job-running, .job-queued').filter({hasText:/Žuti čaj/})
   await active.getByRole('button',{name:'Prekini posao'}).click({timeout:10000})
   await expect.poll(async()=>(await renderJobs()).find(j=>j.id===first)?.status,{timeout:15000}).toBe('cancelled')
   await expect(btn('Pokušaj ponovo')).toHaveCount(2,{timeout:10000})
   const second=await retry()
   await expect.poll(async()=>(await renderJobs()).find(j=>j.id===second)?.status,{timeout:60000}).toBe('done')
   const result=await page.evaluate(async id=>await(await fetch('/api/projects/'+id)).json(),id)
   expect(result.export).toHaveLength(1)
   execFileSync('ffmpeg',['-v','error','-xerror','-i',join(env.REELS_STORAGE,'projects',id,'exports',result.export[0].file),'-f','null','-'])
   console.log('PASS retry cancelled render cancel again and decode single completed export')
 }
 await btn('Sistem').click()
 const limit=page.getByLabel('Limit u MiB')
 await limit.fill('23',{timeout:60000})
 await btn('Postavi limit (MiB)').click()
 await expect.poll(()=>page.evaluate(async()=> (await(await fetch('/api/cache')).json()).limit)).toBe(23)
 await btn('Očisti audio').click()
 await expect(btn('Očisti audio')).toBeDisabled()
 await btn('Očisti video').click()
 await expect(btn('Očisti video')).toBeDisabled()
 await btn('Nazad na početnu').first().click()
 await page.getByRole('list',{name:'Svi projekti'}).getByText('Žuti čaj').click()
 await expect(field()).toHaveValue('Vrijednost za oporavak')
 await field().fill('Kopija sa izmjenom')
 await page.keyboard.press('Control+Shift+s')
 await expect.poll(()=>new URL(page.url()).hash.slice(1)).not.toBe(id)
 await expect(field()).toHaveValue('Kopija sa izmjenom')
 await btn('Nazad na projekte').click()
 await expect(btn('Kreiraj projekat')).toBeVisible()
 await expect.poll(()=>page.evaluate(async()=> (await (await fetch('/api/desktop/busy')).json()).busy)).toBe(false)
 expect(readFileSync(file).equals(original)).toBe(true)
 expect(errors).toEqual([])
 console.log('PASS settings, cache, reopen, keyboard Save As and unchanged Unicode source')
}catch(e){console.error('Failed lifecycle assertion',e);throw e}finally{
 if(app){const timeout=setTimeout(()=>app.process().kill('SIGKILL'),12000);try{await app.close()}finally{clearTimeout(timeout)}}
 for(let i=0;;i++){
  try{rmSync(scratch,{recursive:true,force:true});break}
  catch(e){if(i>40)throw e;await new Promise(r=>setTimeout(r,500))}
 }
}
