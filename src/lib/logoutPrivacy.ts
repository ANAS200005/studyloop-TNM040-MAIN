import {appCacheStorage,flushAppCache,initializeAppCache} from './cloudCache' // Rensar privat cache vid utloggning
import {cloudEnabled} from './cloudRuntime'

export async function clearSyncedAccountCache(userId:string,authOwner:string) {
  if(!cloudEnabled)return
  await initializeAppCache();await flushAppCache()
  const prefixes=[`studyloop-cloud-outbox:${authOwner}:`]
  const keys=Array.from({length:appCacheStorage.length},(_,i)=>appCacheStorage.key(i)).filter((key):key is string=>Boolean(key))
  if(keys.some((key)=>prefixes.some((prefix)=>key.startsWith(prefix))))throw new Error('Du har ändringar som inte sparats i molnet. Anslut och vänta på ”Sparat i molnet” innan du loggar ut. Dina ändringar har behållits.')
  window.dispatchEvent(new Event('studyloop-privacy-logout'))
  const owned=(key:string)=>key===`studyloop-state-v2:${userId}`||key.startsWith(`studyloop-ai-notebooks:${userId}`)||key.startsWith(`studyloop-cloud-before-migration:${authOwner}:${userId}`)
  for(const key of keys.filter(owned))appCacheStorage.removeItem(key)
  await flushAppCache()
  await new Promise<void>((resolve,reject)=>{
    const request=indexedDB.deleteDatabase(`studyloop-files:${userId}`)
    request.onsuccess=()=>resolve();request.onerror=()=>reject(request.error)
    request.onblocked=()=>reject(new Error('Stäng andra StudyLoop-flikar innan du rensar de lokala filkopiorna.'))
  })
}
