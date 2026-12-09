import {getAdminClient,RagError} from './rag.ts'
import {hardeningEnabled} from './hardening.ts'

/** Never delete Auth first: Storage ownership would otherwise strand objects. */
export async function requestAccountDeletion(authOwner:string,legacyOwner:string,accessToken:string,confirmation:unknown) { // Startar borttagning av kontot
  if(!hardeningEnabled)throw new RagError(503,'Installera och verifiera setup_production_hardening.sql innan kontoradering aktiveras.')
  if(confirmation!=='RADERA')throw new RagError(400,'Bekräfta med RADERA.')
  const client=getAdminClient()
  const verified=await client.auth.getUser(accessToken)
  const signedIn=Date.parse(verified.data.user?.last_sign_in_at??'')
  if(verified.error || verified.data.user?.id!==authOwner || !Number.isFinite(signedIn) || Date.now()-signedIn>10*60*1000)throw new RagError(403,'Logga ut och logga in igen innan du raderar kontot. Inloggningen får vara högst tio minuter gammal.')
  const result=await client.rpc('begin_studyloop_account_deletion',{p_auth_owner:authOwner,p_legacy_owner:legacyOwner})
  if(result.error)throw new RagError(503,'Kontoraderingen kunde inte startas. Inga filer har tagits bort.')
}

export async function removeOwnedObjects(bucket:string,owner:string) { // Tar bort användarens filer
  if(!/^[0-9a-f-]{36}$/i.test(owner))throw new Error('Invalid owner')
  const store=getAdminClient().storage.from(bucket)
  const walk=async(prefix:string):Promise<void>=>{
    // Always page from zero: deleting a page shifts later objects forward.
    for(;;){
      const result=await store.list(prefix,{limit:100,offset:0,sortBy:{column:'name',order:'asc'}})
      if(result.error){if(String(result.error.message).includes('Bucket not found'))return;throw new Error('Private object listing failed')}
      if(!result.data?.length)return
      const paths:string[]=[]
      for(const entry of result.data){
        if(!entry.name || entry.name.includes('/') || entry.name==='.' || entry.name==='..')throw new Error('Invalid object path')
        const path=`${prefix}/${entry.name}`
        if(entry.id)paths.push(path);else await walk(path)
      }
      if(paths.length){const removed=await store.remove(paths);if(removed.error)throw new Error('Private object cleanup failed')}
    }
  }
  await walk(owner)
}

/** Idempotent worker step; a failure leaves the durable request for another attempt. */
export async function processAccountDeletion(request:{auth_owner:string;legacy_owner:string},removeLegacy:(auth:string,legacy:string)=>void) { // Rensar kontots sparade data
  const client=getAdminClient()
  for(const bucket of ['studyloop-documents','studyloop-avatars'])await removeOwnedObjects(bucket,request.auth_owner)
  const records=await client.from('studyloop_records').delete().eq('owner_id',request.auth_owner)
  if(records.error)throw new Error('Account record cleanup failed')
  removeLegacy(request.auth_owner,request.legacy_owner)
  const auth=await client.auth.admin.deleteUser(request.auth_owner)
  if(auth.error && auth.error.status!==404)throw new Error('Auth cleanup failed')
  const link=await client.from('studyloop_account_links').delete().eq('auth_user_id',request.auth_owner)
  if(link.error)throw new Error('Identity cleanup failed')
  const done=await client.from('studyloop_deletion_requests').delete().eq('auth_owner',request.auth_owner)
  if(done.error)throw new Error('Deletion acknowledgement failed')
}
