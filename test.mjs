import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawnSync} from 'node:child_process'
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'blooddisk-test-'))
const root=path.join(temp,'test folder')
process.env.BLOODDISK_HOME=path.join(temp,'db')
const {scan,query,summary,cancel}=await import('./store.mjs')
function put(rel,length){
 const p=path.join(root,rel)
 fs.mkdirSync(path.dirname(p),{recursive:true})
 fs.writeFileSync(p,Buffer.alloc(length))
}
try{
 put('a/node_modules/.next/output',37)
 put('a/node_modules/package.json',5)
 put('b/__pycache__/main.pyc',23)
 put('c/éléphant 🌱.dat',150)
 put('zero',0)
 fs.mkdirSync(path.join(root,'empty'))
 let links=0
 try{fs.symlinkSync(path.join(root,'a'),path.join(root,'junction'),'junction');links++}
 catch(e){if(!['EPERM','EACCES'].includes(e.code))throw e;console.log('Junction creation unavailable')}
 const m=await scan(root)
 assert.equal(m.bytes,215)
 assert.equal(m.skipped,links)
 assert.equal(m.files,5)
 assert.equal(m.review_bytes,65)
 assert.equal(query('cleanup').items.length,2)
 assert.equal(query('tree').items.reduce((n,x)=>n+x.bytes,0),215)
 assert.equal(query('tree',{folder:path.join(root,'empty')}).items.length,0)
 assert.equal(query('largest').items[0].bytes,150)
 assert.equal(query('search',{q:'🌱'}).items.length,1)
 assert.equal(query('issues').items.length,links)
 const cli=(...args)=>JSON.parse(spawnSync(process.execPath,[path.join(import.meta.dirname,'app.mjs'),...args,'--json'],{encoding:'utf8'}).stdout)
 assert.equal(cli('summary').scan_id,m.scan_id)
 assert.equal(cli('largest','--limit','1','--offset','1').items[0].bytes,37)
 assert.ok(cli('scan',path.join(root,'missing')).error)
 assert.equal(summary().scan_id,m.scan_id)
 const pending=scan(root)
 cancel()
 await assert.rejects(pending,/cancelled/)
 assert.equal(summary().scan_id,m.scan_id)
 console.log('Totals, Unicode, nested review, CLI, pagination and rollback passed. Junctions tested',links)
 const count=Number(process.argv[2]||2000)
 for(let i=0;i<count;i++)put('stress/'+Math.floor(i/200)+'/item-'+i+'.bin',i%128)
 const next=await scan(root)
 assert.equal(next.files,count+5)
 assert.equal(next.bytes,215+Math.floor(count/128)*8128+(count%128)*(count%128-1)/2)
 assert.equal(query('largest',{limit:100}).items.length,100)
 console.log('Measured',next.files,'files in',next.elapsed_ms,'ms')
}finally{
 // Release the SQLite reader before deleting this run's own temporary fixture.
 const {close}=await import('./store.mjs')
 close()
 if(path.dirname(temp)===path.resolve(os.tmpdir())&&path.basename(temp).startsWith('blooddisk-test-'))
   fs.rmSync(temp,{recursive:true,force:true,maxRetries:3})
}
