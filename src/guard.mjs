import {createHash,randomUUID} from 'node:crypto'
export function reply(status,data,headers={}){
  return Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}})
}
// Counts starts per visitor so one person cannot use up everyone's reads. Vercel sets this header and
// a visitor cannot. The address is hashed, stays in this server's memory and is dropped after the window.
const salt=randomUUID()
export function perVisitor(max,window){
  const seen=new Map()
  // Returns 0 when allowed, or the wait in milliseconds.
  return req=>{
    const ip=req.headers.get('x-vercel-forwarded-for')
    if(!ip)return 0
    const now=Date.now(),id=createHash('sha256').update(salt+ip).digest('base64')
    for(const [k,l] of seen)if(l.at(-1)<=now-window)seen.delete(k)
    const list=(seen.get(id)??[]).filter(t=>t>now-window)
    if(list.length>=max)return list[0]+window-now
    list.push(now);seen.set(id,list)
    return 0
  }
}
export function endpoint(name,method,handler,max=0){
  return {async fetch(req){
    const url=new URL(req.url)
    const origins=new Set((process.env.ALLOWED_ORIGINS??'').split(',').map(s=>s.trim()).filter(Boolean))
    for(const k of ['VERCEL_URL','VERCEL_PROJECT_PRODUCTION_URL'])if(process.env[k])origins.add('https://'+process.env[k])
    const origin=req.headers.get('origin'),site=req.headers.get('sec-fetch-site')
    if(!origins.has(url.origin)||(origin&&origin!==url.origin)||(method==='POST'&&origin!==url.origin)||
      (site&&site!=='same-origin'&&site!=='none'))return reply(403,{error:'origin'})
    if(url.pathname!=='/api/'+name||url.search)return reply(400,{error:'input'})
    if(req.method!==method)return reply(405,{error:'method'},{Allow:method})
    if(req.signal.aborted)return reply(499,{error:'cancelled'})
    let text=''
    if(method==='POST'){
      if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get('content-type')||'')||req.headers.has('content-encoding'))
        return reply(415,{error:'input'})
      if(Number(req.headers.get('content-length'))>max)return reply(413,{error:'input'})
      if(!req.body)return reply(400,{error:'input'})
      try{
        const chunks=[]
        let n=0
        for await(const c of req.body){
          if((n+=c.length)>max)return reply(413,{error:'input'})
          chunks.push(c)
        }
        text=Buffer.concat(chunks).toString('utf8')
      }catch{return reply(400,{error:'input'})}
    }
    if(req.signal.aborted)return reply(499,{error:'cancelled'})
    try{return await handler(req,text)}
    catch{return reply(req.signal.aborted?499:502,{error:'provider'})}
  }}
}
