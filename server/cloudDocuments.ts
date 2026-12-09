import { randomUUID, createHash } from 'node:crypto'
import { getAdminClient, RagError } from './rag.ts'
import { analyzeVisualPage } from './vision.ts'
import {reserveCloudUsage,reserveAiBudget,withAiSlot} from './cloudQuota.ts'
import {makeConcepts} from '../src/lib/concepts.ts'

export const VISUAL_VERSION='visual-v2'
export function visualCacheVersion() {return `${VISUAL_VERSION}:${process.env.RAG_VISION_PROVIDER??'anthropic'}:${process.env.RAG_VISION_MODEL??process.env.ANTHROPIC_MODEL??''}:${process.env.RAG_VISION_FALLBACK_PROVIDER??''}:${process.env.RAG_VISION_FALLBACK_MODEL??''}`}

export async function storedDocumentJob(authOwner: string, sourceId: string, analyzeVisual: boolean) { // Förbereder jobb för sparad PDF
  if(!/^[0-9a-f-]{36}$/i.test(authOwner)||!/^[a-z0-9_-]{1,160}$/i.test(sourceId))throw new RagError(400,'Ogiltig dokumentidentitet.')
  const client = getAdminClient()
  const result = await client.from('studyloop_records').select('kind,payload,deleted').eq('owner_id',authOwner).eq('id',sourceId).in('kind',['documents','lectures'])
  if (result.error) throw new RagError(503,'Kunde inte läsa dokumentmetadata i molnet.')
  const doc = result.data?.find((row)=>row.kind==='documents' && !row.deleted)
  const lecture = result.data?.find((row)=>row.kind==='lectures' && !row.deleted)
  if (!doc || !lecture) throw new RagError(409,'Dokumentet är inte färdigsynkroniserat. Försök igen när molnsparningen är klar.')
  const path = String(doc.payload.path)
  if (!new RegExp(`^${authOwner}/${sourceId}/[0-9a-f]{64}\\.pdf$`,'i').test(path)) throw new RagError(403,'Dokumentets sökväg tillhör inte kontot.')
  return {sourceId,authOwner,storedPath:path,courseId:lecture.payload.courseId,title:lecture.payload.title,fileName:lecture.payload.fileName,analyzeVisual:analyzeVisual || lecture.payload.visualAnalysis === true}
}

/** Original bytes stay in private Storage. Text, OCR and embeddings are prepared by queue workers. */
export async function prepareStoredDocument(raw: Record<string,unknown>,signal?:AbortSignal,assertCurrent?:()=>Promise<void>) { // Läser dokumentet inför indexering
  await assertCurrent?.()
  const authOwner = String(raw.authOwner)
  const sourceId = String(raw.sourceId)
  const verified = await storedDocumentJob(authOwner,sourceId,raw.analyzeVisual === true)
  const client = getAdminClient()
  const download = await client.storage.from('studyloop-documents').download(verified.storedPath) // Hämtar originalet från privat lagring
  if (download.error || !download.data) throw new Error('Originalfilen kunde inte hämtas från privat lagring.')
  if (download.data.size > 25*1024*1024) throw new Error('Dokumentet överskrider 25 MB.')
  const bytes=new Uint8Array(await download.data.arrayBuffer())
  if(createHash('sha256').update(bytes).digest('hex')!==verified.storedPath.split('/').at(-1)?.slice(0,-4))throw new Error('Originalfilens kontrollsumma stämmer inte. Avbryter bearbetningen.')
  const {getDocument} = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({data:bytes})
  const pdf = await task.promise.catch(async(error)=>{await task.destroy().catch(()=>{});throw error})
  const pages: Array<{pageNumber:number;text:string}> = []
  let characters = 0
  try {
    if (pdf.numPages > 400) throw new Error('Dokumentet har fler än 400 sidor.')
    for (let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++) { // Bearbetar en sida i taget
      signal?.throwIfAborted()
      await assertCurrent?.()
      const page = await pdf.getPage(pageNumber)
      const content = await page.getTextContent()
      let text = content.items.map((item)=>'str' in item ? item.str : '').join(' ')
      const scanned=text.trim().length<30
      if (verified.analyzeVisual || scanned) { // Läser bilder för valda eller textfattiga sidor
        const cacheVersion=visualCacheVersion()+(scanned?':ocr-v1':'')
        const cacheId = `${sourceId}/${pageNumber}`
        const cache = await client.from('studyloop_records').select('payload').eq('owner_id',authOwner).eq('kind','visualCache').eq('id',cacheId).maybeSingle()
        const acceptedVersions=scanned?[cacheVersion,`${visualCacheVersion()}:ocr-v2:handwriting-v1`]:[cacheVersion]
        let description = cache.data?.payload?.path === verified.storedPath && acceptedVersions.includes(cache.data.payload.version) ? String(cache.data.payload.description) : ''
        if (!description) { // Anropar visionmodellen om giltig cache saknas
          await reserveCloudUsage(authOwner,'vision-pages',200,86400)
          await reserveAiBudget(authOwner,30000)
          const {createCanvas} = await import('@napi-rs/canvas')
          const viewport = page.getViewport({scale:Math.min(1.8,1600/Math.max(page.getViewport({scale:1}).width,page.getViewport({scale:1}).height))})
          const canvas = createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
          await page.render({canvas:canvas as never,canvasContext:canvas.getContext('2d') as never,viewport}).promise
          const imageBase64 = (await canvas.encode('jpeg',72)).toString('base64')
          signal?.throwIfAborted();await assertCurrent?.()
          description = (await withAiSlot(authOwner,()=>analyzeVisualPage({pageNumber,mimeType:'image/jpeg',imageBase64,extractedText:text,...(scanned?{mode:'transcription' as const}:{})},signal))).description
          await storedDocumentJob(authOwner,sourceId,false)
          const cached = await client.from('studyloop_records').upsert({owner_id:authOwner,kind:'visualCache',id:cacheId,payload:{path:verified.storedPath,description,version:cacheVersion},revision:1,deleted:false,last_operation:randomUUID(),updated_at:new Date().toISOString()},{onConflict:'owner_id,kind,id'})
          if (cached.error) throw new Error('Bildanalysen kunde inte sparas permanent.')
        }
        text += `\n\n[Visuell sidanalys]\n${description}`
      }
      characters += text.length
      if (characters > 120000) throw new Error('Dokumentets text överskrider 120 000 tecken. Dela upp det i mindre PDF-filer.')
      pages.push({pageNumber,text})
      page.cleanup()
    }
    // Optimistic metadata update: do not overwrite an edit made while the worker was running.
    for (let attempt=0;attempt<3;attempt++) {
      const current = await client.from('studyloop_records').select('payload,revision,deleted').eq('owner_id',authOwner).eq('kind','lectures').eq('id',sourceId).single()
      if (current.error || current.data.deleted) throw new Error('Dokumentet har raderats eller är inte tillgängligt.')
      const text=pages.map((page)=>page.text).join('\n')
      const oldConcepts=current.data.payload.concepts
      const concepts=Array.isArray(oldConcepts)&&oldConcepts.length?oldConcepts:makeConcepts(text)
      const update = await client.from('studyloop_records').update({payload:{...current.data.payload,pageCount:pdf.numPages,extractedText:text,concepts},revision:current.data.revision+1,last_operation:randomUUID(),updated_at:new Date().toISOString()})
        .eq('owner_id',authOwner).eq('kind','lectures').eq('id',sourceId).eq('revision',current.data.revision).select('id')
      if (update.error) throw new Error('Dokumentmetadata kunde inte sparas.')
      if (update.data.length) break
      if (attempt===2) throw new Error('Dokumentmetadata ändrades samtidigt. Jobbet försöker igen.')
    }
    return {...verified,pages}
  } finally {await task.destroy()}
}

