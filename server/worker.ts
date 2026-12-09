import { startRagIndexWorker } from './ragQueue.ts'
import {hardeningEnabled} from './hardening.ts'
import {getAdminClient} from './rag.ts'
if(process.env.NODE_ENV==='production'){ // Kontrollerar produktionskraven
  if(!hardeningEnabled||process.env.CLOUD_STORAGE_ENABLED!=='true')throw new Error('Produktionsworkern kräver verifierad molnhärdning.')
  const schema=await getAdminClient().rpc('studyloop_hardening_version')
  if(schema.error||schema.data!=='hardening-v1')throw new Error('Installera och verifiera setup_production_hardening.sql innan workern startas i produktion.')
}
console.log('StudyLoop dokumentarbetare startad. Kön används för text, bildanalys och embeddings.')
startRagIndexWorker() // Startar dokumentkön
