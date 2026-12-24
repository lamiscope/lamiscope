import test from 'node:test'
import assert from 'node:assert/strict'
import {openFeed,readLaunch,readTrade,readMeta,empty,collect,force,keep} from '../src/live.mjs'
const mint='JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',wallet='5AjWXKg8zJoQky3J2as18fwQDZs9qtUtKUL65f6fF4k3'
const raw={is_buy:false,mint,pool:'AQ1vR5HiwgJwtXPAFRasU3VKb4jdA1h9aQZRdH5Vgin8',protocol:'PUMPSWAP',quote_amount:4.3,token_amount:27,timestamp:1798061966,wallet,
 signature:'2yMipFjAYVUJSJcuYDX71KHPbUqKfsy9ytYGtQuGrFtsxfEvpTFmeyw4BV3hwsTqc9AC97uz2zRkkJYAZfHaqgLs'}
function rig(options={}){
  const sockets=[],states=[],trades=[],timers=new Map();let id=0,drops=0
  class Socket{constructor(url){this.url=url;this.sent=[];sockets.push(this)}send(s){this.sent.push(s)}close(){this.closed=true}get(data){this.onmessage?.({data})}}
  const feed=openFeed(mint,{Socket,onState:(s,i)=>states.push(i?.limited?s+':limited':s),onTrades:b=>trades.push(...b),onDrop:()=>drops++,
    wait:(f,ms)=>{timers.set(++id,{f,ms});return id},clear:i=>timers.delete(i),...options})
  const fire=pick=>{const [k,t]=[...timers].find(([,t])=>pick(t.ms));timers.delete(k);t.f()}
  const join=(s=sockets.at(-1),ack='{"ok":true,"pool":"'+raw.pool+'"}')=>{s.get('0{"sid":"x","pingInterval":25000,"pingTimeout":20000}');s.get('40{"sid":"y"}');s.get('431['+ack+']')}
  return {feed,sockets,states,trades,timers,fire,join,drops:()=>drops}
}
test('subscribes without a key, answers pings and delivers valid swaps only',()=>{
  const r=rig();r.join();const s=r.sockets[0]
  assert.deepEqual(s.sent,['40','421["subscribe_trades",{"mint":"'+mint+'"}]'])
  assert.ok(!/key|auth/i.test(s.url+s.sent))
  s.get('2');assert.equal(s.sent.at(-1),'3')
  s.get('42'+JSON.stringify(['trade',raw]));s.get('42'+JSON.stringify(['trade',{...raw,mint:wallet}]));s.get('42[broken')
  r.fire(ms=>ms===120)
  assert.equal(r.trades.length,1);assert.equal(r.drops(),2);assert.deepEqual(r.states,['connecting','live'])
})
test('silence and close both reconnect with backoff, then stop',()=>{
  const r=rig();r.join()
  r.fire(ms=>ms===50000)
  assert.equal(r.states.at(-1),'retry');assert.ok(r.sockets[0].closed)
  const waits=[]
  while(r.states.at(-1)==='retry'){waits.push([...r.timers.values()][0].ms);r.fire(()=>true);r.sockets.at(-1).onclose()}
  assert.deepEqual(waits,[2000,4000,8000,16000,30000]);assert.equal(r.states.at(-1),'down');assert.equal(r.timers.size,0)
})
test('unknown coin is final, connection limits are named',()=>{
  const a=rig();a.join(undefined,'{"error":"not_found"}');assert.equal(a.states.at(-1),'missing');assert.equal(a.timers.size,0)
  const b=rig({attempts:2});b.join(undefined,'{"error":"limit_exceeded"}');assert.equal(b.states.at(-1),'retry:limited')
  b.fire(()=>true);b.join(undefined,'{"error":"limit_exceeded"}');assert.equal(b.states.at(-1),'limited')
})
test('close cancels timers, pending swaps and late messages',()=>{
  const r=rig();r.join();const s=r.sockets[0],late=s.onmessage
  s.get('42'+JSON.stringify(['trade',raw]));r.feed.close()
  assert.equal(r.timers.size,0);late({data:'42'+JSON.stringify(['trade',raw])})
  assert.equal(r.trades.length,0);assert.equal(r.states.length,2)
})
test('rejects unusable fields',()=>{
  assert.ok(readTrade(raw,mint))
  for(const bad of [{is_buy:1},{token_amount:0},{token_amount:'5'},{quote_amount:Infinity},{signature:'x'},{wallet:'x'},{timestamp:1.5},{protocol:null}])assert.equal(readTrade({...raw,...bad},mint),null)
  assert.equal(readMeta({mint:wallet},mint),null)
  assert.equal(readMeta({mint,pool:raw.pool,quote:wallet,name:'A\u202eB\n',symbol:'S',program:'PUMPSWAP'},mint).name,'AB')
})
test('counts, order, net and bounds',()=>{
  const t=readTrade(raw,mint)
  let s=collect(empty(),[t,{...t,buy:true,tokens:30}],5)
  assert.deepEqual([s.total,s.buys,s.last,s.wallets.get(wallet).net,s.trades.map(x=>x.id)],[2,1,5,3,[2,1]])
  s=collect(s,Array(300).fill(t));assert.equal(s.trades.length,keep);assert.equal(s.total,302);assert.equal(new Set(s.trades.map(x=>x.id)).size,keep)
  assert.ok(force(1e12)<=1&&force(1e-9)>=.25&&force(5)>force(.1))
})
test('launch stream variant reads new mints',()=>{
  const r=rig({subscribe:'subscribe_new_tokens',body:{},listen:'new_token',read:readLaunch});r.join()
  assert.equal(r.sockets[0].sent[1],'421["subscribe_new_tokens",{}]')
  r.sockets[0].get('42'+JSON.stringify(['new_token',{mint,creator:wallet}]));r.sockets[0].get('42'+JSON.stringify(['new_token',{mint:'bad'}]))
  r.fire(ms=>ms===120);assert.deepEqual(r.trades,[{mint,creator:wallet}])
})
