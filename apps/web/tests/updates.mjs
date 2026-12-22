import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign,createHash} from 'node:crypto'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import updates from '../desktop/updates.cjs'
const {privateKey,publicKey}=generateKeyPairSync('ed25519')
const bytes=Buffer.from('disposable test package')
const m={version:'0.2.0',platform:process.platform,arch:process.arch,url:'https://example.invalid/test',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
m.signature=sign(null,Buffer.from(JSON.stringify(Object.values(m))),privateKey).toString('base64')
test('authenticate before version decision',()=>{
 assert.equal(updates.validate(m,publicKey,'0.2.0'),false)
 assert.equal(updates.validate(m,publicKey,'0.1.0'),true)
 assert.equal(updates.validate(m,publicKey,'1.0.0'),false)
 assert.throws(()=>updates.validate({...m,version:'1.1.1'},publicKey,'0.1.0'),/potpis/)
 assert.throws(()=>updates.validate({...m,arch:'none'},publicKey,'0.1.0'),/manifest/)
})
test('mock HTTPS transfer, offline, abort, rejected content, progress and retry',async(t)=>{
 const dir=await mkdtemp(join(tmpdir(),'update-test-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const fetch=t.mock.method(globalThis,'fetch',async()=>{throw Error('offline')})
 const state=new AbortController(),log=[]
 const run=()=>updates.download(m,dir,state.signal,n=>log.push(n))
 await assert.rejects(run,/offline/)
 fetch.mock.mockImplementation(async()=>new Response(bytes.subarray(3)))
 await assert.rejects(run,/paketa/)
 fetch.mock.mockImplementation(async()=>new Response(Buffer.alloc(bytes.length)))
 await assert.rejects(run,/paketa/)
 fetch.mock.mockImplementation(async()=>new Response(bytes))
 const file=await run()
 assert.deepEqual(await readFile(file),bytes)
 assert.equal(log.at(-1),100)
 state.abort()
 await assert.rejects(run,{name:'AbortError'})
})
