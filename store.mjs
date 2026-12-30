import { DatabaseSync } from 'node:sqlite'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

const home = path.resolve(process.env.BLOODDISK_HOME || path.join(process.env.LOCALAPPDATA,'BloodDisk'))
fs.mkdirSync(home,{recursive:true})
const file = path.join(home,'index.sqlite')
const db = new DatabaseSync(file)
db.exec("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS snapshot(meta TEXT); CREATE TABLE IF NOT EXISTS nodes(path TEXT PRIMARY KEY,parent TEXT,kind TEXT,bytes INTEGER,modified INTEGER,category TEXT,nested INTEGER)")
export const summary = () => JSON.parse(db.prepare('SELECT meta FROM snapshot').get()?.meta || 'null')
export const status = {running:false, count:0, error:''}
let child
export function cancel(){
  if(status.running){ status.cancelled=true; child?.kill() }
}

export async function scan(input){
  if(status.running) throw Error('Scan already running')
  if(!input || /^(?:[\\/]{2}|[a-z]:$)/i.test(input)) throw Error('Choose a local folder or drive root such as C:\\')
  const root=path.resolve(input)
  if(!/^[a-z]:\\/i.test(root) || !fs.lstatSync(root).isDirectory()) throw Error('Expected a local directory')
  if(root.toLowerCase()===home.toLowerCase()) throw Error('Choose a folder outside the index directory')
  const writer = new DatabaseSync(file)
  const start=Date.now()
  Object.assign(status,{running:true,count:0,error:'',cancelled:false,root})
  try{
    writer.exec('BEGIN IMMEDIATE; DROP INDEX IF EXISTS children; DROP INDEX IF EXISTS sizes; DROP INDEX IF EXISTS tools; DELETE FROM nodes; DELETE FROM snapshot')
    const insert=writer.prepare('INSERT INTO nodes VALUES(?,?,?,?,?,?,?)')
    const meta={scan_id:randomUUID(),root,files:0,folders:0,skipped:0,unreadable:0,review_bytes:0,bytes:0}
    child=spawn(path.join(import.meta.dirname,'scanner.exe'),[root,home.replace(/[A-Z]/g,c=>c.toLowerCase())],{windowsHide:true,stdio:['ignore','pipe','inherit']})
    const done=once(child,'exit').catch(e=>[e.message])
    let last
    for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
      const r=JSON.parse(line)
      insert.run(r.path,r.path===root?null:path.dirname(r.path),r.kind,r.bytes,r.modified,r.group,Number(r.nested))
      if(r.kind==='file') meta.files++
      else if(r.kind==='dir'){
        if(r.path!==root) meta.folders++
        if(r.group && !r.nested) meta.review_bytes+=r.bytes
      }else meta[r.kind]++
      status.count++
      last=r
      if(status.count%8192===0) await new Promise(resolve=>setImmediate(resolve))
    }
    const [code]=await done
    if(status.cancelled) throw Error('Scan cancelled')
    if(code!==0 || last?.path!==root || last.kind!=='dir') throw Error('Scan incomplete or root inaccessible. Scanner exit '+code)
    meta.bytes=last.bytes
    try{
      const disk=fs.statfsSync(root)
      meta.volume_bytes=disk.blocks*disk.bsize
      meta.available_bytes=disk.bavail*disk.bsize
    }catch{ /* Folder totals are still useful if the volume disappeared. */ }
    writer.exec("CREATE INDEX children ON nodes(parent,bytes DESC); CREATE INDEX sizes ON nodes(kind,bytes DESC); CREATE INDEX tools ON nodes(bytes DESC) WHERE category<>'' AND nested=0")
    meta.scanned_at=new Date().toISOString()
    meta.elapsed_ms=Date.now()-start
    writer.prepare('INSERT INTO snapshot VALUES(?)').run(JSON.stringify(meta))
    writer.exec('COMMIT')
    return meta
  }catch(e){
    child?.kill()
    status.error=e.message
    throw e
  }finally{
    writer.close()
    child=null
    status.running=false
  }
}

const notes={
 'Python bytecode':'Usually regenerated on import. Check for source files first.',
 'Pytest cache':'Check whether you need the last test results.',
 'Next.js output':'Verify this is rebuildable output and no production server uses it.',
 'Node dependencies':'Check the lockfile, local changes and registry access before reinstalling.',
 'Python environment':'Verify the project has a complete dependency list and can be recreated.'
}
export function query(mode,{folder,q='',limit=50,offset=0}={}){
  const meta=summary()
  if(!meta) throw Error('Run a scan first')
  if(!Number.isInteger(limit)||limit<1||limit>1000||!Number.isSafeInteger(offset)||offset<0) throw Error('Use limit 1–1000 and a nonnegative offset')
  let where, params=[], selected
  switch(mode){
    case 'tree':
      selected=db.prepare("SELECT * FROM nodes WHERE path=? AND kind='dir'").get(folder?path.resolve(folder):meta.root)
      if(!selected) throw Error('Folder not in snapshot. Use its exact spelling.')
      where='parent=?'; params=[selected.path]; break
    case 'largest': where="kind='file'";break
    case 'folders': where="kind='dir' AND parent IS NOT NULL";break
    case 'developers': case 'cleanup': where="category<>'' AND nested=0";break
    case 'issues': where="kind IN ('unreadable','skipped')";break
    case 'search':
      if(!q.trim()) throw Error('Enter a search term')
      where='instr(lower(path),lower(?))>0';params=[q];break
    default: throw Error('Unknown query')
  }
  const items=db.prepare('SELECT * FROM nodes WHERE '+where+' ORDER BY bytes DESC,path LIMIT ? OFFSET ?').all(...params,limit+1,offset)
  const more=items.length>limit
  if(more) items.pop()
  for(const item of items){
    delete item.nested
    if(item.category){
      item.risk=['Python bytecode','Pytest cache'].includes(item.category)?'low':'review'
      item.recommendation=notes[item.category] || 'Inspect the contents and use the owning tool to manage its data.'
    }
  }
  return {scan_id:meta.scan_id,selected,items,more,offset}
}
export function close(){db.close()}
