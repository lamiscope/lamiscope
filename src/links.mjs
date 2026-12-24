// Who first sent SOL to the largest wallets, and which addresses have public names.
// The server picks the addresses from its own holder read, so a visitor cannot choose what is looked up.
// A shared first funder is a fact about a payment. It is not proof that one person owns the wallets.
import {validKey} from './signature.js'
import {read as rpc,holders,onCurve} from './holders.mjs'
import {named} from './upstream.mjs'
const sol='So11111111111111111111111111111111111111111',day=86400
export const checked=25,busyAt=50
const text=(v,n)=>typeof v==='string'&&v.trim()?v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,n)||null:null
export function readName(x){
  const name=text(x?.name,48)
  return name?{name,category:text(x.category,40)}:null
}
// First incoming transfer of SOL. An empty history is an answer, not a failure.
export function readFunding(result,owner){
  if(!Array.isArray(result?.data))throw Error('record')
  const t=result.data[0]
  if(!t)return {from:null}
  if(!validKey(t.fromUserAccount)||t.toUserAccount!==owner||t.fromUserAccount===owner||!/^\d{1,20}$/.test(t.amount)||!Number.isSafeInteger(t.blockTime)||!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(t.signature))throw Error('record')
  return {from:t.fromUserAccount,lamports:t.amount,at:t.blockTime,signature:t.signature}
}
// Exchanges and services fund strangers, so only an unnamed wallet or a named person can link two holders.
export function sourceKind(from,name){
  if(name)return /exchange/i.test(name.category??'')?'exchange':/individual|opinion leader/i.test(name.category??'')?'wallet':'service'
  return onCurve(from)?'wallet':'program'
}
export function group(funding,listed=new Set()){
  const by=new Map()
  for(const [owner,f] of Object.entries(funding))if(f.from&&f.kind==='wallet')by.set(f.from,[...(by.get(f.from)??[]),owner])
  return [...by].filter(([from,owners])=>owners.length>1||listed.has(from)).map(([from,owners])=>({from,owners}))
}
async function each(list,size,run){
  for(let i=0;i<list.length;i+=size)await Promise.all(list.slice(i,i+size).map(run))
}
export async function links(mint,signal,{cache,spend,ask=rpc,names=named}){
  const get=async k=>{try{return await cache.get(k)}catch{return null}},set=(k,v,ttl)=>cache.set(k,v,{ttl,name:'lamiscope'}).catch(()=>{})
  const d=await holders(mint,[],signal,ask),listed=d.rows.filter(r=>r.rank&&r.amount!=null)
  const wallets=listed.filter(r=>r.kind==='wallet').slice(0,checked).map(r=>r.owner)
  const funding={},label={}
  let failed=0
  await each(wallets,13,async owner=>{
    let f=await get('f:'+owner)
    if(!f){
      try{
        await spend(10)
        f=readFunding(await ask('getTransfersByAddress',[owner,{direction:'in',mint:sol,sortOrder:'asc',limit:1}],signal),owner)
        await set('f:'+owner,f,f.from?30*day:day/24)
      }catch(e){signal.throwIfAborted();if(e.message==='budget')throw e;failed++;return}
    }
    funding[owner]=f
  })
  const all=[...new Set([...listed.map(r=>r.owner),...Object.values(funding).map(f=>f.from).filter(Boolean)])],missing=[]
  await Promise.all(all.map(async k=>{const n=await get('n:'+k);if(n)label[k]=n.name?n:null;else missing.push(k)}))
  let named=true
  for(let i=0;i<missing.length;i+=100){
    const part=missing.slice(i,i+100)
    try{
      await spend(100)
      const list=await names(part,signal)
      if(!Array.isArray(list)||list.length!==part.length)throw Error('record')
      await Promise.all(part.map((k,j)=>{
        if(list[j]?.address!==k)throw Error('record')
        const n=readName(list[j]);label[k]=n
        return set('n:'+k,n??{name:null},n?7*day:day)
      }))
    }catch(e){signal.throwIfAborted();if(e.message==='budget')throw e;named=false}
  }
  for(const f of Object.values(funding))if(f.from){f.name=label[f.from]?.name??null;f.kind=label[f.from]===undefined?'unknown':sourceKind(f.from,label[f.from])}
  // A wallet that pays many others may be a service, a bot or one busy operator. The page says which count it saw.
  const groups=group(funding,new Set(listed.map(r=>r.owner)))
  await each(groups,8,async g=>{
    g.recent=await get('b:'+g.from)
    if(g.recent!=null)return
    try{
      await spend(10)
      const r=await ask('getTransfersByAddress',[g.from,{direction:'out',mint:sol,limit:100}],signal)
      if(!Array.isArray(r?.data))throw Error('record')
      g.recent=new Set(r.data.map(t=>t.toUserAccount).filter(Boolean)).size
      await set('b:'+g.from,g.recent,day)
    }catch(e){signal.throwIfAborted();if(e.message==='budget')throw e;g.recent=null}
  })
  for(const g of groups)g.busy=g.recent==null?null:g.recent>=busyAt
  return {mint,slot:d.slot,checked:Object.keys(funding).length,failed,named,funding,groups,
    names:Object.fromEntries(listed.flatMap(r=>label[r.owner]?[[r.owner,label[r.owner]]]:[]))}
}
