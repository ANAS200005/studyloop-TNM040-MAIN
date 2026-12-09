import { randomUUID, createHash } from 'node:crypto'
import { getAdminClient, indexRagDocument, RagError } from './rag.ts'
import { getTextEmbeddingProvider, LEXICAL_EMBEDDING_MODEL } from './embeddings.ts'
import { prepareStoredDocument, storedDocumentJob } from './cloudDocuments.ts'
import {hardeningEnabled} from './hardening.ts'
import {processAccountDeletion} from './accountDeletion.ts'
import {db} from './db.ts'

type QueueJob = {
  msg_id: number
  read_ct: number
  job_id: string
  owner_id: string
  payload: Record<string, unknown>
}

function queueSetupError(error?: { code?: string; message?: string }, log = true) {
  if (error?.code === '42804') {
    return new RagError(503, 'RAG-kön är blockerad av ett typfel i databasen. Kör supabase/fix_rag_queue_claim.sql i Supabase SQL Editor. Dina uppladdade filer finns kvar.')
  }
  if (error && log) console.error('Supabase RAG-köfel:', error.code ?? 'okänd kod', error.message ?? 'okänt fel')
  if (error?.code === 'PGRST202') {
    return new RagError(503, 'Supabase hittar inte RAG-köfunktionen. Kör den senaste supabase/setup_rag_queue.sql i SQL Editor och försök igen.')
  }
  if (error?.code === '42501') {
    return new RagError(503, 'Supabase nekade åtkomst till RAG-kön. Kontrollera service-nyckeln och SQL-installationens behörigheter.')
  }
  return new RagError(503, 'Supabase RAG-kö saknas eller kan inte nås. Kontrollera Supabase-konfigurationen och kör supabase/setup_rag_queue.sql i SQL Editor.')
}

export async function enqueueRagDocument(ownerId: string, payload: Record<string, unknown>) { // Lägger dokumentet i arbetskön
  const sourceId = typeof payload.sourceId === 'string' ? payload.sourceId.trim() : ''
  if (!sourceId || sourceId.length > 120) throw new RagError(400, 'Käll-ID saknas eller är ogiltigt.')
  const embeddingModel = getTextEmbeddingProvider()?.modelId ?? LEXICAL_EMBEDDING_MODEL
  const payloadHash = createHash('sha256').update(`${embeddingModel}:${JSON.stringify(payload)}`).digest('hex')
  const { data, error } = await getAdminClient().rpc('enqueue_studyloop_rag_index', {
    p_owner_id: ownerId,
    p_source_id: sourceId,
    p_job_id: randomUUID(),
    p_payload_hash: payloadHash,
    p_payload: payload,
  })
  if (error || typeof data !== 'string') throw queueSetupError(error ?? undefined)
  return { queued: data === 'queued' || data === 'processing', status: data }
}

export async function getRagDocumentStatus(ownerId: string, sourceId: string) { // Hämtar status för indexeringen
  const { data, error } = await getAdminClient().rpc('get_studyloop_rag_index_status', {
    p_owner_id: ownerId, p_source_id: sourceId,
  })
  if (error) throw queueSetupError(error)
  const row = Array.isArray(data) ? data[0] as { status?: string; error?: string | null } | undefined : undefined
  if (row?.status === 'queued' && workerError) {
    return { status: row.status, error: workerError, blocked: true }
  }
  return row ? { status: row.status ?? 'queued', error: row.error ?? null } : { status: 'missing', error: null }
}

let workerStarted = false
let warnedAboutSetup = false
let workerError: string | null = null

