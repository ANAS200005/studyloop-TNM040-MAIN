export class RagRateLimitError extends Error {
  readonly status = 429
  constructor(message: string, readonly retryAfterMs?: number) { super(message); this.name = 'RagRateLimitError' }
}

export function parseRetryAfter(value: string | null, bodySeconds?: unknown, now = Date.now()): number | undefined { // Hanterar återförsök vid RAG-anrop
  if (value?.trim()) {
    const seconds = Number(value)
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000
    const date = Date.parse(value)
    if (Number.isFinite(date)) return Math.max(0, date - now)
  }
  return typeof bodySeconds === 'number' && Number.isFinite(bodySeconds) && bodySeconds >= 0 ? bodySeconds * 1000 : undefined
}

export type RagRetryOptions = { signal?: AbortSignal; onWait?: (milliseconds: number) => void; maxRetries?: number; maxWaitMs?: number }

function wait(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const cancel = () => { clearTimeout(timer); reject(signal?.reason ?? new DOMException('Begäran avbröts.', 'AbortError')) }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve() }, milliseconds)
    signal?.addEventListener('abort', cancel, { once: true })
  })
}

/** Only retry explicit 429 responses: a failed connection may already have accepted a POST. */
export async function retryRagRateLimit<T>(operation: () => Promise<T>, options: RagRetryOptions = {}): Promise<T> {
  const maxRetries = options.maxRetries ?? 4
  const maxWait = options.maxWaitMs ?? 90_000
  let waited = 0
  for (let attempt = 0; ; attempt += 1) {
    options.signal?.throwIfAborted()
    try { return await operation() }
    catch (error) {
      if (!(error instanceof RagRateLimitError)) throw error
      options.signal?.throwIfAborted()
      const delay = Math.max(500, error.retryAfterMs ?? Math.min(2000 * 2 ** attempt, 20_000))
      if (attempt >= maxRetries || waited + delay > maxWait) {
        const minutes = Math.max(1, Math.ceil(delay / 60_000))
        const when = error.retryAfterMs === undefined ? 'senare' : `om cirka ${minutes} ${minutes === 1 ? 'minut' : 'minuter'}`
        throw new RagRateLimitError(`Anropsgränsen är nådd. Återuppta indexeringen ${when}. PDF-filen är redan sparad och behöver inte laddas upp igen.`, error.retryAfterMs)
      }
      options.onWait?.(delay)
      await wait(delay, options.signal)
      waited += delay
      options.onWait?.(0)
    }
  }
}
