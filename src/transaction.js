import {validKey, validSignature} from './signature.js'

// Preserve oversized integer tokens even on browsers without JSON reviver
// source support. Quoted strings (including escaped quotes) are opaque.
export function parseRecord(raw) {
  const tokens = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  return JSON.parse(raw.replace(tokens, token =>
    /^-?\d{16,}$/.test(token) ? '"'+token+'"' : token));
}

function exact(v) {
  if (typeof v==='number' && Number.isSafeInteger(v)) return BigInt(v);
  if (typeof v==='string' && /^\d{1,30}$/.test(v)) return BigInt(v);
  return null;
}

export function units(value, decimals=9, signed=false) {
  if(value==null) return 'Unavailable';
  const negative=value<0n;
  const digits=String(negative?-value:value).padStart(decimals+1,'0');
  const fraction=decimals ? digits.slice(-decimals).replace(/0+$/,'') : '';
  return (negative?'−':signed && value>0n?'+':'')+
    digits.slice(0,digits.length-decimals)+(fraction?'.'+fraction:'');
}

const nativeMints=new Set(['So11111111111111111111111111111111111111112',
  '9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP']);

function balances(meta,accounts,warnings) {
  const rows=[];
  const before=accounts.map((_,i)=>exact(meta.preBalances?.[i]));
  const after=accounts.map((_,i)=>exact(meta.postBalances?.[i]));
  let incomplete=false;
  accounts.forEach(({pubkey},i)=>{
    const pre=before[i],post=after[i];
    if(pre===null || post===null) {incomplete=true;return;}
    if(pre!==post) rows.push({i,pubkey,pre,post,delta:post-pre,decimals:9});
  });
  if(incomplete) warnings.push('Some native balances were unavailable.');
  if(!Array.isArray(meta.preTokenBalances)||!Array.isArray(meta.postTokenBalances)) {
    warnings.push('Token balance recording was unavailable or incomplete.');
  }
  const tokens=new Map();
  for(const when of ['pre','post']) {
    for(const item of meta[when+'TokenBalances']??[]) {
      const {accountIndex:i,mint,uiTokenAmount:values}=item;
      if(!accounts[i] || !mint || !values || !Number.isInteger(values.decimals)
        || values.decimals<0 || values.decimals>255 || exact(values.amount)===null) {
        incomplete=true;
        warnings.push('A token record was missing an account, amount or decimals.');
        continue;
      }
      const id=i+':'+mint;
      const row=tokens.get(id)??{i,pubkey:accounts[i].pubkey,mint,
        decimals:values.decimals,wrapped:nativeMints.has(mint)};
      if(row.decimals!==values.decimals || when in row) row.ambiguous=true;
      row[when]=exact(values.amount);
      row[when+'Owner']=item.owner;
      tokens.set(id,row);
    }
  }
  for(const row of tokens.values()) {
    if(row.ambiguous) { warnings.push('Conflicting token records omitted. See Raw JSON.');continue; }
    if(row.pre==null && before[row.i]===0n) {row.pre=0n;row.edge='Account opened';}
    if(row.post==null && after[row.i]===0n) {row.post=0n;row.edge='Account closed';}
    if(row.pre==null || row.post==null) {
      row.edge='One side not recorded';
      row.delta=null;
    } else row.delta=row.post-row.pre;
    if(row.delta!==0n || row.edge || row.preOwner!==row.postOwner) rows.push(row);
  }
  return rows;
}

function callsFor(message,meta,warnings) {
  const calls=[];
  const failed=meta.err!==null;
  const failure=meta.err?.InstructionError?.[0];
  const known=Number.isInteger(failure) && failure>=0 && failure<message.instructions.length;
  if(failed && !known) warnings.push('The error does not identify a failed instruction. Execution order is uncertain.');
  if(!Array.isArray(meta.innerInstructions)) warnings.push('Inner instructions were not recorded.');
  const inner=new Map();
  for(const group of meta.innerInstructions??[]) {
    if(!message.instructions[group.index]) {
      warnings.push('An inner call has no matching parent. See Raw JSON.');
      continue;
    }
    const list=inner.get(group.index)??[];
    for(const call of group.instructions) list.push(call);
    inner.set(group.index,list);
  }
  function add(ix,index,child=null) {
    if(typeof ix?.programId!=='string'||(ix.program!=null&&typeof ix.program!=='string'))
      throw Error('Incomplete instruction record.')
    const isInner=child!==null;
    const decoded=ix.parsed!=null;
    let status='';
    if(failed) {
      if(!known) status='Execution unknown';
      else if(index<failure && !isInner && index===0 && ix.programId==='11111111111111111111111111111111'
        && ix.parsed?.type==='advanceNonce') status='Durable nonce advances persist after execution failure. Nonce state was not verified.';
      else if(index<failure && !isInner && index===0 && !decoded && ix.programId==='11111111111111111111111111111111')
        status='Undecoded system instruction. A durable nonce advance can persist.';
      else if(index<failure) status='Effects rolled back';
      else if(index>failure) status='Not reached';
      else status=isInner?'Within failed step · outcome unknown':'Failed instruction';
    }
    const name=ix.program??(ix.programId==='ComputeBudget111111111111111111111111111111'
      ? 'Compute budget':'Unknown program');
    const label=decoded ? String(ix.parsed?.type??'Parsed data') : 'Undecoded';
    const nesting=isInner && Number.isInteger(ix.stackHeight) && ix.stackHeight>=2
      ? ix.stackHeight : null;
    calls.push({ix,index,child,name,label,status,decoded,nesting});
  }
  message.instructions.forEach((ix,index)=>{
    add(ix,index);
    inner.get(index)?.forEach((call,j)=>add(call,index,j));
  });
  return calls;
}

