import {scan,cancel,status,summary,query} from './store.mjs'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {readFileSync} from 'node:fs'
import path from 'node:path'

const args=process.argv.slice(2)
const json=args.includes('--json')
const help='blooddisk scan <folder> | summary | tree [folder] | largest | folders | developers | cleanup suggest | issues | search <text> | dashboard [--no-open]\nOptions  --json  --limit 1..1000  --offset N'
const options={}
const words=[]
for(let i=0;i<args.length;i++){
  const a=args[i]
  if(a==='--limit'||a==='--offset') options[a.slice(2)]=Number(args[++i])
  else if(!['--json','--no-open'].includes(a)) words.push(a)
}
const [cmd='dashboard',value]=words
process.on('SIGINT',()=>{cancel();process.exit(130)})
function serve(){
  const key=randomUUID()
  const html=readFileSync(new URL('index.html',import.meta.url),'utf8')
  const server=createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
    res.setHeader('Referrer-Policy','no-referrer')
    const host='127.0.0.1:'+server.address().port
    if(req.headers.host!==host){res.writeHead(403).end();return}
    if(req.url==='/'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);return}
    if(req.method!=='POST'||req.headers['x-blooddisk']!==key||req.headers.origin!=='http://'+host){res.writeHead(403).end();return}
    let payload=''
    req.setEncoding('utf8')
    req.on('data',chunk=>{payload+=chunk;if(payload.length>131072)req.destroy()})
    req.on('end',()=>{
      res.setHeader('Content-Type','application/json')
      try{
        const data=JSON.parse(payload)
        if(req.url==='/scan'){
          if(status.running)throw Error('Scan in progress')
          if(!/^[a-z]:[\\/]/i.test(data.root))throw Error('Enter a full local path')
          status.error=''
          scan(data.root).catch(e=>{status.error=e.message})
        }else if(req.url==='/cancel')cancel()
        else if(req.url==='/query'){res.end(JSON.stringify(query(data.mode,data)));return}
        else if(req.url!=='/status')throw Error('Unknown endpoint')
        res.end(JSON.stringify({status,meta:summary()}))
      }catch(e){res.writeHead(400).end(JSON.stringify({error:e.message}))}
    })
  })
  server.listen(0,'127.0.0.1',()=>{
    const url='http://127.0.0.1:'+server.address().port+'/#'+key
    if(process.parentPort){
      process.parentPort.postMessage({url})
      process.parentPort.on('message',({data})=>{
        if(data==='shutdown'){
          cancel()
          server.close()
          const finish=setInterval(()=>{
            if(!status.running){clearInterval(finish);process.exit(0)}
          },50)
        }
      })
      return
    }
    console.log(url+'\nPress Ctrl+C to stop BloodDisk.')
    if(!args.includes('--no-open'))spawn('explorer.exe',[url],{windowsHide:true}).on('error',()=>console.error('Open the URL above.'))
  })
}
try{
  if(cmd==='dashboard')serve()
  else if(['help','-h','--help'].includes(cmd))console.log(help)
  else{
    if(words.length>2 || (cmd==='cleanup'&&value!=='suggest') || (value&&!['search','scan','cleanup','tree'].includes(cmd)))throw Error(help)
    if(cmd==='tree')options.folder=value
    if(cmd==='search')options.q=value
    const timer=cmd==='scan'&&!json?setInterval(()=>console.error(status.count+' entries scanned'),1500):null
    let result
    try{result=cmd==='scan'?await scan(value):cmd==='summary'?summary():query(cmd,options)}
    finally{clearInterval(timer)}
    if(!result)throw Error('Run a scan first')
    if(json) console.log(JSON.stringify(result))
    else if(result.items){
      for(const item of result.items)console.log(String(item.bytes).padStart(15),item.kind,item.path,item.category,item.recommendation||'')
      if(!result.items.length)console.log('No matches')
      if(result.more)console.log('Next page --offset '+(result.offset+result.items.length))
    }else console.table(result)
  }
}catch(e){
  const error=e.message
  if(json)console.log(JSON.stringify({error}))
  else console.error(error)
  process.exitCode=1
}
