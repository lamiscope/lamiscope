import {reply,endpoint} from '../src/guard.mjs'
import {validSignature} from '../src/signature.js'
import {lookupPool} from '../src/lookup-pool.mjs'
import {publicLookup} from '../src/lookup.mjs'
const pool=lookupPool(publicLookup,10000)
export default endpoint('transaction','POST',async(req,text)=>{
  const match=/^\s*\{\s*"signature"\s*:\s*"([1-9A-HJ-NP-Za-km-z]+)"\s*\}\s*$/.exec(text)
  if(!match||!validSignature(match[1]))return reply(400,{error:'input'})
  const id=req.headers.get('x-replay-page')
  const result=await pool.request(match[1],/^[0-9a-f-]{36}$/i.test(id??'')?id:null,req.signal)
  if(req.signal.aborted)return reply(499,{error:'cancelled'})
  if(result.status!==200)return reply(result.status,{error:result.error,reason:result.reason},result.retry?{'Retry-After':String(result.retry)}:{})
  return new Response(result.body,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
},256)
