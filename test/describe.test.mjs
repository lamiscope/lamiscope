import test from 'node:test'
import assert from 'node:assert/strict'
import {logged,bytes,short,describe,results} from '../src/describe.js'
const A='6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P',B='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',C='ComputeBudget111111111111111111111111111111'
const call=(programId,o={})=>({ix:{programId,...o},child:null,nesting:null,decoded:false})
const logs=[`Program ${B} invoke [1]`,'Program log: Instruction: RouteV2',`Program ${A} invoke [2]`,'Program log: Instruction: SellV3',`Program ${A} success`,'Program log: Instruction: Fake',`Program ${B} success`]
test('log names attach only when every step lines up',()=>{
  assert.deepEqual(logged(logs,[call(B),call(A)],false),['RouteV2','SellV3'])
  assert.deepEqual(logged(logs,[call(A),call(B)],false),[]);assert.deepEqual(logged(logs,[call(B),call(A),call(A)],false),[])
  assert.deepEqual(logged(logs,[call(B),call(A),call(A)],true),['RouteV2','SellV3'],'a failed record stops early')
  assert.deepEqual(logged(null,[],false),[])
})
test('names, budget fields and unknown programs',()=>{
  const inner={...call(A),child:0,nesting:2},tx=describe({logs,error:null,calls:[call(B),inner]})
  assert.equal(tx.calls[0].title,'Route V2');assert.equal(tx.calls[1].title,'Sell V3');assert.equal(tx.calls[1].program,'Pump.fun')
  const b=describe({logs:[],error:null,calls:[call(C,{data:'Fj2Eoy'}),call('GcKJeQNPbM1TmLo5EYj3bLanbnHWHgvTZjfbzK5VgjNc',{data:'zz'})]})
  assert.equal(b.calls[0].title,'Set compute limit');assert.match(b.calls[0].facts[0][1],/^\d+$/);assert.equal(b.calls[1].title,undefined)
  assert.deepEqual(bytes('11'),[0,0]);assert.equal(bytes('0'),null)
})
test('results add wrapped SOL and skip unclear ownership',()=>{
  const w='w',tx={accounts:[{pubkey:w,signer:true},{pubkey:'t'}],changes:[{i:0,delta:-500n},{i:1,mint:'s',wrapped:true,delta:200n,preOwner:w,postOwner:w,decimals:9},{i:1,mint:'m',delta:7n,postOwner:w,decimals:0}]}
  assert.deepEqual(results(tx),[{wallet:w,payer:true,sol:-300n,tokens:[{mint:'m',decimals:0,delta:7n}]}])
  tx.changes[2].preOwner='x';assert.deepEqual(results(tx),[])
})
test('short figures never round up',()=>{
  assert.equal(short(1234567999999n,6),'+1,234,567.99');assert.equal(short(-15000n,9),'−0.000015');assert.equal(short(-99999999n,9),'−0.0999')
})
