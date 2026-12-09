import { useEffect, useState, type ReactNode } from 'react'
import { createClient } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { CLOUD_CHANGED, cloudEnabled, pagedHistory, connectCloudFiles, connectCloudVisuals } from '../lib/cloudRuntime'
import { CloudOutbox, encodeCloudData, recordKey, type CloudRecord } from '../lib/cloudRecords'
import {CloudQueueStorage} from '../lib/cloudQueueStorage'
import {readAppCache,writeAppCache,initializeAppCache,appCacheStorage,flushAppCache} from '../lib/cloudCache'
import { getPdf, loadState, saveState, type PdfVisualIndex } from '../lib/storage'
import { normalizeNotebooks } from '../lib/notebooks'

const bucket = 'studyloop-documents'
export function CloudStorageGate({userId,authOwner, children}: {userId: string;authOwner?:string; children: ReactNode}) { // Kopplar appen till molnlagring
  return cloudEnabled ? <ConnectedStorage userId={userId} authOwner={authOwner}>{children}</ConnectedStorage> : children
}

function ConnectedStorage({userId,authOwner, children}: {userId: string;authOwner?:string; children: ReactNode}) {
  const [status, setStatus] = useState('Ansluter till din molnlagring…')
  const [ready, setReady] = useState(false)
  const [conflicts, setConflicts] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [resolution, setResolution] = useState<((local: boolean) => void) | null>(null)
  useEffect(() => { // Startar och städar upp användarens synkning
    let alive = true
    let applying = false
    let hydrated = false
    let cleanupFiles: (() => void) | undefined
    let cleanupVisuals: (()=>void) | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let interval: ReturnType<typeof setInterval> | undefined
    let activeFlush: Promise<void> | null = null
    let refresh = async () => {}
    const notebookKey = `studyloop-ai-notebooks:${userId}`
    const readLocal = () => ({state: loadState(userId), notebooks: normalizeNotebooks(JSON.parse(readAppCache(notebookKey) ?? '[]'))
      .filter((row) => !(JSON.parse(readAppCache(`${notebookKey}:deleted`) ?? '[]') as string[]).includes(row.id))})
    let engine: CloudOutbox
    let cloud: typeof supabase
    let durable: CloudQueueStorage
    const report = (message: string) => { if (alive) setStatus(message) }
    const publish = () => { // Uppdaterar lokal cache med synkade data
      if (!alive || !hydrated) return
      const snapshot = engine.snapshot()
      applying = true
      try {
        if (!saveState(userId, snapshot.state)) throw new Error('Webbläsarens cache kunde inte sparas.')
        writeAppCache(notebookKey, JSON.stringify(snapshot.notebooks))
        const allRows = new Map([...engine.rows,...[...engine.pending].map(([key,row])=>[key,{...row,revision:row.expectedRevision}] as const)])
        writeAppCache(`${notebookKey}:deleted`,JSON.stringify([...allRows.values()].filter((row)=>row.kind==='notebooks'&&row.deleted).map((row)=>row.id)))
        window.dispatchEvent(new StorageEvent('storage', {key:`studyloop-state-v2:${userId}`,storageArea:localStorage}))
        window.dispatchEvent(new StorageEvent('storage', {key:notebookKey,storageArea:localStorage}))
      } finally { applying = false }
    }
    const flush = (): Promise<void> => { // Skickar väntande ändringar i omgångar
      if (activeFlush) return activeFlush
      activeFlush = (async () => {
        while (alive && !engine.conflicts.size) {
          if(!engine.pending.size)for(const row of durable.take())engine.pending.set(recordKey(row),row)
          if(!engine.pending.size)break
          const batch = [...engine.pending.values()].slice(0,50)
          await flushAppCache()
          report(`Sparar ${engine.pending.size} ändringar i molnet…`)
          const {data,error} = await cloud.rpc('apply_studyloop_changes',{p_changes:batch})
          if(error?.message.includes('Sync rate limit')){await new Promise((resolve)=>setTimeout(resolve,3000));continue}
          if (error) throw new Error(`Molnsynkroniseringen misslyckades: ${error.message}`)
          if(!Array.isArray(data)||data.length!==batch.length)throw new Error('Molnet returnerade en ofullständig sparbekräftelse. Synkkön behålls.')
          engine.acknowledge(batch,data)
          if (alive) setConflicts(engine.conflicts.size > 0)
        }
        if (engine.conflicts.size) { report('Samma post har ändrats på en annan enhet. Välj vilken version som ska behållas. Den lokala kön finns kvar.'); return }
        publish(); report('Sparat i molnet')
      })().catch((error) => { report(`${error instanceof Error ? error.message : 'Nätverksfel'}. Ändringarna ligger kvar i den lokala synkkön.`); throw error })
        .finally(() => { activeFlush = null })
      return activeFlush
    }
    const changed = (event: Event) => { // Lägger nya lokala ändringar i synkkön
      if (applying || !engine || (event instanceof CustomEvent && event.detail !== userId)) return
      try {
        const local = readLocal()
        engine.stage(encodeCloudData(local.state,local.notebooks))
        if(engine.pending.size)report('Ändringar väntar på molnsynkronisering…')
        clearTimeout(timer); timer = setTimeout(() => { void flush().catch(() => {}) },1000)
      } catch (error) { report(error instanceof Error ? error.message : 'Synkkön kunde inte sparas.'); }
    }
    const online = () => { void refresh().catch((error) => report(String(error))) }
    const cacheError=()=>report('Webbläsarens cache kunde inte skrivas. Kontrollera anslutningen och att ändringarna har sparats i molnet innan du stänger sidan.')
    const privacyLogout=()=>{alive=false;clearTimeout(timer);clearInterval(interval);cleanupFiles?.();cleanupVisuals?.();window.removeEventListener(CLOUD_CHANGED,changed)}
    const init = async () => { // Verifierar kontot innan molndata hämtas
      await initializeAppCache()
      const {data:auth,error:authError} = await supabase.auth.getUser()
      if (authError || !auth.user) throw new Error('Logga in med Supabase igen för att använda molnlagringen.')
      const owner = auth.user.id
      if(!authOwner||owner!==authOwner)throw new Error('Kontot ändrades. Ladda om och logga in igen innan molndata hämtas.')
      const cloudUrl = import.meta.env.VITE_SUPABASE_URL
      const cloudKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
      if (!cloudUrl || !cloudKey) throw new Error('Supabase-konfigurationen saknas.')
      cloud = createClient(cloudUrl,cloudKey,{accessToken:async()=>{
        const {data,error} = await supabase.auth.getSession()
        if (!alive || error || data.session?.user.id !== owner) throw new Error('Kontot ändrades. Synkroniseringen avbröts säkert.')
        return data.session.access_token
      }})
      const outboxKey = `studyloop-cloud-outbox:${owner}`
      durable = new CloudQueueStorage(outboxKey,appCacheStorage)
      engine = new CloudOutbox((changes) => durable.persist(changes),durable.take())
      setResolution(() => (keepLocal: boolean) => {
        engine.resolve(keepLocal); setConflicts(false); publish()
        void flush().then(()=>{if(!hydrated && alive)setAttempt((n)=>n+1)}).catch(()=>{})
      })
      const fetchRows = async () => { // Hämtar sparade datarader
        const checkLegacyHistory=!localStorage.getItem(`studyloop-cloud-migrated:${owner}:${userId}`)&&readLocal().notebooks.some((notebook)=>notebook.messages.length)
        const rows: CloudRecord[] = []
        for (let offset=0;;offset+=100) {
          let query=cloud.from('studyloop_records').select('kind,id,payload,revision,deleted').neq('kind','visualCache')
          if(pagedHistory&&!checkLegacyHistory)query=query.neq('kind','messages')
          const {data,error} = await query.order('kind').order('id').range(offset,offset+99)
          if (error) throw new Error(`Molnlagringen är inte tillgänglig. Kontrollera setup_cloud_storage.sql: ${error.message}`)
          rows.push(...data as CloudRecord[])
          if (data.length < 100) return rows
        }
      }
      engine.receive(await fetchRows())
      const loadedChats=new Set<string>()
      const files = {
        async loadMessages(id:string,older=false){
          if(!pagedHistory)return false
          const known=[...engine.rows.values()].filter((row)=>row.kind==='messages'&&row.payload.notebookId===id&&!row.deleted)
          known.sort((a,b)=>Number(a.payload.position)-Number(b.payload.position)||(a.id<b.id?-1:1))
          const before=older&&known.length?Number(known[0].payload.position):null
          const result=await cloud.rpc('read_studyloop_messages',{p_notebook:id,p_before:before,p_before_id:older?known[0]?.id??null:null,p_limit:50})
          if(result.error)throw new Error('Chatthistoriken kunde inte hämtas. Försök igen.')
          engine.receive(result.data as CloudRecord[]);loadedChats.add(id);publish()
          return result.data.length===50
        },
        canRead(id:string){const row=engine.pending.get(`documents:${id}`)??engine.rows.get(`documents:${id}`);return Boolean(row&&!row.deleted)},
        async upload(id: string,file: File) {
          if (file.size > 25*1024*1024) throw new Error('Dokumentet är större än 25 MB.')
          const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map((n)=>n.toString(16).padStart(2,'0')).join('')
          const path = `${owner}/${id}/${hash}.pdf`
          const {error} = await cloud.storage.from(bucket).upload(path,file,{upsert:false,contentType:'application/pdf'})
          if (error && String(error.statusCode) !== '409') throw error
          engine.put('documents',id,{path,fileName:file.name,fileSize:file.size,lastModified:file.lastModified,sha256:hash})
          await flush()
        },
        async download(id: string) {
          const row = engine.pending.get(`documents:${id}`) ?? engine.rows.get(`documents:${id}`)
          if (!row || row.deleted) return undefined
          const {data,error} = await cloud.storage.from(bucket).download(String(row.payload.path))
          if (error) throw error
          return new File([data],String(row.payload.fileName),{type:'application/pdf',lastModified:Number(row.payload.lastModified)})
        },
        async remove(id: string) {
          const row = engine.rows.get(`documents:${id}`)
          if (row) { engine.put('documents',id,row.payload,true); await flush() }
          // Immutable blobs remain recoverable until the documented retention cleanup.
        }, flush,
        async readVisual(id:string) {
          let row = engine.pending.get(`visualCache:index:${id}`) ?? engine.rows.get(`visualCache:index:${id}`)
          if(!row){
            const result=await cloud.from('studyloop_records').select('kind,id,payload,revision,deleted').eq('kind','visualCache').eq('id',`index:${id}`).maybeSingle()
            if(result.error)throw result.error
            if(result.data){engine.receive([result.data as CloudRecord]);row=result.data as CloudRecord}
          }
          return row && !row.deleted ? row.payload as unknown as PdfVisualIndex : undefined
        },
        async writeVisual(id:string,value:PdfVisualIndex) {engine.put('visualCache',`index:${id}`,value as unknown as Record<string,unknown>);await flush()},
      }
      // Keep a recovery snapshot before replacing any local state. Never delete local PDFs here.
      const marker = `studyloop-cloud-migrated:${owner}:${userId}`
      const local = readLocal()
      if (!localStorage.getItem(marker)) {
        writeAppCache(`studyloop-cloud-before-migration:${owner}:${userId}`,JSON.stringify(local))
        for (const lecture of local.state.lectures) {
          if (engine.rows.has(`documents:${lecture.id}`)) continue
          const file = await getPdf(userId,lecture.id)
          if (!file) throw new Error(`Migreringen pausades: originalfilen ${lecture.fileName} saknas lokalt. Den lokala kopian har inte tagits bort.`)
          await files.upload(lecture.id,file)
          // Local legacy visual results are retained as a cache, never promoted to trusted server evidence.
        }
        // Import only absent IDs. Existing remote records and tombstones always win.
        const initialRows=encodeCloudData(local.state,local.notebooks)
        for(let offset=0;offset<initialRows.length;offset+=50){engine.importBatch(initialRows.slice(offset,offset+50));await flush()}
        if (engine.conflicts.size) throw new Error('Migreringen kräver konfliktlösning.')
        localStorage.setItem(marker,'complete')
      }
      cleanupFiles = connectCloudFiles(userId,files)
      cleanupVisuals = connectCloudVisuals(userId,files)
      hydrated = true
      publish()
      if (!alive) {cleanupFiles();cleanupVisuals(); return}
      setReady(true)
      refresh = async () => { // Kontrollerar nyare dataversioner
        if (!alive || document.hidden) return
        if (engine.pending.size || durable.hasPending()) {await flush(); return}
        // Revision-only reconciliation avoids downloading every document's extracted text.
        const changedRows: CloudRecord[] = []
        for (let offset=0;;offset+=1000) {
          const {data,error} = await cloud.from('studyloop_records').select('kind,id,revision').neq('kind','visualCache').order('kind').order('id').range(offset,offset+999)
          if (error) throw error
          const ids = data.filter((row) => (!pagedHistory||row.kind!=='messages'||engine.rows.has(recordKey(row)))&&engine.rows.get(recordKey(row))?.revision !== row.revision).map((row)=>row.id)
          for (let start=0;start<ids.length;start+=50) {
            const result = await cloud.from('studyloop_records').select('kind,id,payload,revision,deleted').in('id',ids.slice(start,start+50))
            if (result.error) throw result.error
            changedRows.push(...result.data as CloudRecord[])
          }
          if (data.length < 1000) break
        }
        if (changedRows.length) {
          engine.receive(changedRows);publish()
          for(const row of changedRows)if(row.kind==='notebooks'&&loadedChats.has(row.id)&&!row.deleted)await files.loadMessages(row.id)
        }
        report('Sparat i molnet')
      }
      window.addEventListener(CLOUD_CHANGED,changed)
      window.addEventListener('online',online)
      window.addEventListener('focus',online)
      window.addEventListener('studyloop-cache-error',cacheError)
      window.addEventListener('studyloop-privacy-logout',privacyLogout)
      interval = setInterval(online,60000)
      await flush()
    }
    void init().catch((error) => report(error instanceof Error ? error.message : 'Molnlagringen kunde inte startas.'))
    return () => {alive=false;cleanupFiles?.();cleanupVisuals?.();clearTimeout(timer);clearInterval(interval);window.removeEventListener(CLOUD_CHANGED,changed);window.removeEventListener('online',online);window.removeEventListener('focus',online);window.removeEventListener('studyloop-cache-error',cacheError);window.removeEventListener('studyloop-privacy-logout',privacyLogout)}
  },[userId,authOwner,attempt])
  return <><div className="cloud-sync-status" role="status" data-saved={status==='Sparat i molnet'} style={{background:status==='Sparat i molnet'?'#e0f0e7':'#fff1d7'}}>{status} {conflicts && <><button onClick={()=>resolution?.(false)}>Behåll molnversionen</button><button onClick={()=>resolution?.(true)}>Behåll min version</button></>} {status!=='Sparat i molnet'&&<button onClick={()=>{setReady(false);setAttempt((n)=>n+1)}}>Anslut igen</button>}</div>{ready ? children : <p style={{padding:24}}>Dina lokala filer behålls medan anslutningen eller migreringen kontrolleras.</p>}</>
}
