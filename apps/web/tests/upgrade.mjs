import {expect} from '@playwright/test'
import {launch} from './desktop.mjs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {mkdirSync,existsSync,writeFileSync,readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
const root=fileURLToPath(new URL('../../../',import.meta.url))
const scratch=join(root,'output','upgrade-qa')
mkdirSync(scratch,{recursive:true})
const env={...process.env,REELS_STORAGE:join(scratch,'data')}
const {app,page,errors}=await launch(root,scratch,env)
const record=join(scratch,'id.txt')
try{
 const version=await app.evaluate(({app})=>app.getVersion())
 console.log('Version',version)
 expect(version).toBe(process.argv[2])
 if(process.argv[3]==='create'){
 if(existsSync(record))throw Error('Test profile exists')
 await page.getByLabel('Naziv projekta').fill('Zadržani projekat')
 await page.getByRole('button',{name:'Kreiraj projekat'}).click()
 await expect(page.getByRole('heading',{name:'Zadržani projekat'})).toBeVisible()
 writeFileSync(record,new URL(page.url()).hash.slice(1))
 }else{
 const id=readFileSync(record,'utf8')
 await page.getByRole('list',{name:'Svi projekti'}).getByText('Zadržani projekat').click()
 if(process.argv[3]!=='verify-media')await expect(page.getByRole('heading',{name:'Zadržani projekat'})).toBeVisible()
 expect(new URL(page.url()).hash).toBe('#'+id)
 const file=join(scratch,'Glas.mp4')
 if(process.argv[3]==='attach'){
   execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=320x180:r=12','-t','6','-c:v','libx264',file])
   const dataTransfer=await page.evaluateHandle(buffer=>{
     const data=new DataTransfer()
     data.items.add(new File([Uint8Array.from(atob(buffer),c=>c.charCodeAt(0))],'Glas.mp4',{type:'video/mp4'}))
     return data
   },readFileSync(file).toString('base64'))
   await page.locator('.drop').dispatchEvent('dragover',{dataTransfer})
   await page.locator('.drop').dispatchEvent('drop',{dataTransfer})
 }
 if(['attach','verify-media'].includes(process.argv[3])){
   await expect(page.locator('.pe')).toBeVisible({timeout:20000})
   const p=await page.evaluate(async id=>await(await fetch('/api/projects/'+id)).json(),id)
   const media=readFileSync(join(env.REELS_STORAGE,'projects',id,p.media.file))
   expect(media.equals(readFileSync(file))).toBe(true)
   expect(p.media.sha256).toBe(createHash('sha256').update(media).digest('hex'))
   console.log('PASS original bytes and hash',version)
 }
 }
 expect(errors).toEqual([])
 console.log('PASS persistent project identity',version)
}finally{await app.close()}
