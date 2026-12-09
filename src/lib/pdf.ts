import * as pdfjsLib from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Concept } from '../types'
import {makeConcepts,isMathCandidate} from './concepts'
export {makeConcepts,isMathCandidate,isGarbageCandidate} from './concepts'

type MaybeAsyncIterableStream = { [Symbol.asyncIterator]?: () => AsyncIterator<unknown> }

// Stöd för äldre Safari och iOS.
// PDF.js behöver kunna läsa strömmen steg för steg.
if (typeof ReadableStream !== 'undefined') {
  const proto = ReadableStream.prototype as unknown as MaybeAsyncIterableStream
  if (!proto[Symbol.asyncIterator]) {
    proto[Symbol.asyncIterator] = async function* (this: ReadableStream) {
      const reader = this.getReader()
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) return
          yield value
        }
      } finally {
        reader.releaseLock()
      }
    }
  }
}

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl // Startar PDF.js-arbetaren

// Skydda tal och symboler i formler från sidnummerfiltret.
const MATHY_NEIGHBOR_MAX_LENGTH = 8

function isMathyToken(token: string): boolean { // Känner igen matematiska uttryck
  const t = token.trim()
  // Kontrollera bara korta tal och symboler, inte hela meningar.
  if (!t || t.length > MATHY_NEIGHBOR_MAX_LENGTH) return false
  return /^[\d.,]+$/.test(t) || isMathCandidate(t) || /^[×÷±·=+\-°]$/.test(t)
}

// PDF.js kan läsa sidnumret som ett eget textfragment var som helst på sidan.
// Behåll tal som ligger intill matematik.
export function stripPageNumberItems(items: string[], pageNo: number): string[] { // Tar bort sidnummer men behåller tal i formler
  const target = String(pageNo)
  const nearestNonBlank = (fromIndex: number, step: 1 | -1): string | null => {
    for (let i = fromIndex + step; i >= 0 && i < items.length; i += step) {
      const t = items[i].trim()
      if (t) return t
    }
    return null
  }
  return items.filter((item, index) => {
    if (item.trim() !== target) return true
    const prev = nearestNonBlank(index, -1)
    const next = nearestNonBlank(index, 1)
    const adjacentLooksMathy = (prev !== null && isMathyToken(prev)) || (next !== null && isMathyToken(next))
    return adjacentLooksMathy
  })
}

export type ExtractedPdf = { text: string; pageTexts: string[]; pages: number; concepts: Concept[] }

export type PdfVisualRenderer = {
  pageCount: number
  renderPage(pageNumber: number, maxEdge?: number): Promise<{ mimeType: 'image/jpeg'; imageBase64: string }>
  destroy(): Promise<void>
}

export async function openPdfVisualRenderer(file: File): Promise<PdfVisualRenderer> { // Gör PDF-sidor till bilder
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const pdf = await loadingTask.promise
  return {
    pageCount: pdf.numPages,
    async renderPage(pageNumber, maxEdge = 1_200) { // Ritar sidan och minskar bildstorleken vid behov
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) throw new Error('Ogiltigt sidnummer för PDF-bild.')
      const page = await pdf.getPage(pageNumber)
      const baseViewport = page.getViewport({ scale: 1 })
      let scale = Math.min(maxEdge > 1_200 ? 2.5 : 1.5, Math.min(maxEdge, 1_800) / Math.max(baseViewport.width, baseViewport.height))
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d', { alpha: false })
      if (!context) throw new Error('Webbläsaren kunde inte skapa en canvas för PDF-sidan.')
      try {
        for (let sizeAttempt = 0; sizeAttempt < 4; sizeAttempt += 1) {
          const viewport = page.getViewport({ scale })
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)
          await page.render({ canvas, canvasContext: context, viewport, background: '#ffffff' }).promise
          for (const quality of [0.78, 0.66, 0.54]) {
            const dataUrl = canvas.toDataURL('image/jpeg', quality)
            const imageBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
            if (imageBase64.length <= 780_000) return { mimeType: 'image/jpeg' as const, imageBase64 }
          }
          scale *= 0.8
        }
        throw new Error(`PDF-sida ${pageNumber} blev för stor för säker uppladdning till visionmodellen.`)
      } finally {
        canvas.width = 0
        canvas.height = 0
        page.cleanup()
      }
    },
    async destroy() { await loadingTask.destroy() },
  }
}

export async function extractPdf(file: File): Promise<ExtractedPdf> { // Läser text från varje PDF-sida
  const buffer = await file.arrayBuffer()
  const loadingTask = pdfjsLib.getDocument({ data: buffer })
  const pdf = await loadingTask.promise
  try {
    const chunks: string[] = []
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
      const page = await pdf.getPage(pageNo)
      const content = await page.getTextContent()
      const items = content.items.map((item) => ('str' in item ? item.str : ''))
      chunks.push(stripPageNumberItems(items, pageNo).join(' '))
    }
    const text = chunks.join('\n').trim()
    return { text, pageTexts: chunks, pages: pdf.numPages, concepts: makeConcepts(text) }
  } finally { await loadingTask.destroy() }
}
