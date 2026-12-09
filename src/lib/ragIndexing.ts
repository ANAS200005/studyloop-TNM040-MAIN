export type IndexStatus = { status: string; error: string | null; blocked?: boolean }

/** Återanvänder befintligt indexeringsjobb istället för att läsa PDF-filen igen. */
export async function waitForRagIndex(
  initial: IndexStatus,
  readStatus: () => Promise<IndexStatus>,
  onProgress: (message: string) => void,
  timeoutMs = 10 * 60 * 1000,
  signal?:AbortSignal,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  let current = initial
  while (current.status !== 'ready') {
    signal?.throwIfAborted()
    if (current.blocked || current.status === 'failed') throw new Error(current.error ?? 'Indexeringen misslyckades. Försök indexera om källan.')
    if (current.status === 'missing') return false
    if (Date.now() >= deadline) throw new Error('Indexeringen är inte klar ännu. Försök igen senare; du behöver inte ladda upp PDF-filen igen.')
    onProgress(current.status === 'processing' ? 'Skapar sökindex…' : 'Väntar i indexeringskön…')
    await new Promise<void>((resolve,reject) => {
      const abort=()=>{clearTimeout(timer);reject(new DOMException('Indexeringen avbröts.','AbortError'))}
      const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve()},1500)
      signal?.addEventListener('abort',abort,{once:true})
      if(signal?.aborted)abort()
    })
    current = await readStatus()
  }
  return true
}
