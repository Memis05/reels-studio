import {expect} from '@playwright/test'
import {launch} from './desktop.mjs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {rm} from 'node:fs/promises'
import {execFileSync,execFile} from 'node:child_process'
import {promisify} from 'node:util'
const repo=fileURLToPath(new URL('../../../',import.meta.url))
const scratch=mkdtempSync(join(tmpdir(),'reels-native-'))
const env={...process.env,REELS_STORAGE:join(scratch,'data')}
const file=join(scratch,'snimak.mp4'),out=join(scratch,'provjera.srt')
execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=320x180:r=12','-t','7','-c:v','libx264',file])
const {app,page,errors}=await launch(repo,scratch,env)
const pid=await app.evaluate(()=>process.pid)
async function dialog(action,value,...args){
 const result=promisify(execFile)(join(repo,'.venv/Scripts/python.exe'),[join(repo,'apps/web/tests/qa-dialog.py'),String(pid),value,...args],{timeout:18000,windowsHide:true})
 const [r]=await Promise.all([result,action()])
 console.log(r.stdout)
}
const btn=name=>page.getByRole('button',{name,exact:true})
try{
 console.log('screen',await app.evaluate(({screen})=>{const d=screen.getPrimaryDisplay();return {bounds:d.bounds,work:d.workArea,scale:d.scaleFactor}}))
 const set=async name=>app.evaluate(({BrowserWindow},name)=>{
 const w=BrowserWindow.getAllWindows()[0]
 if(name==='maximize')w.maximize()
 if(name==='restore')w.unmaximize()
 if(name==='enter'||name==='leave')w.setFullScreen(name==='enter')
 },name)
 for(const action of ['maximize','restore','enter','leave']){
 await set(action)
 await expect.poll(()=>app.evaluate(({BrowserWindow})=>{
 const w=BrowserWindow.getAllWindows()[0]
 return [w.isMaximized(),w.isFullScreen()]
 })).toEqual([action==='maximize',action==='enter'])
 }
 console.log('PASS maximize, restore and fullscreen')
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].minimize())
 const minimized=()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMinimized())
 await expect.poll(minimized).toBe(true)
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].restore())
 await expect.poll(minimized).toBe(false)
 console.log('PASS minimize and restore')
 // Frameless window: the app's own title bar replaces the Windows frame and controls.
 const titlebar=page.locator('.titlebar')
 await expect(titlebar).toBeVisible()
 expect(await titlebar.evaluate(el=>getComputedStyle(el).getPropertyValue('-webkit-app-region'))).toBe('drag')
 const state=()=>app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];return [w.isMaximized(),w.isMinimized()]})
 await titlebar.getByRole('button',{name:'Maksimiziraj'}).click()
 await expect.poll(state).toEqual([true,false])
 await titlebar.getByRole('button',{name:'Vrati veličinu'}).click()
 await expect.poll(state).toEqual([false,false])
 await titlebar.getByRole('button',{name:'Minimiziraj'}).click()
 await expect.poll(state).toEqual([false,true])
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].restore())
 await expect.poll(state).toEqual([false,false])
 await set('enter')
 await expect(titlebar).toHaveCount(0)
 await set('leave')
 await expect(titlebar).toBeVisible()
 console.log('PASS custom title bar controls')
 await dialog(()=>btn('Priloži snimak').click(),'cancel')
 await expect(btn('Kreiraj projekat')).toBeDisabled()
 await dialog(()=>page.locator('.composer-add').click(),'cancel')
 await expect(btn('Kreiraj projekat')).toBeDisabled()
 console.log('PASS composer picker cancel')
 await dialog(()=>page.keyboard.press('Control+o'),file)
 await expect(btn('Ukloni snimak')).toBeVisible()
 await btn('Ukloni snimak').click()
 await expect(btn('Kreiraj projekat')).toBeDisabled()
 await dialog(()=>btn('Priloži snimak').click(),file)
 await btn('Kreiraj projekat').click()
 await page.locator('.pe').waitFor()
 await btn('Postavke titlova').click()
 await page.getByRole('tab',{name:'SRT'}).click()
 await page.getByLabel('Uvezi SRT').setInputFiles(join(repo,'apps/api/tests/fixtures/editing-example.srt'))
 await expect(page.locator('.cs-block')).toHaveCount(3)
 if(await btn('Postavke titlova').getAttribute('aria-pressed')!=='true')await btn('Postavke titlova').click()
 await page.getByRole('tab',{name:'SRT'}).click()
 await dialog(()=>page.getByRole('link',{name:'SRT',exact:true}).click(),out)
 await expect.poll(()=>existsSync(out)?readFileSync(out,'utf8'):'').toContain('Kako provjeriti')
 console.log('PASS native file cancel, open and SRT save with content')
 const prior=readFileSync(out,'utf8')
 const bytes=readFileSync(file)
 writeFileSync(out,'reels-disposable-test')
 await dialog(()=>page.getByRole('link',{name:'SRT',exact:true}).click(),out,'overwrite')
 await expect.poll(()=>existsSync(out)?readFileSync(out,'utf8'):'').toBe(prior)
 expect(readFileSync(file).equals(bytes)).toBe(true)
 console.log('PASS overwrite test SRT after confirmation and preserve input')
 await btn('Nazad na projekte').click()
 await page.keyboard.press('Control+,')
 await expect(btn('Sistem')).toBeVisible()
 console.log('PASS settings shortcut')
 await btn('Sistem').click()
 await btn('Izaberi folder').waitFor({timeout:60000})
 await dialog(()=>btn('Izaberi folder').click(),'cancel')
 await expect(page.locator('.set-row').filter({hasText:'Folder za preuzimanja'}).locator('small')).toBeVisible()
 expect(errors).toEqual([])
 console.log('PASS native folder cancel and prior default')
 const dest=join(scratch,'exports')
 mkdirSync(dest)
 await dialog(()=>btn('Izaberi folder').click(),dest)
 await expect(page.locator('.set-row').filter({hasText:'Folder za preuzimanja'}).locator('small')).toHaveText(dest)
 expect(JSON.parse(readFileSync(join(scratch,'profile','window.json'),'utf8')).folder).toBe(dest)
 expect(errors).toEqual([])
 console.log('PASS native folder select')
} catch(e){console.error(e);process.kill(pid,'SIGKILL');throw e}
finally{
 if(app.process().exitCode===null)await app.close().catch(e=>console.error(e.message))
 await rm(scratch,{recursive:true,force:true,maxRetries:30,retryDelay:500})
}
