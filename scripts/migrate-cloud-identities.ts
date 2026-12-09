// Run on the original server before introducing additional API instances.
// Dry-run by default; never log names, emails, passwords or tokens.
import {db,type UserRow} from '../server/db.ts'
import {getAdminClient} from '../server/rag.ts'
import {saveCloudIdentity} from '../server/cloudIdentity.ts'
const apply=process.argv.includes('--apply')
const client=getAdminClient()
const check=await client.from('studyloop_account_links').select('auth_user_id').limit(0)
if(check.error)throw new Error('Install setup_cloud_storage.sql first.')
let eligible=0,migrated=0
for(let page=1;;page++){
  const {data,error}=await client.auth.admin.listUsers({page,perPage:100})
  if(error)throw error
  for(const auth of data.users){
    if(!auth.email_confirmed_at||!auth.email)continue
    const local=db.prepare('SELECT * FROM users WHERE supabase_user_id = ? OR email = ? LIMIT 1').get(auth.id,auth.email.toLowerCase()) as UserRow|undefined
    if(!local)continue
    if(local.supabase_user_id&&local.supabase_user_id!==auth.id)throw new Error('Conflicting account identity; migration stopped without overwriting it.')
    eligible++
    if(apply){
      await saveCloudIdentity(auth.id,local.id)
      const metadata={...auth.user_metadata}
      for(const [key,value] of Object.entries({education:local.education,university:local.university,program_year:local.program_year}))if(!metadata[key]&&value)metadata[key]=value
      if(!metadata.full_name&&!metadata.name)metadata.name=local.name
      const update=await client.auth.admin.updateUserById(auth.id,{user_metadata:metadata})
      if(update.error)throw update.error
      db.prepare('UPDATE users SET supabase_user_id = ? WHERE id = ?').run(auth.id,local.id)
      migrated++
    }
  }
  if(data.users.length<100)break
}
console.log(JSON.stringify({event:apply?'identity-migration':'identity-dry-run',eligible,migrated}))