// Local display budgets. Apply before caching on the server and before rendering
// in the browser. Missing balance metadata stays unavailable.
export function validateRecord(tx,requested) {
  const signature=tx?.transaction?.signatures?.[0];
  const message=tx?.transaction?.message;
  const meta=tx?.meta;
  if (!Array.isArray(tx?.transaction?.signatures)||!validSignature(signature) || (requested && signature!==requested) || !Array.isArray(message?.accountKeys)
    || !Array.isArray(message?.instructions) || !meta || !Object.hasOwn(meta,'err')
    || !Number.isSafeInteger(tx.slot)||tx.slot<0) throw Error('Incomplete transaction record.');
  if(Number.isInteger(tx.version)&&tx.version>1) throw Error('Unsupported transaction version.');
  const check=ok=>{if(!ok)throw Error('Incomplete transaction record.')};
  const limit=ok=>{if(!ok)throw Error('Record too large to display.')};
  const u64=value=>{
    const n=exact(value);
    return n!=null&&n>=0n&&n<=18446744073709551615n;
  };
  check(['legacy',0,1,undefined].includes(tx.version));
  const n=message.accountKeys.length;
  limit(n<=512 && message.instructions.length<=2048);
  check(n>0 && message.accountKeys.every(a=>validKey(a?.pubkey)&&typeof a.signer==='boolean'&&typeof a.writable==='boolean'));
  const instruction=ix=>validKey(ix?.programId)&&(ix.program==null||typeof ix.program==='string')
    &&(ix.parsed?.type==null||typeof ix.parsed.type==='string')
    &&(ix.parsed?.info?.tokenAmount?.amount==null||typeof ix.parsed.info.tokenAmount.amount==='string');
  check(message.instructions.every(instruction));
  const inner=meta.innerInstructions??[];
  check(Array.isArray(inner));
  limit(inner.length<=2048);
  let count=message.instructions.length;
  for(const group of inner){
    check(Number.isInteger(group?.index)&&group.index>=0&&group.index<message.instructions.length&&Array.isArray(group.instructions));
    count+=group.instructions.length;
    limit(count<=4096);
    check(group.instructions.every(instruction));
  }
  check(meta.fee==null||u64(meta.fee));
  for(const values of [meta.preBalances,meta.postBalances])
    check(values==null||(Array.isArray(values)&&values.length===n&&values.every(u64)));
  for(const rows of [meta.preTokenBalances,meta.postTokenBalances]) {
    if(rows==null)continue;
    check(Array.isArray(rows));limit(rows.length<=512);
    for(const r of rows){
      const amount=r?.uiTokenAmount;
      check(Number.isInteger(r?.accountIndex)&&r.accountIndex>=0&&r.accountIndex<n&&validKey(r.mint)&&
        (r.owner==null||r.owner===''||validKey(r.owner))&&typeof amount?.amount==='string'&&u64(amount.amount)
        &&Number.isInteger(amount.decimals)&&amount.decimals>=0&&amount.decimals<=255);
    }
  }
}

export function analyze(raw,requested) {
  const tx=parseRecord(raw);
  validateRecord(tx,requested);
  const {meta,transaction:{message,signatures:[signature]}}=tx;
  // jsonParsed already resolves lookup tables. Do not append loadedAddresses.
  const accounts=message.accountKeys;
  const warnings=[];
  const calls=callsFor(message,meta,warnings);
  const changes=balances(meta,accounts,warnings);
  return {raw,signature,slot:tx.slot,version:tx.version,blockTime:tx.blockTime,
    accounts,calls,changes,logs:meta.logMessages,fee:exact(meta.fee),error:meta.err,warnings:[...new Set(warnings)]};
}
