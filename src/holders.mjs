// Holder read for one mint. Amounts are exact integers from finalized token accounts.
// "all" means every token account the RPC returned at one slot. "top" means only the
// 20 largest token accounts. The two are never mixed or presented as each other.
import {validKey} from './signature.js'
import {post} from './upstream.mjs'
export const token='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',token22='TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const system='11111111111111111111111111111111',burn='1nc1nerator11111111111111111111111111111111'
const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
export function encode(bytes){
  let n=0n,out=''
  for(const b of bytes)n=n*256n+BigInt(b)
  while(n){out=alphabet[Number(n%58n)]+out;n/=58n}
  for(const b of bytes){if(b)break;out='1'+out}
  return out
}
function decode(key){
  let n=0n
  for(const c of key)n=n*58n+BigInt(alphabet.indexOf(c))
  const out=new Uint8Array(32)
  for(let i=31;i>=0;i--){out[i]=Number(n&255n);n>>=8n}
  return out
}
// A wallet needs a key pair, so its address is a point on ed25519. Program derived
// addresses are chosen off the curve, and only their program can move funds.
const P=2n**255n-19n
const power=(b,e)=>{let r=1n;b%=P;while(e){if(e&1n)r=r*b%P;b=b*b%P;e>>=1n}return r}
const D=(P-121665n)*power(121666n,P-2n)%P
export function onCurve(key){
  let y=0n
  const b=decode(key)
  for(let i=31;i>=0;i--)y=y*256n+BigInt(i===31?b[i]&127:b[i])
  if(y>=P)return false
  const yy=y*y%P,x2=(yy-1n+P)*power(D*yy+1n,P-2n)%P
  return x2===0n||power(x2,(P-1n)/2n)===1n
}
export async function read(method,params,signal,cap=1048576,send=post){
  const r=await send(JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal)
  if(!r.ok){await r.body?.cancel();throw Error(r.status===429?'rate':'provider')}
  const chunks=[]
  let n=0
  for await(const c of r.body){
    if((n+=c.length)>cap)throw Error('size')
    chunks.push(c)
  }
  const m=JSON.parse(Buffer.concat(chunks))
  if(m?.error?.code===429)throw Error('rate')
  if(m?.id!==1||m.error||!('result' in m))throw Error('provider')
  return m.result
}
const count=v=>typeof v==='string'&&/^\d{1,20}$/.test(v)
export function readMint(result){
  const v=result?.value
  if(v===null)throw Error('noMint')
  const i=v?.data?.parsed?.info
  if(![token,token22].includes(v?.owner)||v.data?.parsed?.type!=='mint'||!count(i?.supply)||!Number.isInteger(i.decimals)||i.decimals<0||i.decimals>255)throw Error('noMint')
  const authority=a=>a==null?null:validKey(a)?a:undefined
  const extensions=[]
  for(const e of Array.isArray(i.extensions)?i.extensions.slice(0,40):[]){
    const s=e?.state??{}
    if(e?.extension==='transferFeeConfig'){
      const bps=s.newerTransferFee?.transferFeeBasisPoints
      extensions.push({name:'transferFeeConfig',bps:Number.isInteger(bps)?bps:null})
    }else if(e?.extension==='permanentDelegate'){if(validKey(s.delegate))extensions.push({name:'permanentDelegate',key:s.delegate})}
    else if(e?.extension==='transferHook'){if(validKey(s.programId))extensions.push({name:'transferHook',key:s.programId})}
    else if(e?.extension==='defaultAccountState'){if(s.accountState==='frozen')extensions.push({name:'defaultFrozen'})}
    else if(['pausableConfig','nonTransferable','confidentialTransferMint'].includes(e?.extension))extensions.push({name:e.extension})
  }
  return {program:v.owner,supply:i.supply,decimals:i.decimals,mintAuthority:authority(i.mintAuthority),freezeAuthority:authority(i.freezeAuthority),extensions}
}
// Sums token accounts by owner. Empty accounts are counted but are not holders.
export function tally(result){
  if(!Number.isSafeInteger(result?.context?.slot)||!Array.isArray(result.value))throw Error('record')
  const owners=new Map()
  for(const {account} of result.value){
    const b=Buffer.from(account?.data?.[0]??'','base64')
    if(b.length!==40)throw Error('record')
    const amount=b.readBigUInt64LE(32)
    if(!amount)continue
    const id=b.toString('latin1',0,32),o=owners.get(id)
    if(o){o.amount+=amount;o.accounts++}
    else owners.set(id,{bytes:b.subarray(0,32),amount,accounts:1})
  }
  return {slot:result.context.slot,accounts:result.value.length,owners}
}
export const top=100
// Helius pages through token accounts at a tenth of the price of the standard method. Pages can
// come from different slots, so the first and last are both kept. Only Helius has the paged
// method: any other RPC refuses it, and the standard one-slot read is used instead.
const pageSize=10000,pageLimit=10
async function everyAccount(mint,program,signal,ask){
  const options={commitment:'finalized',encoding:'base64',withContext:true,dataSlice:{offset:32,length:40},
    filters:[{memcmp:{offset:0,bytes:mint}},...(program===token?[{dataSize:165}]:[])]}
  const value=[],slots=[]
  let next=null
  try{
    do{
      if(slots.length===pageLimit)throw Error('size')
      const r=await ask('getProgramAccountsV2',[program,{...options,limit:pageSize,...(next?{paginationKey:next}:{})}],signal,8388608)
      if(!Number.isSafeInteger(r?.context?.slot)||!Array.isArray(r.value?.accounts))throw Error('record')
      slots.push(r.context.slot);for(const x of r.value.accounts)value.push(x)
      next=r.value.paginationKey??null
    }while(next)
  }catch(e){
    if(signal.aborted||['size','rate','timeout'].includes(e.message))throw e
    return tally(await ask('getProgramAccounts',[program,options],signal,8388608))
  }
  return {...tally({context:{slot:Math.min(...slots)},value}),slotEnd:Math.max(...slots)}
}
// Tokens whose full account list was too large or slow. Skipped for ten minutes per server.
const large=new Map([['JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',[Infinity,'size']]])
export async function holders(mint,include,signal,ask=read){
  const info=readMint(await ask('getAccountInfo',[mint,{commitment:'finalized',encoding:'jsonParsed'}],signal))
  let found,coverage,reason=null
  try{
    const known=large.get(mint)
    if(known&&known[0]>Date.now())throw Error(known[1])
    const all=await everyAccount(mint,info.program,AbortSignal.any([signal,AbortSignal.timeout(7000)]),ask)
    const list=[...all.owners.values()].map(o=>({owner:encode(o.bytes),amount:o.amount,accounts:o.accounts}))
    found=list;coverage={mode:'all',slot:all.slot,...(all.slotEnd>all.slot?{slotEnd:all.slotEnd}:{}),accounts:all.accounts,holders:list.length}
  }catch(e){
    signal.throwIfAborted()
    reason=e.message==='size'?'size':e.message==='timeout'||e.name==='TimeoutError'||e.name==='AbortError'?'timeout':e.message==='rate'?'rate':'refused'
    if(['size','timeout'].includes(reason)&&!(large.get(mint)?.[0]>Date.now())){if(large.size>500)large.clear();large.set(mint,[Date.now()+600000,reason])}
    const largest=await ask('getTokenLargestAccounts',[mint,{commitment:'finalized'}],signal)
    const keys=(largest?.value??[]).map(a=>a?.address)
    if(!keys.length||keys.length>20||!keys.every(validKey))throw Error('record')
    const accounts=await ask('getMultipleAccounts',[keys,{commitment:'finalized',encoding:'base64',dataSlice:{offset:0,length:72}}],signal)
    if(!Number.isSafeInteger(accounts?.context?.slot)||accounts.value?.length!==keys.length)throw Error('record')
    const own=new Map()
    for(const v of accounts.value){
      if(v?.owner!==info.program)continue
      const b=Buffer.from(v.data[0],'base64')
      if(b.length!==72||encode(b.subarray(0,32))!==mint)continue
      const owner=encode(b.subarray(32,64)),amount=b.readBigUInt64LE(64),o=own.get(owner)
      if(!amount)continue
      if(o){o.amount+=amount;o.accounts++}else own.set(owner,{owner,amount,accounts:1})
    }
    found=[...own.values()];coverage={mode:'top',slot:accounts.context.slot,accounts:keys.length,holders:null}
  }
  found.sort((a,b)=>a.amount<b.amount?1:a.amount>b.amount?-1:0)
  const by=new Map(found.map(o=>[o.owner,o]))
  const listed=found.slice(0,top)
  const seen=new Set(listed.map(o=>o.owner))
  // Extra owners the page asks about: the creator, and rows from its earlier read.
  for(const owner of include){
    if(seen.has(owner))continue
    seen.add(owner)
    listed.push(by.get(owner)??{owner,amount:coverage.mode==='all'?0n:null,accounts:coverage.mode==='all'?0:null})
  }
  let kinds=null
  try{
    const list=[]
    for(let i=0;i<listed.length;i+=100){
      const part=listed.slice(i,i+100).map(o=>o.owner)
      const r=await ask('getMultipleAccounts',[part,{commitment:'finalized',encoding:'base64',dataSlice:{offset:0,length:0}}],signal)
      if(r?.value?.length!==part.length)throw Error('record')
      list.push(...r.value)
    }
    kinds=list
  }catch{signal.throwIfAborted()}
  const rows=listed.map((o,i)=>{
    const program=kinds?.[i]?.owner
    const kind=o.owner===burn?'burn':program&&program!==system?'program':!onCurve(o.owner)?'derived':kinds?'wallet':'unknown'
    return {owner:o.owner,amount:o.amount===null?null:String(o.amount),accounts:o.accounts,rank:i<Math.min(top,found.length)?i+1:null,kind,...(kind==='program'?{program}:{})}
  })
  let blockTime=null
  try{const t=await ask('getBlockTime',[coverage.slot],signal);if(Number.isSafeInteger(t)&&t>0)blockTime=t}catch{signal.throwIfAborted()}
  return {mint,...info,...coverage,reason,rows,listed:String(found.reduce((n,o)=>n+o.amount,0n)),blockTime,observed:Date.now()}
}
