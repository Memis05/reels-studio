import ts from 'typescript'
import {readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const dir='../../docs/qa'
mkdirSync(dir,{recursive:true})
const header='id,screen,control,action,state,preconditions,steps,expected,platform,arch,build,viewport,method,test_id,actual,status,errors,evidence,issue,retest'
const entries=[header], ids=new Map()
function record(screen,control,action,state,expected,ref){
  const hash=createHash('sha256').update(JSON.stringify([screen,control,action])).digest('hex').slice(0,10)
  const count=(ids.get(hash)||0)+1
  ids.set(hash,count)
  const id=screen+'-'+hash+'-'+count
  for(const [os,cpu] of [['Windows','x64'],['macOS','arm64'],['macOS','x64']]){
    const row=[id,screen,control,action,state,'Disposable project',action,expected,os,cpu,'installed','1366x768','source',id,'','NOT RUN','',ref,'','']
    entries.push(row.map(v=>'"'+v.replaceAll('"','""')+'"').join(','))
  }
}
for(const file of readdirSync('src').filter(f=>f.endsWith('.tsx'))){
  const s=ts.createSourceFile(file,readFileSync('src/'+file,'utf8'),ts.ScriptTarget.Latest,true)
  const str=n=>n.getText(s).replace(/\s+/g,' ').slice(0,120)
  function visit(n){
    const ref='apps/web/src/'+file+':'+(s.getLineAndCharacterOfPosition(n.getStart(s)).line+1)
    const screen=file.split('.')[0]
    if(ts.isJsxOpeningElement(n)||ts.isJsxSelfClosingElement(n)){
      const tag=str(n.tagName)
      const a=Object.fromEntries(n.attributes.properties.filter(p=>p.name).map(p=>[str(p.name),p.initializer?str(p.initializer):'true']))
      const label=a['aria-label']||a.title||a.placeholder||a.name||a.label||n.parent.children?.map(str).join(' ').slice(0,70)||a.className||''
      const acts=Object.keys(a).filter(k=>/^on[A-Z]/.test(k))
      if(!acts.length && /^(a|input|button|textarea|select|option|video|canvas|summary|Button)$/.test(tag)) acts.push('activate')
      for(const k of acts) record(screen,tag+' '+(a.type||'')+' '+label,k,a.disabled||a['aria-pressed']||'visible',a[k]||a.href||a.value||tag,ref)
    }else if(ts.isIfStatement(n)&&/\.key\b/.test(str(n.expression)))record(screen,str(n.expression),'keyboard','focused',str(n.thenStatement),ref)
    ts.forEachChild(n,visit)
  }
  visit(s)
}
writeFileSync(dir+'/UI_CONTROLS.csv',entries.join('\n')+'\n')
console.log((entries.length-1)/3,'source actions')