export function startRagIndexWorker() { // Startar dokumentarbetaren
  if (workerStarted) return
  workerStarted = true
  const concurrency=Math.max(1,Math.min(4,Number(process.env.RAG_WORKER_CONCURRENCY)||2))
  if(hardeningEnabled){
    const workerId=randomUUID()
    const beat=async()=>{
      const client=getAdminClient()
      const result=await client.from('studyloop_worker_heartbeats').upsert({worker_id:workerId,updated_at:new Date().toISOString()})
      if(result.error)console.error('Worker heartbeat failed:',result.error.code)
      await client.from('studyloop_worker_heartbeats').delete().lt('updated_at',new Date(Date.now()-7*86400000).toISOString())
    }
    void beat().catch(()=>{});setInterval(()=>void beat().catch(()=>{}),20000)
    let cleaning=false
    setInterval(()=>{if(cleaning)return;cleaning=true;void(async()=>{
      const {data,error}=await getAdminClient().from('studyloop_deletion_requests').select('auth_owner,legacy_owner').eq('legacy_cleanup_done',true).limit(5)
      if(error)throw new Error('Deletion queue unavailable')
      for(const request of data??[])await processAccountDeletion(request,(auth,legacy)=>{
        db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(legacy)
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(legacy)
        db.prepare('DELETE FROM users WHERE id = ? AND supabase_user_id = ?').run(legacy,auth)
      })
    })().catch(()=>console.error('Account deletion incomplete; retained for retry.')).finally(()=>{cleaning=false})},15000)
  }
  for(let i=0;i<concurrency;i++)void workerLoop()
}

async function workerLoop() { // Hämtar och behandlar köjobb
  while (true) {
    try {
      const { data, error } = await getAdminClient().rpc('claim_studyloop_rag_index')
      if (error) throw error
      warnedAboutSetup = false
      workerError = null
      const job = (Array.isArray(data) ? data[0] : undefined) as QueueJob | undefined
      if (!job) { await new Promise((resolve)=>setTimeout(resolve,1000)); continue }
      const heartbeat = job.payload.storedPath ? setInterval(()=>{
        void Promise.resolve(getAdminClient().rpc('extend_studyloop_rag_lease',{p_msg_id:job.msg_id})).then(({error})=>{if(error)console.error('Dokumentjobbets lease kunde inte förlängas:',error.code)}).catch(()=>console.error('Dokumentjobbets lease kunde inte förlängas på grund av nätverksfel.'))
      },60000) : null
      const started=Date.now()
      try {
        if(job.read_ct>5)throw new Error('Maximalt antal försök har nåtts. Kontrollera dokumentet innan du försöker igen.')
        const controller=new AbortController()
        const deadline=setTimeout(()=>controller.abort(),12*60*1000)
        let payload:Record<string,unknown>
        const assertCurrent=async()=>{
          if(!hardeningEnabled)return
          const current=await getAdminClient().from('rag_index_jobs').select('job_id,status').eq('owner_id',job.owner_id).eq('source_id',String(job.payload.sourceId)).maybeSingle()
          if(current.error||current.data?.job_id!==job.job_id||current.data.status!=='processing')throw new Error('Dokumentjobbet har ersatts eller raderats. Avbryter bearbetningen.')
        }
        try{payload=job.payload.storedPath ? await prepareStoredDocument(job.payload,controller.signal,assertCurrent) : job.payload}
        finally{clearTimeout(deadline)}
        if(job.payload.storedPath)await storedDocumentJob(String(job.payload.authOwner),String(job.payload.sourceId),false)
        await indexRagDocument(job.owner_id, payload, hardeningEnabled ? job.job_id : undefined)
        const { error: finishError } = await getAdminClient().rpc('finish_studyloop_rag_index', {
          p_msg_id: job.msg_id, p_job_id: job.job_id, p_success: true,
        })
        if (finishError) throw finishError
        console.info(JSON.stringify({event:'document-indexed',jobId:job.job_id,durationMs:Date.now()-started,attempt:job.read_ct}))
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Indexeringen misslyckades.'
        console.warn('RAG-indexeringen misslyckades; kön försöker igen:', message)
        const { error: finishError } = await getAdminClient().rpc('finish_studyloop_rag_index', {
          p_msg_id: job.msg_id,
          p_job_id: job.job_id,
          p_success: false,
          p_error: message,
          p_retry_seconds: Math.min(300, 15 * 2 ** Math.max(0, job.read_ct - 1)),
        })
        if (finishError) throw finishError
      } finally { if(heartbeat)clearInterval(heartbeat) }
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined
      workerError = queueSetupError({ code }, false).message
      if (!warnedAboutSetup) {
        console.warn('StudyLoop RAG-kön väntar på Supabase-konfiguration:', error instanceof Error ? error.message : error)
        warnedAboutSetup = true
      }
      await new Promise((resolve) => setTimeout(resolve, 5_000))
    }
  }
}
