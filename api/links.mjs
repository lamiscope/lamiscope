import {reply,endpoint,perVisitor} from '../src/guard.mjs'
import {validKey} from '../src/signature.js'
import {links} from '../src/links.mjs'
import {provider,publicHost} from '../src/upstream.mjs'
import {memoryCache} from '../src/cache.mjs'
// Results live in this process. Swap in a shared cache with the same get and set to run several servers.
const cache=memoryCache(),jobs=new Map()
// Lookups cost provider credits. The count lives in the cache, so with a shared
// cache it can run slightly over when several servers add to it at once.
const cap=Number(process.env.LAMI_LINK_CREDITS_PER_DAY)||20000
// Only coins without a saved result count, because only those cost credits.
const visitor=perVisitor(10,3600000)
let mine=0,date=''
async function spend(n){
  const today=new Date().toISOString().slice(0,10),key='spent:'+today
  if(date!==today){date=today;mine=0}
  let total=0
  try{total=Number(await cache.get(key))||0}catch{}
  if(Math.max(total,mine)+n>cap)throw Error('budget')
  mine+=n
  await cache.set(key,Math.max(total+n,mine),{ttl:172800,name:'lamiscope'}).catch(()=>{})
}
export default endpoint('links','POST',async(req,text)=>{
  let mint
  try{
    const input=JSON.parse(text)
    if(!input||Object.keys(input).join()!=='mint'||!validKey(input.mint))throw Error()
    mint=input.mint
  }catch{return reply(400,{error:'input'})}
  if(provider()===publicHost)return reply(503,{error:'off'})
  const saved=await cache.get('m:'+mint).catch(()=>null)
  if(saved)return reply(200,saved)
  let job=jobs.get(mint)
  if(!job){
    const pause=visitor(req)
    if(pause)return reply(429,{error:'visitor'},{'Retry-After':String(Math.ceil(pause/1000))})
    if(jobs.size>=4)return reply(429,{error:'busy',retry:5},{'Retry-After':'5'})
    job=links(mint,AbortSignal.timeout(13000),{cache,spend}).then(async data=>{
      if(!data.failed&&data.named)await cache.set('m:'+mint,data,{ttl:600,name:'lamiscope'}).catch(()=>{})
      return [200,data]
    },e=>e.message==='noMint'?[404,{error:'noMint'}]:e.message==='budget'?[429,{error:'budget'}]:[502,{error:'provider'}]).finally(()=>jobs.delete(mint))
    jobs.set(mint,job)
  }
  const [status,data]=await job
  return reply(status,data)
},200)
