// A small cache with a time limit per entry. Oldest entries go first when it is full.
export function memoryCache(max=5000){
  const items=new Map()
  return {
    async get(k){
      const i=items.get(k)
      if(!i)return null
      if(i.until<=Date.now()){items.delete(k);return null}
      return structuredClone(i.value)
    },
    async set(k,value,{ttl=600}={}){
      items.delete(k)
      while(items.size>=max)items.delete(items.keys().next().value)
      items.set(k,{value:structuredClone(value),until:Date.now()+ttl*1000})
    }
  }
}
