/** Begränsar samtidiga jobb och låter avbrutna jobb lämna kön. */
export function createTaskPool(limit: number) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('Task concurrency must be a positive integer.')
  let active = 0
  const waiting: Array<() => void> = []
  return async function run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await new Promise<void>((resolve, reject) => {
      signal?.throwIfAborted()
      const start = () => {
        signal?.removeEventListener('abort', cancel)
        active += 1
        resolve()
      }
      const cancel = () => {
        const index = waiting.indexOf(start)
        if (index >= 0) waiting.splice(index, 1)
        reject(signal?.reason ?? new DOMException('Begäran avbröts.', 'AbortError'))
      }
      if (active < limit) start()
      else {
        waiting.push(start)
        signal?.addEventListener('abort', cancel, { once: true })
      }
    })
    try {
      signal?.throwIfAborted()
      return await task()
    } finally {
      active -= 1
      waiting.shift()?.()
    }
  }
}