/** Läs originalfilen på servern; lita inte på klientens avläsning. */
export async function readStoredExercise(authOwner:string,sourceId:string,pageNumber:number,signal?:AbortSignal) { // Läser uppgiften från originalfilen
  const verified=await storedDocumentJob(authOwner,sourceId,false)
  const client=getAdminClient(),id=`${sourceId}/exercise:${pageNumber}`,version=visualCacheVersion()
  const cache=await client.from('studyloop_records').select('payload').eq('owner_id',authOwner).eq('kind','visualCache').eq('id',id).maybeSingle()
  if(cache.error)throw new RagError(503,'Sidans cache kunde inte kontrolleras.')
  if(cache.data?.payload.path===verified.storedPath && [version,`${version}:handwriting-v1`].includes(cache.data.payload.version))return {description:String(cache.data.payload.description)}
  const download=await client.storage.from('studyloop-documents').download(verified.storedPath)
  if(download.error || !download.data)throw new RagError(503,'Originalet kunde inte hämtas.')
  const bytes=new Uint8Array(await download.data.arrayBuffer())
  if(bytes.length>25*1024*1024 || createHash('sha256').update(bytes).digest('hex')!==verified.storedPath.split('/').at(-1)?.slice(0,-4))throw new RagError(400,'Originalets kontrollsumma stämmer inte.')
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task=getDocument({data:bytes})
  try {
    const pdf=await task.promise
    if(!Number.isInteger(pageNumber)||pageNumber<1||pageNumber>pdf.numPages)throw new RagError(400,'Ogiltigt sidnummer.')
    await reserveCloudUsage(authOwner,'vision-pages',200,86400);await reserveAiBudget(authOwner,30000)
    const page=await pdf.getPage(pageNumber),{createCanvas}=await import('@napi-rs/canvas')
    const base=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(2.5,1800/Math.max(base.width,base.height))})
    const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
    await page.render({canvas:canvas as never,canvasContext:canvas.getContext('2d') as never,viewport}).promise
    const imageBase64=(await canvas.encode('jpeg',75)).toString('base64')
    const description=(await withAiSlot(authOwner,()=>analyzeVisualPage({pageNumber,mimeType:'image/jpeg',imageBase64,extractedText:'',mode:'exercise'},signal))).description
    await storedDocumentJob(authOwner,sourceId,false)
    const saved=await client.from('studyloop_records').upsert({owner_id:authOwner,kind:'visualCache',id,payload:{path:verified.storedPath,description,version},revision:1,deleted:false,last_operation:randomUUID(),updated_at:new Date().toISOString()})
    if(saved.error)throw new RagError(503,'Sidavläsningen kunde inte sparas.')
    return {description}
  }finally{await task.destroy()}
}
