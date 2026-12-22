// This component is absent from the installed UI. Do not count this as packaged coverage.
import { build } from 'esbuild'
import { chromium, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const web = fileURLToPath(new URL('../', import.meta.url))
const result = await build({
  stdin: {
    loader: 'tsx', resolveDir: web,
    contents: `
      import {createRoot} from 'react-dom/client'
      import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
      import {Versions} from './src/aimodel'
      const transcript=['Prvi','Srednji','Zadnji','Ručni'].map((text,i)=>({
        id:i===3?'edited':'v'+i, label:text, created:100+i,
        version:'v0', modified:true, segments:[{id:1,text}]
      }))
      createRoot(document.querySelector('main')).render(
        <QueryClientProvider client={new QueryClient()}>
          <Versions p={{id:'qa',transcript}} report={message=>document.querySelector('output').textContent=message}/>
        </QueryClientProvider>
      )
    `,
  },
  jsx:'automatic',bundle:true,write:false,minify:true,
  define:{'process.env.NODE_ENV':'"production"'},
})
const executablePath = [process.env.REELS_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(x=>x&&existsSync(x))
const browser=await chromium.launch({executablePath})
try{
  const page=await browser.newPage()
  const errors=[],requests=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/*',route=>{
    const r=route.request(),path=new URL(r.url()).pathname
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<main></main><output></output>'})
    if(path==='/api/session')return route.fulfill({json:{token:'test'}})
    requests.push([r.method(),path])
    return route.fulfill({json:{}})
  })
  await page.goto('http://127.0.0.1/')
  await page.addScriptTag({content:result.outputFiles[0].text})
  const first=page.getByLabel('Prva verzija'),second=page.getByLabel('Druga verzija')
  await expect(page.locator('.versions li')).toHaveCount(3)
  await expect(page.locator('.versions li.active button')).toHaveCount(0)
  for(const field of [first,second]){
    const other=field===first?second:first
    await other.selectOption('v0')
    for(const [id,label] of [['v0','Prvi'],['v1','Srednji'],['v2','Zadnji'],['edited','Ručni']]){
      await field.selectOption(id)
      await expect(field).toHaveValue(id)
      await expect(page.locator('.compare-list li')).toHaveCount(id==='v0'?0:1)
      if(id!=='v0')await expect(page.locator('.review-diff')).toContainText(label)
    }
  }
  console.log('PASS isolated comparison menus, first middle last and edited options')
  for(const [button,method,path,notice] of [
    [page.getByRole('button',{name:'Nastavi s ovom'}).first(),'POST','v1/activate','Nastavljate sa verzijom V2'],
    [page.getByRole('button',{name:/Obriši V3/}),'DELETE','v2','Verzija obrisana.'],
  ]){
    const before=requests.length
    page.once('dialog',d=>d.dismiss())
    await button.click()
    expect(requests).toHaveLength(before)
    page.once('dialog',d=>d.accept())
    await button.click()
    await expect(page.locator('output')).toContainText(notice)
    expect(requests.slice(before)).toEqual([[method,'/api/projects/qa/versions/'+path]])
  }
  expect(errors).toEqual([])
  console.log('PASS isolated activation and deletion confirmation, intercepted routes')
}finally{await browser.close()}
