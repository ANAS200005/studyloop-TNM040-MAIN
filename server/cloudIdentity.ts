import type { User } from '@supabase/supabase-js'
import type { UserRow } from './db.ts'
import { getAdminClient, RagError } from './rag.ts'
import {hardeningEnabled} from './hardening.ts'

export async function cloudPrincipal(auth: User,allowDeleting=false): Promise<UserRow> { // Kopplar Auth till lokalt konto
  const deletion = hardeningEnabled ? await getAdminClient().from('studyloop_deletion_requests').select('auth_owner').eq('auth_owner',auth.id).maybeSingle() : {data:null,error:null}
  if(deletion.error)throw new RagError(503,'Säkerhetsuppdateringen saknas. Kör setup_production_hardening.sql.')
  if(deletion.data&&!allowDeleting)throw new RagError(403,'Kontot håller på att raderas.')
  const {data,error} = await getAdminClient().from('studyloop_account_links').select('legacy_account_id').eq('auth_user_id',auth.id).maybeSingle()
  if (error) throw new RagError(503,'Molnidentiteten är inte installerad. Kör setup_cloud_storage.sql.')
  const field = (key: string) => typeof auth.user_metadata?.[key] === 'string' ? String(auth.user_metadata[key]).slice(0,200) : null
  return {id:data?.legacy_account_id ?? auth.id,supabase_user_id:auth.id,email:auth.email ?? '',name:field('full_name') ?? field('name') ?? auth.email?.split('@')[0] ?? 'Student',
    education:field('education'),university:field('university'),program_year:field('program_year'),password_hash:'',password_salt:'',created_at:auth.created_at}
}
export async function saveCloudIdentity(authId: string, legacyId: string) { // Sparar kontokopplingen
  const client = getAdminClient()
  const {data,error} = await client.from('studyloop_account_links').select('legacy_account_id').eq('auth_user_id',authId).maybeSingle()
  if (error) throw new RagError(503,'Molnidentiteten är inte installerad. Kör setup_cloud_storage.sql.')
  if (data && data.legacy_account_id !== legacyId) throw new RagError(409,'Kontots identitetskoppling skiljer sig. Avbryter för att skydda befintliga data.')
  if (!data) {
    const result = await client.from('studyloop_account_links').insert({auth_user_id:authId,legacy_account_id:legacyId})
    if (result.error) throw new RagError(503,'Kunde inte spara kontokopplingen i molnet.')
  }
}
