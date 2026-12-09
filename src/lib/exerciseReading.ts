import { containsExercise, exerciseNumber, namedExerciseSources } from './exerciseReference' // Kopplar uppgift till rätt dokumentsida
import { extractPdf, openPdfVisualRenderer } from './pdf'
import { analyzeRagVisualPage, getRagVisionConfig, type RagPageReading } from './rag'
import { getPdf, getPdfVisualIndex, savePdfVisualIndex, type PdfVisualIndex } from './storage'
import type { Lecture } from '../types'
import {cloudEnabled} from './cloudRuntime'

export class ExerciseAmbiguityError extends Error {}

/** Analyze only an unambiguous requested exercise page; reuse its transcription. */
export async function readExercisePage(userId: string, token: string, question: string, lectures: Lecture[], signal: AbortSignal): Promise<RagPageReading[]> {
  const number = exerciseNumber(question)
  if (number === null || !lectures.length) return []
  const named = namedExerciseSources(question, lectures)
  const candidates = named.length ? named : lectures
  const matches: Array<{ lecture: Lecture; file: File; pageNumber: number; text: string; pageCount: number }> = []
  const requestedPage = question.match(/\b(?:sida(?:n)?|page)\s+(\d{1,3})\b/i)
  // A single-page source has no page ambiguity. Let the server validate its original
  // and reuse its authoritative transcription without downloading/parsing it here.
  if(cloudEnabled && candidates.length===1 && candidates[0].pageCount===1 && (!requestedPage || Number(requestedPage[1])===1)){
    signal.throwIfAborted()
    const result=await analyzeRagVisualPage(token,{sourceId:candidates[0].id,pageNumber:1,mode:'exercise'},signal)
    return [{sourceId:candidates[0].id,pageNumber:1,text:result.description}]
  }
  for (const lecture of candidates) {
    signal.throwIfAborted()
    const file = await getPdf(userId, lecture.id)
    if (!file) continue
    const extracted = await extractPdf(file).catch((error) => { signal.throwIfAborted(); console.warn('Kunde inte läsa lokal PDF för sidanalys:', error instanceof Error ? error.message : 'Okänt fel'); return null })
    if (!extracted) continue
    signal.throwIfAborted()
    const visual = await getPdfVisualIndex(userId, lecture.id)
    const visualMatches = visual?.fileName === file.name && visual.fileSize === file.size && visual.lastModified === file.lastModified && visual.pageCount === extracted.pages
    extracted.pageTexts.forEach((text, index) => {
      const pageText = [text, visualMatches ? visual.pages[index + 1]?.description : '', visualMatches ? visual.exercisePages?.[index + 1]?.description : ''].filter(Boolean).join('\n')
      if (requestedPage ? index + 1 === Number(requestedPage[1]) : containsExercise(pageText, number)) {
        matches.push({ lecture, file, pageNumber: index + 1, text, pageCount: extracted.pages })
      }
    })
    if (matches.length > 1) break
  }
  if (matches.length > 1) {
    const files=[...new Set(matches.map((match)=>match.lecture.id))]
    if(files.length===1)throw new ExerciseAmbiguityError(`Jag hittade flera möjliga sidor för uppgift ${number} i den markerade filen ”${matches[0].lecture.fileName}”. Ange PDF-sidnumret så väljer jag rätt uppgift.`)
    throw new ExerciseAmbiguityError(`Uppgift ${number} finns i flera markerade filer. Markera bara den fil du menar eller skriv filnamn och PDF-sidnummer.`)
  }
  if (!matches.length) return []
  const match = matches[0]
  if(cloudEnabled){
    const result=await analyzeRagVisualPage(token,{sourceId:match.lecture.id,pageNumber:match.pageNumber,mode:'exercise'},signal)
    return [{sourceId:match.lecture.id,pageNumber:match.pageNumber,text:result.description}]
  }
  const cached = await getPdfVisualIndex(userId, match.lecture.id)
  const cacheMatches = cached?.fileName === match.file.name && cached.fileSize === match.file.size && cached.lastModified === match.file.lastModified && cached.pageCount === match.pageCount
  const reading = cacheMatches ? cached.exercisePages?.[match.pageNumber] : undefined
  if (reading?.version === 1) return [{ sourceId: match.lecture.id, pageNumber: match.pageNumber, text: reading.description }]
  const config = await getRagVisionConfig(token, signal)
  if (!config.enabled) return []
  const renderer = await openPdfVisualRenderer(match.file)
  try {
    signal.throwIfAborted()
    const image = await renderer.renderPage(match.pageNumber, 1_800)
    const result = await analyzeRagVisualPage(token, { ...image, pageNumber: match.pageNumber, extractedText: match.text, mode: 'exercise' }, signal)
    signal.throwIfAborted()
    const index: PdfVisualIndex = cacheMatches ? cached : { fileName: match.file.name, fileSize: match.file.size, lastModified: match.file.lastModified, pageCount: match.pageCount, pages: {} }
    index.exercisePages = { ...index.exercisePages, [match.pageNumber]: { ...result, version: 1 } }
    await savePdfVisualIndex(userId, match.lecture.id, index)
    return [{ sourceId: match.lecture.id, pageNumber: match.pageNumber, text: result.description }]
  } finally { await renderer.destroy() }
}
