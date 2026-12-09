import { parseRetryAfter, RagRateLimitError, retryRagRateLimit, type RagRetryOptions } from './ragRetry' // Klientens anrop för RAG och bildanalys
import { readEventStream } from './eventStream'
import { apiAccessToken } from './apiIdentity'
const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000'

export interface RagCitation {
  id: string
  sourceId: string
  fileName: string
  title: string
  pageNumber: number
  excerpt: string
}

export interface RagAnswer {
  truncated?:boolean
  answer: string
  citations: RagCitation[]
  provider: string
  model: string
  retrievedCount: number
  latencyMs: number
  firstTokenMs?: number
  inputTokens?: number
  outputTokens?: number
}

export interface RagConversationTurn {
  role: 'user' | 'assistant'
  content: string
  citations?: Array<{ id: string; sourceId: string; fileName: string; pageNumber: number }>
}

export interface RagVisionConfig {
  enabled: boolean
  provider: string | null
  model: string | null
  fallbackProvider: string | null
  fallbackModel: string | null
}

async function request<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
  token = await apiAccessToken(token)
  let response: Response
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    })
  } catch {
    if (options.signal?.aborted) throw new DOMException('Begäran avbröts.', 'AbortError')
    throw new Error('Kunde inte nå StudyLoop-servern. Kontrollera att den körs.')
  }
  const body = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok) {
    if (response.status === 429) throw new RagRateLimitError(typeof body.error === 'string' ? body.error : 'Tillfällig anropsgräns.', parseRetryAfter(response.headers.get('Retry-After'), body.retryAfterSeconds))
    throw new Error(typeof body.error === 'string' ? body.error : 'RAG-förfrågan misslyckades.')
  }
  return body as T
}

export function indexRagSource(token: string, input: {
  sourceId: string
  courseId: string
  title: string
  fileName: string
  pages: Array<{ pageNumber: number; text: string }>
}, retryOptions: RagRetryOptions = {}) {
  // Let an accepted enqueue finish even if the caller cancels while the POST is in flight.
  return retryRagRateLimit(() => request<{ queued: boolean; status: 'queued' | 'processing' | 'ready' }>(
    '/api/rag/documents/index', token, { method: 'POST', body: JSON.stringify(input) },
  ), retryOptions)
}

export function getRagVisionConfig(token: string, signal?: AbortSignal) {
  return request<RagVisionConfig>('/api/rag/visual/config', token, { signal })
}

export function processCloudDocument(token: string, sourceId: string, analyzeVisual: boolean, signal?: AbortSignal) {
  return request<{queued:boolean;status:'queued'|'processing'|'ready'}>('/api/documents/process',token,{method:'POST',body:JSON.stringify({sourceId,analyzeVisual}),signal})
}

export function analyzeRagVisualPage(token: string, input: {
  pageNumber: number
  sourceId?: string
  mimeType?: 'image/jpeg'
  imageBase64?: string
  extractedText?: string
  mode?: 'exercise'
}, signal?: AbortSignal, onWait?: (milliseconds: number) => void) {
  const interactive=input.mode==='exercise'
  const requestSignal=interactive?AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(30000)]):signal
  return retryRagRateLimit(() => request<{ description: string; provider: string; model: string }>('/api/rag/visual/analyze', token, {
    method: 'POST', body: JSON.stringify(input), signal:requestSignal,
  }), { signal:requestSignal, onWait,...(interactive?{maxRetries:0,maxWaitMs:0}:{}) })
}

export function getRagSourceStatus(token: string, sourceId: string) {
  return request<{ status: 'queued' | 'processing' | 'ready' | 'failed' | 'missing'; error: string | null; blocked?: boolean }>(
    `/api/rag/documents/${encodeURIComponent(sourceId)}/status`, token,
    { signal: AbortSignal.timeout(15_000) },
  )
}

export type RagPageReading = { sourceId: string; pageNumber: number; text: string }

export async function askRag(token: string, question: string, sourceIds: string[], signal?: AbortSignal, history: RagConversationTurn[] = [], onUpdate?: (update: Pick<RagAnswer, 'answer' | 'citations'>) => void, pageReadings: RagPageReading[] = [],studioTool?:string,continuation=false,studioOptions?:import('./studio').StudioOptions) {
  token = await apiAccessToken(token)
  if (!onUpdate) return request<RagAnswer>('/api/rag/chat', token, {
    method: 'POST',
    body: JSON.stringify({ question, sourceIds, history, pageReadings,studioTool,continuation,studioOptions }),
    signal,
  })
  const response = await fetch(`${API_URL}/api/rag/chat`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, sourceIds, history, pageReadings,studioTool,continuation,studioOptions, stream: true }), signal,
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || 'Kunde inte starta AI-svaret.')
  }
  if (!response.body) throw new Error('AI-svaret saknar innehåll.')
  let result: RagAnswer | undefined
  await readEventStream(response.body, (data) => {
    const event = JSON.parse(data)
    if (event.type === 'error') throw new Error(event.error)
    if (event.type === 'update') onUpdate(event)
    if (event.type === 'done') result = event as RagAnswer
  }, signal)
  if (!result) throw new Error('Anslutningen avbröts innan svaret var färdigt.')
  return result
}

export function deleteRagSource(token: string, sourceId: string) {
  return request<{ deleted: boolean }>(`/api/rag/documents/${encodeURIComponent(sourceId)}`, token, {
    method: 'DELETE', signal: AbortSignal.timeout(30_000),
  })
}
