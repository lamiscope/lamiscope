// Pure rules behind the holder view. Marks state a size, a role or a movement. They are not a verdict.
export const names={pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA:'PumpSwap','6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P':'Pump bonding curve',
 '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8':'Raydium AMM v4',CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C:'Raydium CPMM',
 CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK:'Raydium CLMM',LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj:'Raydium LaunchLab',
 LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo:'Meteora DLMM',cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG:'Meteora DAMM v2',
 dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN:'Meteora bonding curve',whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc:'Orca Whirlpool'}
const authorities={'5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1':'Raydium AMM v4',GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL:'Raydium CPMM'}
export const isProgram=r=>['program','derived','burn'].includes(r.kind)
// Some pools keep tokens under a shared program address, so the pool itself is not a holder.
export const hub=(rows,pool)=>rows.find(r=>pool&&r.owner===pool)?.owner??rows.find(r=>names[r.program]||authorities[r.owner])?.owner??null
export function role(r,pool,known){
  if(r.kind==='burn')return 'Burn address'
  const name=names[r.program]??authorities[r.owner]
  if(pool&&r.owner===pool)return 'Main pool'+(name?' · '+name:'')
  if(name)return name+' account'
  if(known)return known.name+(known.category?' · '+known.category:'')
  return r.kind==='program'?'Program account':r.kind==='derived'?'Program-controlled address':r.kind==='wallet'?'Wallet address':'Type not checked'
}
// Percent of supply with four decimals kept, from exact integers.
export function share(amount,supply){
  if(amount==null||!BigInt(supply))return null
  return Number(BigInt(amount)*1000000n/BigInt(supply))/10000
}
const add=rows=>rows.reduce((n,r)=>n+BigInt(r.amount??0),0n)
// Raydium keeps many pools under one address, so its balance is named for the program and not for one pool.
function venue(ranked,supply){
  const r=ranked.find(r=>authorities[r.owner])
  return r?{name:authorities[r.owner],share:share(r.amount,supply)}:null
}
// Wallets joined by a first funder, with the share of supply they hold together.
export function clusters(d,found){
  if(!found)return []
  const by=new Map(d.rows.filter(r=>r.rank&&r.amount!=null).map(r=>[r.owner,r])),supply=BigInt(d.supply)
  return found.groups.map(g=>{
    const owners=[...new Set([...g.owners,...(by.has(g.from)?[g.from]:[])])].filter(o=>by.has(o))
    return {...g,owners,share:share(add(owners.map(o=>by.get(o))),supply)}
  }).filter(g=>g.owners.length>1).sort((a,b)=>b.share-a.share)
}
export function summary(d,pool){
  const ranked=d.rows.filter(r=>r.rank&&r.amount!=null)
  const wallets=ranked.filter(r=>!isProgram(r)),ten=wallets.slice(0,10)
  const programs=ranked.filter(isProgram),supply=BigInt(d.supply)
  const main=pool&&d.rows.find(r=>r.owner===pool&&r.amount!=null)
  const rest=supply-add(ten)-add(programs)
  return {ten:ten.length,wallets:share(add(ten),supply),programs:share(add(programs),supply),programCount:programs.length,
    other:share(rest>0n?rest:0n,supply),largest:wallets[0]??null,poolShare:main?share(main.amount,supply):null,venue:main?null:venue(ranked,supply),
    versusPool:main&&BigInt(main.amount)>0n?Number(add(ten)*100n/BigInt(main.amount))/100:null}
}
export function changes(first,now){
  if(!first||!now||now.slot<=first.slot||now.decimals!==first.decimals)return []
  const old=new Map(first.rows.map(r=>[r.owner,r]))
  return now.rows.flatMap(r=>{
    const o=old.get(r.owner)
    if(o?.amount==null||r.amount==null)return []
    const diff=BigInt(r.amount)-BigInt(o.amount)
    return [{...r,before:o.amount,diff,percent:BigInt(o.amount)?Number(diff*10000n/BigInt(o.amount))/100:null,ofSupply:share(diff,now.supply)}]
  })
}
export function marks(d,first,{creator,sells,groups=[]}){
  const joined=new Map(groups.filter(g=>g.busy===false).flatMap(g=>g.owners.map(o=>[o,g.owners.length-1])))
  const out=new Map(),moved=new Map(changes(first,d).map(c=>[c.owner,c]))
  for(const r of d.rows){
    if(r.amount==null)continue
    const list=[],size=share(r.amount,d.supply),c=moved.get(r.owner)
    if(creator&&r.owner===creator&&(r.amount!=='0'||c?.diff))list.push('Named as creator')
    if(size>=5){
      if(['wallet','unknown'].includes(r.kind))list.push('Over 5% of supply')
      else if(['program','derived'].includes(r.kind)&&!names[r.program]&&!authorities[r.owner])list.push('Unidentified, over 5%')
    }
    if(!isProgram(r)&&c){
      if(c.percent<=-10&&c.ofSupply<=-.05)list.push('Balance down '+Math.round(-c.percent)+'%')
      else if(c.ofSupply>=.25)list.push('Balance up '+c.ofSupply.toFixed(2)+'% of supply')
    }
    const n=!isProgram(r)&&sells.get(r.owner)
    if(n&&r.rank)list.push('Named in '+n+(n===1?' sell':' sells'))
    const peers=joined.get(r.owner)
    if(peers)list.push('Funding links it to '+peers+(peers===1?' other holder':' other holders'))
    if(list.length)out.set(r.owner,list)
  }
  return out
}
