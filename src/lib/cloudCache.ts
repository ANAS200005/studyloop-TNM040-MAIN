import {cloudEnabled} from './cloudRuntime' // Lokal cache för molndata
const memory=new Map<string,string>()
let database:Promise<IDBDatabase>|undefined
let channel:BroadcastChannel|undefined
let writing=false
let draining=Promise.resolve()
let failure:unknown=null
const dirty=new Map<string,string|null>()
const open=()=>database??=new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('studyloop-cloud-cache-v1',1)
  request.onupgradeneeded=()=>request.result.createObjectStore('entries')
  request.onsuccess=()=>resolve(request.result)
  request.onerror=()=>{database=undefined;reject(request.error)}
})
export const readAppCache=(key:string):string|null=>cloudEnabled?(memory.get(key)??localStorage.getItem(key)):localStorage.getItem(key)
export function writeAppCache(key:string,value:string) {
  if(!cloudEnabled){localStorage.setItem(key,value);return}
  if(memory.get(key)===value)return
  memory.set(key,value)
  channel?.postMessage({key,value})
  dirty.set(key,value)
  drain()
}
function drain(){
  if(writing)return
  writing=true
  failure=null
  draining=(async()=>{
    const db=await open()
    while(dirty.size){
      const batch=[...dirty];dirty.clear()
      try{
        await new Promise<void>((resolve,reject)=>{
          const tx=db.transaction('entries','readwrite')
          for(const [key,value] of batch){if(value===null)tx.objectStore('entries').delete(key);else tx.objectStore('entries').put(value,key)}
          tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)
        })
      }catch(error){for(const [key,value] of batch)if(!dirty.has(key))dirty.set(key,value);throw error}
    }
  })().catch((error)=>{failure=error;window.dispatchEvent(new Event('studyloop-cache-error'))}).finally(()=>{writing=false})
}
export async function flushAppCache(){if(!writing&&dirty.size)drain();await draining;if(failure)throw new Error('Den lokala synkkön kunde inte sparas säkert.')}
export const appCacheStorage={
  get length(){return new Set([...memory.keys(),...Object.keys(localStorage)]).size},
  key(index:number){return [...new Set([...memory.keys(),...Object.keys(localStorage)])][index]??null},
  getItem:readAppCache,
  setItem:writeAppCache,
  removeItem(key:string){memory.delete(key);localStorage.removeItem(key);dirty.set(key,null);drain()},
}
export async function initializeAppCache() {
  if(!cloudEnabled)return
  const db=await open()
  const tx=db.transaction('entries','readonly'),store=tx.objectStore('entries')
  const keys=store.getAllKeys(),values=store.getAll()
  await Promise.all([new Promise<void>((resolve,reject)=>{keys.onsuccess=()=>resolve();keys.onerror=()=>reject(keys.error)}),new Promise<void>((resolve,reject)=>{values.onsuccess=()=>resolve();values.onerror=()=>reject(values.error)})])
  keys.result.forEach((key,index)=>{if(!memory.has(String(key)))memory.set(String(key),values.result[index])})
  if(!channel && typeof window.BroadcastChannel!=='undefined'){
    channel=new BroadcastChannel('studyloop-cloud-cache')
    channel.onmessage=(event:MessageEvent<{key:string;value:string}>)=>{
      if(typeof event.data?.key!=='string'||typeof event.data?.value!=='string')return
      memory.set(event.data.key,event.data.value)
      window.dispatchEvent(new StorageEvent('storage',{key:event.data.key,storageArea:localStorage}))
    }
  }
}
