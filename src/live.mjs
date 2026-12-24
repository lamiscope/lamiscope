import {validKey,validSignature} from './signature.js'

export const feedURL='wss://sol.shrine.trade/socket.io/?EIO=4&transport=websocket'
export const metaURL='https://sol.shrine.trade/metadata?mint='
export const keep=80
const venues={PUMPFUN:'Pump curve',PUMPFUN_MAYHEM:'Pump curve',PUMPSWAP:'PumpSwap',BONK:'LaunchLab',STONKFUN:'LaunchLab',
  METEORA_DBC:'Meteora curve',METEORA_DLMM:'Meteora DLMM',METEORA_DAMM_V2:'Meteora DAMM',RAYDIUM_CPMM:'Raydium',RAYDIUM_CLMM:'Raydium',RAYDIUM_AMM_V4:'Raydium',ORCA:'Orca'}
export const venue=p=>venues[p]??String(p).replace(/[^A-Z0-9_ ]/gi,'').replaceAll('_',' ').slice(0,24)
const amount=n=>typeof n==='number'&&Number.isFinite(n)&&n>0

// A streamed swap is accepted only when every field used on screen is usable.
export function readTrade(t,mint){
  if(!t||t.mint!==mint||!validSignature(t.signature)||!validKey(t.wallet)||!validKey(t.pool)||typeof t.is_buy!=='boolean'||
    !amount(t.token_amount)||!amount(t.quote_amount)||!Number.isSafeInteger(t.timestamp)||t.timestamp<=0||typeof t.protocol!=='string')return null
  return {signature:t.signature,wallet:t.wallet,pool:t.pool,buy:t.is_buy,tokens:t.token_amount,quote:t.quote_amount,time:t.timestamp,venue:venue(t.protocol)}
}
export const readLaunch=t=>validKey(t?.mint)?{mint:t.mint,creator:validKey(t.creator)?t.creator:null}:null
export function readMeta(m,mint){
  if(!m||m.mint!==mint||!validKey(m.pool)||!validKey(m.quote))return null
  const text=(s,n)=>typeof s==='string'?s.replace(/[\p{C}]/gu,'').trim().slice(0,n):''
  return {name:text(m.name,48),symbol:text(m.symbol,16),venue:venue(m.program),pool:m.pool,quote:m.quote,creator:validKey(m.creator)?m.creator:null,
    created:Number.isSafeInteger(m.created_at)&&m.created_at>0?m.created_at:null}
}
export const empty=()=>({trades:[],total:0,buys:0,wallets:new Map(),capped:false,dropped:0,gaps:0,last:null})
// Totals cover swaps received by this page only. The wallet sums are reported
// swap amounts, never balances: one transaction can hold several swaps.
export function collect(state,batch,now=Date.now()){
  const wallets=new Map(state.wallets)
  let {total,buys,capped}=state
  for(const t of batch){
    total++
    if(t.buy)buys++
    const old=wallets.get(t.wallet)
    if(!old&&wallets.size>=500){capped=true;continue}
    wallets.set(t.wallet,{net:(old?.net??0)+(t.buy?1:-1)*t.tokens,count:(old?.count??0)+1,sells:(old?.sells??0)+(t.buy?0:1)})
  }
  const rows=batch.map((t,i)=>({...t,id:state.total+i+1})).reverse()
  return {...state,total,buys,capped,wallets,trades:[...rows,...state.trades].slice(0,keep),last:batch.length?now:state.last}
}
// Bounded swing for the model. The logarithm keeps whales from spinning it.
export const force=quote=>Math.min(1,.25+Math.log10(1+quote*10)/4)

const fatal=new Set(['not_found','invalid_request','plan_required'])
// Minimal Socket.IO v4 client for one read-only subscription. No key is sent.
// States: connecting, live, retry, missing, limited, down.
export function openFeed(mint,{onState,onTrades,onDrop=()=>{},Socket=WebSocket,wait=(f,ms)=>setTimeout(f,ms),clear=id=>clearTimeout(id),attempts=6,
  subscribe='subscribe_trades',body={mint},listen='trade',read=t=>readTrade(t,mint)}){
  let socket,watchdog,again,flush,batch=[],tries=0,closed=false,silence=50000
  const emit=()=>{flush=null;const b=batch;batch=[];if(b.length&&!closed)onTrades(b)}
  function drop(){
    clear(watchdog)
    if(!socket)return
    const old=socket
    socket=null
    old.onopen=old.onmessage=old.onclose=old.onerror=null
    try{old.close()}catch{}
  }
  function end(state){
    clear(flush);emit()
    drop()
    if(!closed){closed=true;clear(again);onState(state)}
  }
  function retry(limited=false){
    drop()
    if(closed)return
    if(++tries>=attempts)return end(limited?'limited':'down')
    const delay=Math.min(30000,1000*2**tries)
    onState('retry',{limited,until:Date.now()+delay})
    again=wait(connect,delay)
  }
  const alive=()=>{clear(watchdog);watchdog=wait(()=>retry(),silence)}
  function connect(){
    if(closed)return
    onState('connecting')
    try{socket=new Socket(feedURL)}catch{return retry()}
    const own=socket
    alive()
    own.onclose=own.onerror=()=>{if(socket===own)retry()}
    own.onmessage=({data})=>{
      if(socket!==own||typeof data!=='string'||data.length>65536)return
      alive()
      if(data==='2')return own.send('3')
      try{
        if(data[0]==='0'){
          const h=JSON.parse(data.slice(1))
          if(h.pingInterval>0&&h.pingTimeout>0)silence=Math.min(120000,h.pingInterval+h.pingTimeout+5000)
          return own.send('40')
        }
        if(data.startsWith('44'))return retry()
        if(data.startsWith('41'))return retry()
        if(data.startsWith('40'))return own.send('421'+JSON.stringify([subscribe,body]))
        if(data.startsWith('431[')){
          const [ack]=JSON.parse(data.slice(3))
          if(ack?.ok===true){tries=0;return onState('live',{pool:validKey(ack.pool)?ack.pool:null})}
          if(fatal.has(ack?.error))return end('missing')
          return retry(['limit_exceeded','rate_limited'].includes(ack?.error))
        }
        if(data.startsWith('42[')){
          const [event,item]=JSON.parse(data.slice(2))
          if(event!==listen)return
          const t=read(item)
          if(!t)return onDrop()
          batch.push(t)
          flush??=wait(emit,120)
        }
      }catch{onDrop()}
    }
  }
  connect()
  return {close(){if(closed)return;closed=true;clear(again);clear(flush);batch=[];drop()}}
}
