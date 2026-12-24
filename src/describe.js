// Names each step from the record itself. Nothing here guesses: a program name comes from this list, and an
// instruction name is what that program wrote in the transaction's log.
import {names} from './view-data.mjs'
import {units} from './transaction.js'
export const programs={...names,'6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P':'Pump.fun','11111111111111111111111111111111':'System Program',
 TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA:'Token Program',TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb:'Token-2022 Program',
 ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL:'Associated Token Program',ComputeBudget111111111111111111111111111111:'Compute Budget',
 JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4:'Jupiter',FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9:'Axiom Trade',
 dPro1D5wiqnGMH8vMDG23jh35btTHoWdyqXjqkqxe8n:'Meteora DLMM Pro',HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq:'PancakeSwap',MNFSTqtC93rEfYHB6hF82sKdZpUDFWkViLByLd1k1Ms:'Manifest'}
const words=s=>s.replace(/([a-z\d])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2').replace(/_/g,' ').replace(/ (?=\S)(\w+)/g,(m,w)=>/^[A-Z\d]{2,}$/.test(w)?m:m.toLowerCase()).replace(/^./,c=>c.toUpperCase())
const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
export function bytes(text){
  if(typeof text!=='string'||!text||text.length>1400)return null
  let n=0n
  for(const c of text){const d=alphabet.indexOf(c);if(d<0)return null;n=n*58n+BigInt(d)}
  const hex=n?n.toString(16):'',body=(hex.length%2?'0':'')+hex
  return [...Array(text.match(/^1*/)[0].length).fill(0),...(body.match(/../g)??[]).map(h=>parseInt(h,16))]
}
const number=b=>b.reduceRight((n,x)=>n*256n+BigInt(x),0n)
// Compute Budget has four fixed layouts: a tag byte, then one little-endian number.
function budget(data){
  const b=bytes(data);if(!b)return null
  const [name,field,size]={1:['Set heap size','Bytes',4],2:['Set compute limit','Compute units',4],3:['Set priority price','Micro-lamports per compute unit',8],4:['Set loaded data limit','Bytes',4]}[b[0]]??[]
  return name&&b.length===size+1?{title:name,facts:[[field,String(number(b.slice(1)))]]}:null
}
const event=[0xe4,0x45,0xa5,0x2e,0x51,0xcb,0x9a,0x1d]
// The log lists every program start in order, so it lines up with the steps one to one. A failed transaction
// stops early. If any entry disagrees, no log name is used at all.
export function logged(logs,calls,failed){
  if(!Array.isArray(logs))return []
  const starts=[],open=[]
  for(const line of logs){
    if(typeof line!=='string')continue
    let m=/^Program (\w{32,44}) invoke \[\d+\]$/.exec(line)
    if(m){const s={id:m[1]};starts.push(s);open.push(s)}
    else if(/^Program \w{32,44} (?:success$|failed)/.test(line))open.pop()
    else if((m=/^Program log: Instruction: (\w{1,64})$/.exec(line))&&open.length)open.at(-1).name??=m[1]
  }
  const cut=failed||logs.includes('Log truncated')
  if(cut?starts.length>calls.length:starts.length!==calls.length)return []
  return starts.every((s,i)=>s.id===calls[i].ix.programId)?starts.map(s=>s.name):[]
}
export function describe(tx){
  const said=logged(tx.logs,tx.calls,tx.error!==null),stack=[]
  tx.calls.forEach((c,i)=>{
    const id=c.ix.programId,depth=c.child===null?1:c.nesting??2
    stack.length=Math.min(stack.length,depth-1)
    const parent=stack.at(-1);stack.push(id)
    c.program=programs[id]??null
    if(c.decoded)return
    const known=id==='ComputeBudget111111111111111111111111111111'&&budget(c.ix.data)
    if(known){c.title=known.title;c.facts=known.facts;return}
    if(said[i]){c.title=words(said[i]);c.note='Named by the program in the transaction log. Its amounts are in the steps below it and in Balances.';return}
    const b=parent===id&&bytes(c.ix.data)
    if(b&&event.every((x,j)=>b[j]===x)){c.title='Event record';c.note='The program calls itself to write a receipt. This step moves nothing.';return}
    if(c.program){c.title=c.program+' call';c.note='This program did not name the step. Its accounts and data are below.'}
  })
  return tx
}
// What each signer ended up with: SOL in the wallet plus wrapped SOL it owns, and every other token it owns.
export function results(tx){
  const list=[]
  tx.accounts.forEach((a,i)=>{
    if(!a.signer)return
    let sol=0n;const tokens=new Map();let partial=false
    for(const c of tx.changes){
      if(!c.mint){if(c.i===i)sol+=c.delta;continue}
      if((c.postOwner||c.preOwner)!==a.pubkey)continue
      if(c.delta==null||c.preOwner&&c.postOwner&&c.preOwner!==c.postOwner){partial=true;continue}
      if(c.wrapped)sol+=c.delta
      else{const t=tokens.get(c.mint)??{mint:c.mint,decimals:c.decimals,delta:0n};t.delta+=c.delta;tokens.set(c.mint,t)}
    }
    const moved=[...tokens.values()].filter(t=>t.delta!==0n)
    if(!partial&&(i===0||moved.length))list.push({wallet:a.pubkey,payer:i===0,sol,tokens:moved})
  })
  return list.slice(0,3)
}
// Long balances are trimmed for reading, never rounded up. The exact figure stays in Balances.
export function short(value,decimals){
  const [whole,part='']=units(value,decimals,true).split('.'),grouped=whole.replace(/\B(?=(\d{3})+$)/g,',')
  const keep=whole.replace(/\D/g,'').length>3?2:Math.max(4,part.search(/[1-9]/)+3),cut=part.slice(0,keep).replace(/0+$/,'')
  return grouped+(cut?'.'+cut:'')
}
