// One place that chooses the Solana RPC. HELIUS_API_KEY is optional and server only.
// Its value goes into the request URL and nowhere else: not logs, errors or replies.
export const publicHost='api.mainnet-beta.solana.com'
const helius='mainnet.helius-rpc.com'
const key=()=>/^[\w-]{20,80}$/.test(process.env.HELIUS_API_KEY??'')?process.env.HELIUS_API_KEY:null
export const provider=()=>key()?helius:publicHost
export async function post(body,signal){
  const send=url=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body,redirect:'error',signal})
  const k=key()
  if(k){
    try{
      const r=await send('https://'+helius+'/?api-key='+k)
      if(![401,403,429].includes(r.status)&&r.status<500)return r
      await r.body?.cancel()
    }catch{signal?.throwIfAborted()}
  }
  return send('https://'+publicHost)
}
// Public names for up to 100 addresses. Only Helius has these, so there is no fallback.
export async function named(addresses,signal){
  const k=key()
  if(!k)throw Error('off')
  const r=await fetch('https://api.helius.xyz/v1/wallet/batch-identity?api-key='+k,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({addresses}),redirect:'error',signal})
  if(!r.ok){await r.body?.cancel();throw Error('provider')}
  const text=await r.text()
  if(text.length>262144)throw Error('size')
  return JSON.parse(text)
}
