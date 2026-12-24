#!/usr/bin/env node
import {validKey,validSignature} from '../src/signature.js'
import {analyze,units} from '../src/transaction.js'
import {describe,results,short} from '../src/describe.js'
import {publicLookup} from '../src/lookup.mjs'
import {holders} from '../src/holders.mjs'
import {links} from '../src/links.mjs'
import {memoryCache} from '../src/cache.mjs'
import {provider,publicHost} from '../src/upstream.mjs'
import {role,summary,marks,clusters,share} from '../src/view-data.mjs'
import {openFeed} from '../src/live.mjs'
const [command,target]=process.argv.slice(2),brief=k=>k.slice(0,4)+'…'+k.slice(-4)
// Names and logs come from the chain. Control characters are dropped so they cannot drive a terminal.
const say=(...p)=>console.log(p.join('  ').replace(/[\p{Cc}\p{Cf}]/gu,''))
const pct=n=>n==null?'?':n.toFixed(2)+'%'
const usage=`lamiscope scan <mint>        holders, shares and marks
lamiscope links <mint>       first funders of the largest wallets (needs HELIUS_API_KEY)
lamiscope replay <signature> steps and balance changes of one transaction
lamiscope watch <mint>       swaps as the feed reports them`
async function scan(){
  const d=await holders(target,[],AbortSignal.timeout(20000)),s=summary(d,null),m=marks(d,null,{creator:null,sells:new Map()})
  say(d.mode==='all'?`All ${d.holders} holders from ${d.accounts} token accounts, slot ${d.slot}`:`Partial: the 20 largest token accounts only (${d.reason}), slot ${d.slot}`)
  say(`Top ${s.ten} wallets ${pct(s.wallets)}`,`programs ${pct(s.programs)}`)
  for(const r of d.rows.slice(0,20))say(String(r.rank).padStart(3),r.owner.padEnd(44),pct(share(r.amount,d.supply)).padStart(7),role(r,null),(m.get(r.owner)??[]).join(', '))
}
async function funders(){
  if(provider()===publicHost)throw Error('Set HELIUS_API_KEY. The public RPC has no funding history.')
  const d=await links(target,AbortSignal.timeout(30000),{cache:memoryCache(),spend:async()=>{}})
  const h=await holders(target,[],AbortSignal.timeout(20000)),groups=clusters(h,d)
  say(`${d.checked} wallets checked, ${d.failed} failed. A link is a payment, not proof of one owner.`)
  if(!groups.length)say('No shared first funder found.')
  for(const g of groups)say(`${g.from} first funded ${g.owners.length} of these holders`,pct(g.share)+' of supply',g.busy?'busy wallet, weak link':g.busy==null?'activity unknown':'','\u0020'+g.owners.map(brief).join(' '))
}
async function replay(){
  const tx=await publicLookup(target,AbortSignal.timeout(20000))
  if(!tx)throw Error('No finalized record found for this signature.')
  const x=describe(analyze(JSON.stringify(tx,(_,v)=>typeof v==='bigint'?JSON.rawJSON(String(v)):v),target))
  say(x.error===null?'Succeeded':'Failed',`slot ${x.slot}`,`fee ${units(x.fee)} SOL`)
  x.calls.forEach((c,i)=>say(String(i+1).padStart(3),' '.repeat(((c.child===null?1:c.nesting??2)-1)*2)+(c.program??c.ix.programId)+': '+(c.decoded?c.label:c.title??'not named'),c.status))
  for(const r of results(x))say(`Net for ${brief(r.wallet)}`,...r.tokens.map(t=>short(t.delta,t.decimals)+' '+brief(t.mint)),short(r.sol,9)+' SOL')
  for(const w of x.warnings)say('Note: '+w)
}
function watch(){
  const feed=openFeed(target,{onState:s=>{say(s);if(['missing','limited','down'].includes(s))process.exitCode=1},
    onTrades:list=>{for(const t of list)say(new Date(t.time*1000).toISOString().slice(11,19),t.buy?'buy ':'sell',String(t.tokens),brief(t.wallet),t.venue,t.signature)}})
  process.once('SIGINT',()=>feed.close())
}
const run={scan,links:funders,replay,watch}[command]
if(!run||!(command==='replay'?validSignature:validKey)(target)){console.error(usage);process.exitCode=1}
else try{await run()}catch(e){console.error('Error: '+({noMint:'That address is not a token mint.',rate:'The RPC rate limit was reached. Try again later or set HELIUS_API_KEY.',provider:'The RPC refused the request.'}[e.message]??e.message));process.exitCode=1}
