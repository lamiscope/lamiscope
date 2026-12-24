// Holder maths and coverage. Every RPC reply here is scripted.
import test from 'node:test'
import assert from 'node:assert/strict'
import {holders,tally,readMint,onCurve,encode,token,token22} from '../src/holders.mjs'
import {share,marks,summary,changes,clusters,role} from '../src/view-data.mjs'
import {links,readFunding,sourceKind,group} from '../src/links.mjs'
const other='FGDs6n2bUhsMibSsbCGv32WK7tK9VsDyu5WrXzbZpump'
const coin='AuHgtxbdBQFxpShfGBqq6JN9MsaAmEWTeHMKqr9ppump'
const a='9vPb9H4dUxB8Rfiu3SZhzaxoHk2BUansT4onY3boqsjp',b='5AjWXKg8zJoQky3J2as18fwQDZs9qtUtKUL65f6fF4k3',pool='AxV73qkTEAkSvDQRvhHtJvDggdRHWj2Fqzdp6Jz5cmUq',pda='5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1'
const amm='pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA',system='11111111111111111111111111111111'
const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const bytes=k=>{let n=0n;for(const c of k)n=n*58n+BigInt(alphabet.indexOf(c));return Buffer.from(n.toString(16).padStart(64,'0'),'hex')}
const u64=n=>{const x=Buffer.alloc(8);x.writeBigUInt64LE(BigInt(n));return x}
const acct=(owner,n)=>({account:{data:[Buffer.concat([bytes(owner),u64(n)]).toString('base64'),'base64']}})
const mintReply=(info={})=>({value:{owner:token22,data:{parsed:{type:'mint',info:{supply:'1000',decimals:0,mintAuthority:null,freezeAuthority:null,...info}}}}})
const kinds=k=>({value:k.map(x=>x&&{owner:x})})
const full=[acct(a,300),acct(pool,250),acct(a,100),acct(b,50),acct(pda,200),acct(b,0),acct(coin,100)]
const ask=(over={})=>async(method,params)=>{
  if(over[method])return over[method](params)
  if(method==='getAccountInfo')return mintReply()
  if(method==='getProgramAccounts')return {context:{slot:9},value:full}
  if(method==='getBlockTime')return 1798062000
  if(method==='getMultipleAccounts')return kinds(params[0].map(o=>o===pool?amm:o===pda?null:system))
  throw Error(method)
}
const go=(include=[],over)=>holders(coin,include,AbortSignal.timeout(2000),ask(over))
test('addresses round trip and program addresses are off the curve',()=>{
  assert.equal(encode(bytes(a)),a);assert.equal(encode(bytes(system)),system)
  assert.ok(onCurve(a)&&onCurve(b));assert.ok(!onCurve(pda)&&!onCurve(pool))
})
test('every account is summed by owner, empty accounts are not holders',async()=>{
  const d=await go()
  assert.equal(d.mode,'all');assert.equal(d.accounts,7);assert.equal(d.holders,5);assert.equal(d.listed,'1000')
  assert.deepEqual(d.rows.map(r=>[r.owner,r.amount,r.accounts,r.kind]).slice(0,3),[[a,'400',2,'wallet'],[pool,'250',1,'program'],[pda,'200',1,'derived']])
  assert.equal(d.rows[1].program,amm)
})
test('paged reads join every page, keep the slot range and stop at the limit',async()=>{
  const seen=[],page=(value,slot,paginationKey)=>({context:{slot},value:{accounts:value,paginationKey}})
  const d=await go([],{getProgramAccountsV2:([,o])=>{seen.push(o.paginationKey);return o.paginationKey?page(full.slice(3),12,null):page(full.slice(0,3),11,'next')},getProgramAccounts(){assert.fail('the standard read is only a backup')}})
  assert.deepEqual(seen,[undefined,'next']);assert.equal(d.mode,'all');assert.equal(d.accounts,7);assert.equal(d.listed,'1000');assert.equal(d.slot,11);assert.equal(d.slotEnd,12)
  let pages=0,standard=0
  const big=await holders(pool,[],AbortSignal.timeout(2000),ask({getProgramAccountsV2(){pages++;return page([],11,'more')},getProgramAccounts(){standard++},
    getTokenLargestAccounts:()=>({value:[{address:a}]}),getMultipleAccounts:p=>p[1].dataSlice.length===72?{context:{slot:12},value:[{owner:token22,data:[Buffer.concat([bytes(pool),bytes(a),u64(5)]).toString('base64')]}]}:kinds(p[0].map(()=>system))}))
  assert.equal(pages,10);assert.equal(standard,0);assert.equal(big.mode,'top');assert.equal(big.reason,'size')
  const refused=await go([],{getProgramAccountsV2(){throw Error('provider')}})
  assert.equal(refused.mode,'all');assert.equal(refused.slot,9);assert.equal(refused.slotEnd,undefined)
})
test('an asked owner with no tokens reads zero in a full list and unknown in a partial one',async()=>{
  assert.equal((await go([system])).rows.at(-1).amount,'0')
  const raw=(o,n)=>({owner:token22,data:[Buffer.concat([bytes(other),bytes(o),u64(n)]).toString('base64')]})
  let tries=0
  const over={getProgramAccounts(){tries++;throw Error('size')},getTokenLargestAccounts:()=>({value:[{address:a},{address:b}]}),
    getMultipleAccounts:p=>p[1].dataSlice.length===72?{context:{slot:10},value:[raw(a,300),raw(pool,200)]}:kinds(p[0].map(()=>system))}
  const d=await holders(other,[system],AbortSignal.timeout(2000),ask(over))
  await holders(other,[],AbortSignal.timeout(2000),ask(over));assert.equal(tries,1,'a token known to be too large is not read in full again')
  assert.equal(d.mode,'top');assert.equal(d.reason,'size');assert.equal(d.holders,null);assert.equal(d.rows.at(-1).amount,null);assert.equal(d.listed,'500')
})
test('failed owner lookup never becomes a wallet claim',async()=>{
  const d=await go([],{getMultipleAccounts(){throw Error('provider')}})
  assert.deepEqual(d.rows.map(r=>r.kind).slice(0,3),['unknown','derived','derived'])
})
test('mint facts: authorities, extensions, and things that are not mints',()=>{
  const m=readMint(mintReply({mintAuthority:a,extensions:[{extension:'transferFeeConfig',state:{newerTransferFee:{transferFeeBasisPoints:500}}},{extension:'permanentDelegate',state:{delegate:b}},{extension:'tokenMetadata'}]}))
  assert.equal(m.mintAuthority,a);assert.deepEqual(m.extensions,[{name:'transferFeeConfig',bps:500},{name:'permanentDelegate',key:b}])
  assert.throws(()=>readMint({value:null}),/noMint/);assert.throws(()=>readMint({value:{owner:system,data:['','base64']}}),/noMint/)
  assert.throws(()=>tally({context:{slot:1},value:[{account:{data:['AAAA','base64']}}]}),/record/)
})
test('shares, groups and marks follow the published rules',async()=>{
  const d=await go(),s=summary(d,pool)
  assert.equal(share('400','1000'),40);assert.equal(share(null,'1000'),null)
  assert.equal(s.wallets,55);assert.equal(s.programs,45);assert.equal(s.other,0);assert.equal(s.largest.owner,a);assert.equal(s.poolShare,25);assert.equal(s.versusPool,2.2)
  const m=marks(d,null,{creator:b,sells:new Map()})
  assert.deepEqual(m.get(a),['Over 5% of supply']);assert.deepEqual(m.get(b),['Named as creator','Over 5% of supply'])
  assert.ok(!m.has(pool)&&!m.has(pda),'named programs are not marked')
  d.rows[2].owner=other;assert.deepEqual(marks(d,null,{creator:null,sells:new Map([[b,2],[pool,9]])}).get(other),['Unidentified, over 5%'])
  assert.ok(marks(d,null,{creator:null,sells:new Map([[b,2]])}).get(b).includes('Named in 2 sells'))
})
test('changes compare the same owner and never fill a gap',async()=>{
  const first=await go(),later=structuredClone(first);later.slot=20
  later.rows[0].amount='300';later.rows[1].amount=null
  const c=changes(first,later)
  assert.equal(c.find(x=>x.owner===a).diff,-100n);assert.equal(c.find(x=>x.owner===pool),undefined)
  assert.ok(marks(later,first,{creator:null,sells:new Map()}).get(a).includes('Balance down 25%'))
  assert.deepEqual(changes(later,first),[],'an older read is not a change')
})
const payer='86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY',exchange='iGdFcQoyR2MwbXMHQskhmNsqddZ6rinsipHc4TNSdwu'
const paid=(from,to)=>({data:[{fromUserAccount:from,toUserAccount:to,amount:'90000000',blockTime:1798000000,signature:'5'.repeat(87)}]})
test('a shared first funder joins wallets, exchanges and programs never do',()=>{
  assert.equal(sourceKind(payer,null),'wallet');assert.equal(sourceKind(pda,null),'program')
  assert.equal(sourceKind(exchange,{name:'Bybit Hot Wallet 10',category:'Centralized Exchange'}),'exchange');assert.equal(sourceKind(payer,{name:'Some bridge',category:'Bridge'}),'service')
  assert.deepEqual(group({[a]:{from:payer,kind:'wallet'},[b]:{from:payer,kind:'wallet'}}),[{from:payer,owners:[a,b]}])
  assert.deepEqual(group({[a]:{from:exchange,kind:'exchange'},[b]:{from:exchange,kind:'exchange'}}),[])
  assert.deepEqual(group({[a]:{from:payer,kind:'unknown'},[b]:{from:payer,kind:'unknown'}}),[],'an unchecked name never makes a link')
  assert.deepEqual(group({[a]:{from:b,kind:'wallet'}},new Set([a,b])),[{from:b,owners:[a]}])
  assert.deepEqual(readFunding({data:[]},a),{from:null});assert.throws(()=>readFunding(paid(payer,b),a),/record/);assert.throws(()=>readFunding({},a),/record/)
})
test('links come from the server’s own holders, are saved, and respect the budget',async()=>{
  const saved=new Map(),cache={get:async k=>saved.get(k)??null,set:async(k,v)=>{saved.set(k,v)}};let spent=0,many=3
  const run=(over={},spend=async n=>{spent+=n})=>links(coin,AbortSignal.timeout(2000),{cache,spend,names:async l=>l.map(address=>address===a?{address,name:'Desk\u202e 1',category:'Individual'}:{address,type:'unknown'}),
    ask:ask({getTransfersByAddress:([k,o])=>o.direction==='in'?paid(payer,k):{data:Array.from({length:many},(_,i)=>({toUserAccount:'w'+i}))},...over})})
  const d=await run()
  assert.equal(d.checked,3);assert.deepEqual(d.groups,[{from:payer,owners:[a,coin,b],recent:3,busy:false}]);assert.equal(d.names[a].name,'Desk 1');assert.equal(spent,30+100+10)
  spent=0;assert.deepEqual((await run()).groups,d.groups);assert.equal(spent,0,'a second scan costs nothing')
  saved.clear();many=80;assert.equal((await run()).groups[0].busy,true)
  saved.clear();await assert.rejects(run({},async()=>{throw Error('budget')}),/budget/)
  saved.clear();const part=await run({getTransfersByAddress(){throw Error('provider')}});assert.equal(part.failed,3);assert.deepEqual(part.groups,[])
  const h=await go(),joined=clusters(h,d);assert.equal(joined[0].share,55);assert.deepEqual(joined[0].owners,[a,coin,b])
  const say=busy=>marks(h,null,{creator:null,sells:new Map(),groups:[{...joined[0],busy}]}).get(b)
  assert.ok(say(false).includes('Funding links it to 2 other holders'));for(const weak of [true,null])assert.ok(!say(weak).some(x=>x.startsWith('Funding')))
  assert.equal(role(h.rows[0],pool,d.names[a]),'Desk 1 · Individual')
})
