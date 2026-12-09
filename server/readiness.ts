import {getAdminClient} from './rag.ts'
import {hardeningEnabled} from './hardening.ts'
export async function workerReadiness(now=Date.now()) { // Kontrollerar dokumentarbetarens status
  if(!hardeningEnabled)return {ready:false,reason:'hardening-not-enabled'}
  const client=getAdminClient()
  const [heartbeat,jobs,deletions,schema]=await Promise.all([
    client.from('studyloop_worker_heartbeats').select('worker_id').gte('updated_at',new Date(now-90000).toISOString()).limit(1),
    client.from('rag_index_jobs').select('updated_at').in('status',['queued','processing']).order('updated_at').limit(1),
    client.from('studyloop_deletion_requests').select('created_at').order('created_at').limit(1),
    client.rpc('studyloop_hardening_version'),
  ])
  if(heartbeat.error||jobs.error||deletions.error||schema.error||schema.data!=='hardening-v1')return {ready:false,reason:'worker-schema-unavailable'}
  if(!heartbeat.data?.length)return {ready:false,reason:'worker-heartbeat-missing'}
  if(jobs.data?.[0] && now-Date.parse(jobs.data[0].updated_at)>20*60*1000)return {ready:false,reason:'document-queue-stalled'}
  if(deletions.data?.[0] && now-Date.parse(deletions.data[0].created_at)>10*60*1000)return {ready:false,reason:'account-deletion-stalled'}
  return {ready:true,reason:'ok'}
}
