import test from 'node:test'
import assert from 'node:assert/strict'
delete process.env.HELIUS_API_KEY
process.env.ALLOWED_ORIGINS='https://lamiscope.com'
const o='https://lamiscope.com',base='../api/'
const load=async f=>(await import(base+f+'.mjs?'+Math.random())).default
const rpc=result=>Response.json({jsonrpc:'2.0',id:1,result})
const acct='5AjWXKg8zJoQky3J2as18fwQDZs9qtUtKUL65f6fF4k3'
const ask=(h,body,origin=o)=>h.fetch(new Request(o+'/api/holders',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}))
const jup='JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const key=i=>jup.slice(0,-2)+'ABCDEFGHJKLMNPQRSTUVWXYZ'[i%24]+'123456789ABCDEFGHJKLM'[Math.floor(i/24)]
test('holder reads are shared, bounded, and reject bad input',async()=>{
  let release,calls=0;const gate=new Promise(r=>{release=r})
  globalThis.fetch=async()=>{calls++;await gate;return rpc({context:{slot:1},value:null})}
  const h=await load('holders')
  for(const bad of [{},{mint:'x'},{mint:jup,extra:1},{mint:jup,include:['x']},{mint:jup,include:Array(46).fill(jup)}])assert.equal((await ask(h,bad)).status,400)
  assert.equal((await ask(h,{mint:jup},'https://evil.example')).status,403);assert.equal(calls,0)
  const same=[1,2,3].map(()=>ask(h,{mint:jup}));await new Promise(r=>setTimeout(r,20));assert.equal(calls,1,'one read for three people')
  const more=[1,2,3,4,5].map(i=>ask(h,{mint:key(i)}));await new Promise(r=>setTimeout(r,20))
  assert.equal((await (await ask(h,{mint:key(9)})).json()).error,'busy');release()
  for(const r of await Promise.all([...same,...more])){assert.equal(r.status,404);assert.equal((await r.json()).error,'noMint')}
  let limited;for(let i=10;i<140&&!limited;i++){const r=await ask(h,{mint:key(i)});if(r.status===429)limited=await r.json()}
  assert.equal(limited.error,'limit');assert.ok(limited.retry>0)
})
test('links need the provider key and accept only a mint',async()=>{
  let calls=0;globalThis.fetch=async()=>{calls++;return rpc({context:{slot:1},value:null})}
  const h=await load('links'),send=(b,origin=o)=>h.fetch(new Request(o+'/api/links',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(b)}))
  for(const bad of [{},{mint:'x'},{mint:jup,owners:[acct]}])assert.equal((await send(bad)).status,400)
  assert.equal((await send({mint:jup},'https://evil.example')).status,403);assert.equal((await send({mint:jup})).status,503);assert.equal(calls,0)
  process.env.HELIUS_API_KEY='test-placeholder-0123456789'
  try{const r=await send({mint:jup});assert.equal(r.status,404);assert.ok(!(await r.text()).includes('placeholder'))}finally{delete process.env.HELIUS_API_KEY}
})
test('one visitor cannot use up everyone\u2019s reads',async()=>{
  globalThis.fetch=async()=>rpc({context:{slot:1},value:null})
  const send=(h,name,ip,mint)=>h.fetch(new Request(o+'/api/'+name,{method:'POST',headers:{origin:o,'content-type':'application/json','x-vercel-forwarded-for':ip},body:JSON.stringify({mint})}))
  const h=await load('holders');for(let i=0;i<30;i++)assert.equal((await send(h,'holders','203.0.113.5',key(i))).status,404)
  const r=await send(h,'holders','203.0.113.5',key(31)),d=await r.json();assert.equal(r.status,429);assert.equal(d.error,'visitor');assert.ok(d.retry>0&&d.retry<=60)
  assert.equal((await send(h,'holders','203.0.113.6',key(32))).status,404,'others are not affected')
  process.env.HELIUS_API_KEY='test-placeholder-0123456789'
  try{const l=await load('links');for(let i=0;i<10;i++)assert.equal((await send(l,'links','203.0.113.5',key(i))).status,404)
    assert.equal((await send(l,'links','203.0.113.5',key(11))).status,429);assert.equal((await send(l,'links','203.0.113.6',key(11))).status,404)}finally{delete process.env.HELIUS_API_KEY}
})
test('an RPC rate limit is reported as one, with a wait',async()=>{
  globalThis.fetch=async()=>new Response('',{status:429})
  const h=await load('holders'),r=await ask(h,{mint:jup});assert.equal(r.status,429);assert.deepEqual(await r.json(),{error:'rate',retry:20});assert.equal(r.headers.get('retry-after'),'20')
  assert.equal((await (await ask(h,{mint:jup})).json()).error,'cooldown')
})
test('the provider key is used, falls back when refused, and never appears in replies',async()=>{
  process.env.HELIUS_API_KEY='test-placeholder-0123456789'
  try{
    const urls=[]
    globalThis.fetch=async u=>{urls.push(new URL(u).host);return String(u).includes('helius')?new Response('',{status:429}):rpc({context:{slot:1},value:null})}
    const r=await ask(await load('holders'),{mint:jup});assert.equal(r.status,404);assert.ok(!(await r.text()).includes('placeholder'))
    assert.deepEqual(urls,['mainnet.helius-rpc.com','api.mainnet-beta.solana.com'])
  }finally{delete process.env.HELIUS_API_KEY}
})
