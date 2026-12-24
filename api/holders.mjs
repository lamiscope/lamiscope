import {reply,endpoint,perVisitor} from '../src/guard.mjs'
import {validKey} from '../src/signature.js'
import {holders} from '../src/holders.mjs'
const reads=new Map(),attempts=[]
const visitor=perVisitor(30,60000)
let active=0,until=0
const retryIn=(error,ms)=>{const retry=Math.max(1,Math.ceil(ms/1000));return reply(429,{error,retry},{'Retry-After':String(retry)})}
export default endpoint('holders','POST',async(req,text)=>{
  let mint,include
  try{
    const input=JSON.parse(text)
    if(!input||Object.keys(input).some(k=>!['mint','include'].includes(k)))throw Error()
    ;({mint,include=[]}=input)
    if(!validKey(mint)||!Array.isArray(include)||include.length>45||!include.every(validKey))throw Error()
    include=[...new Set(include)].sort()
  }catch{return reply(400,{error:'input'})}
  const pause=visitor(req)
  if(pause)return retryIn('visitor',pause)
  const now=Date.now(),id=mint+include.join()
  for(const [k,r] of reads)if(r.end&&now-r.end>5000)reads.delete(k)
  // People watching the same coin share one read for five seconds.
  let job=reads.get(id)
  if(!job){
    while(attempts.length&&attempts[0]<now-60000)attempts.shift()
    if(now<until)return retryIn('cooldown',until-now)
    if(active>=6)return retryIn('busy',2000)
    if(attempts.length>=120)return retryIn('limit',attempts[0]+60000-now)
    attempts.push(now);active++
    job={}
    job.done=holders(mint,include,AbortSignal.timeout(13000)).then(data=>({status:200,data}),e=>{
      if(e.message==='rate'){until=Date.now()+20000;return {status:429,data:{error:'rate',retry:20}}}
      if(e.message==='noMint')return {status:404,data:{error:'noMint'}}
      return {status:502,data:{error:['TimeoutError','AbortError'].includes(e.name)?'timeout':e.message==='record'?'record':'provider'}}
    }).then(r=>{active--;job.end=Date.now();if(r.status!==200)reads.delete(id);return r})
    reads.set(id,job)
  }
  const {status,data}=await job.done
  return reply(status,data,status===429?{'Retry-After':String(data.retry)}:{})
},2600)
