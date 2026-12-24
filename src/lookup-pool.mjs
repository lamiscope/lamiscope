import {parseRecord,validateRecord} from './transaction.js'

const unavailable = 'Transaction unavailable. It may be on another network, still awaiting finalization, or outside the provider’s history.'
const unsupported = 'This transaction version is unsupported. Replay handles legacy, v0 and v1 transactions.'
const fail = (status,reason,error,retry) => ({status,reason,error,retry})
const invalid = () => fail(502,'incomplete','Incomplete transaction data.')
const limited = retry => fail(429,'provider','RPC limit reached. Try the sample or retry later.',retry)
const tooLarge = () => fail(502,'large','Record too large to display.')

export function resultCache(maxBytes=8*1024*1024){
  const records=new Map()
  let bytes=0
  function remove(key){
    bytes-=records.get(key)?.body?.length??0
    records.delete(key)
  }
  return {
    sweep(now){for(const [key,item] of records)if(item.until<=now)remove(key)},
    get size(){return records.size},
    read(key){
      const entry=records.get(key)
      if(!entry)return
      remove(key)
      if(entry.until<=Date.now())return
      records.set(key,entry)
      bytes+=entry.body?.length??0
      return entry.body?{status:200,body:entry.body}:fail(404,'missing',unavailable)
    },
    put(key,body){
      const size=body?.length??0
      if(size>Math.min(1024*1024,maxBytes))return
      remove(key)
      while(records.size>=32||size+bytes>maxBytes)remove(records.keys().next().value)
      records.set(key,{body,until:Date.now()+(body?300000:6000)})
      bytes+=size
    }
  }
}

export function lookupPool(run,timeoutMs){
  const cache=resultCache(), pending=new Map(), attempts=[]
  let cooldown=0
  function expire(){
    const now=Date.now()
    while(attempts.length&&attempts[0].at<=now-60000)attempts.shift()
    cache.sweep(now)
  }
  const sweep=setInterval(expire,5000)
  sweep.unref()
  const wait=until=>Math.max(1,Math.ceil((until-Date.now())/1000))
  async function resolve(signature,signal){
    try{
      signal.throwIfAborted()
      const tx=await run(signature,signal)
      signal.throwIfAborted()
      if(tx===null){
        cache.put(signature,null)
        return fail(404,'missing',unavailable)
      }
      if(Number.isInteger(tx?.version)&&tx.version>1)return fail(422,'version',unsupported)
      let body
      try{
        body=Buffer.from(JSON.stringify(tx,(_,v)=>typeof v==='bigint'?JSON.rawJSON(String(v)):v))
        if(body.length>2*1024*1024)return tooLarge()
        validateRecord(parseRecord(body.toString()),signature)
      }catch(e){return e.message?.startsWith('Record too large')?tooLarge():invalid()}
      cache.put(signature,body)
      return {status:200,body}
    }catch(e){
      const code=e?.rpcCode??e?.httpStatus??e?.cause
      if(signal.aborted||e?.name==='TimeoutError'||e?.kind==='timeout'||code===504)
        return fail(504,'timeout','RPC lookup timed out.')
      if(code===401||code===403)return fail(502,'denied','RPC provider denied access.')
      if(code===-32015)return fail(422,'version',unsupported)
      if([429,-32005].includes(code)||e?.httpStatus===429||['rate_limited','credits_exhausted'].includes(e?.kind)){
        if(e.retrySeconds)cooldown=Math.max(cooldown,Date.now()+1000*e.retrySeconds)
        return limited(e.retrySeconds)
      }
      if(code==='large')return tooLarge()
      if(Number.isInteger(code)&&code>=500)return fail(502,'upstream','RPC service error.')
      if(e instanceof SyntaxError||code==='malformed')return fail(502,'malformed','Malformed RPC reply.')
      if(e instanceof TypeError||e?.kind==='network')return fail(502,'network','RPC connection interrupted.')
      return fail(502,'failed','Mainnet lookup failed. Try again later.')
    }
  }
  function stop(key,job){
    if(pending.get(key)!==job)return
    pending.delete(key)
    job.controller.abort()
  }
  return {
    close(){clearInterval(sweep);for(const [key,job] of pending)stop(key,job)},
    async request(signature,page,requestSignal){
      requestSignal.throwIfAborted()
      const cached=cache.read(signature)
      if(cached)return cached
      let job=pending.get(signature)
      if(!job){
        const now=Date.now()
        if(now<cooldown)return limited(wait(cooldown))
        expire()
        // Page budgets improve fairness between local tabs. The global caps
        // remain authoritative even if a client omits or rotates its identifier.
        if(attempts.length>=30)return fail(429,'local','Server lookup limit reached.',wait(attempts[0].at+60000))
        if(pending.size>=3)return fail(429,'busy','Three lookups are running. Retry shortly.')
        if(page){
          const recent=attempts.filter(a=>a.page===page)
          if(recent.length>=15)return fail(429,'page','Page lookup limit reached.',wait(recent[0].at+60000))
          if([...pending.values()].filter(j=>j.page===page).length>=2)return fail(429,'pageBusy','Two lookups are running on this page.')
        }
        attempts.push({at:now,page})
        const controller=new AbortController()
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(timeoutMs)])
        job={controller,page,waiters:0}
        pending.set(signature,job)
        job.promise=resolve(signature,signal).finally(()=>{
          if(pending.get(signature)===job)pending.delete(signature)
        })
      }
      job.waiters++
      function leave(){
        if(--job.waiters===0)stop(signature,job)
      }
      requestSignal.addEventListener('abort',leave,{once:true})
      try{return await job.promise}
      finally{requestSignal.removeEventListener('abort',leave)}
    }
  }
}
