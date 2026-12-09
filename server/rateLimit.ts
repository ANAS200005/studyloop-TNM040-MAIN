// Begränsar anrop inom ett fast tidsfönster i en serverprocess.
// Flera serverprocesser kräver en gemensam begränsning, exempelvis i databasen.

interface Bucket { count: number; resetAt: number }
const buckets = new Map<string, Bucket>()

// Nyckeln kombinerar anroparen och API-rutten så att gränserna hålls isär.
export function consumeRateLimit(key: string, max: number, windowMs: number): { limited: boolean; retryAfterSeconds: number } { // Räknar anrop inom tidsgränsen
  const now = Date.now()
  const bucket = buckets.get(key)
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return { limited: false, retryAfterSeconds: 0 }
  }
  if (bucket.count < max) {
    bucket.count += 1
    return { limited: false, retryAfterSeconds: 0 }
  }
  return { limited: true, retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) }
}

export function isRateLimited(key: string, max: number, windowMs: number): boolean { // Kontrollerar anropsgränsen
  return consumeRateLimit(key, max, windowMs).limited
}

// Tillåter uppladdningsbatcher på upp till 50 filer inom kontots gräns.
export const RAG_INDEX_LIMIT = { max: 120, windowMs: 60 * 60 * 1000 }
export const RAG_INDEX_BURST_LIMIT = { max: 60, windowMs: 60 * 1000 }

// Tar regelbundet bort utgångna poster från minnet.
setInterval(() => {
  const now = Date.now()
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key)
}, 10 * 60 * 1000).unref()
