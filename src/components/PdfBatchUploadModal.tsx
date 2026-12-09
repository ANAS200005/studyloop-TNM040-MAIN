import { useRef, useState } from 'react' // Dialog för uppladdning av flera PDF-filer
import { Icon } from './Icon'
import { Modal } from './Modal'

type UploadResult = { status: 'pending' | 'uploading' | 'done' | 'error'; error?: string }

export function PdfBatchUploadModal({ // Visar valda filer före uppladdning
  files,
  title = 'Lägg till PDF-filer',
  subtitle = 'Välj vilka filer som innehåller visuellt material. Analysen görs en gång vid indexering.',
  onClose,
  onUpload,
}: {
  files: File[]
  title?: string
  subtitle?: string
  onClose: () => void
  onUpload: (file: File, analyzeVisual: boolean) => Promise<void>
}) {
  const [visualFiles, setVisualFiles] = useState<Set<number>>(() => new Set())
  const [results, setResults] = useState<UploadResult[]>(() => files.map(() => ({ status: 'pending' })))
  const [uploading, setUploading] = useState(false)
  const uploadInProgress = useRef(false)
  const finished = results.every((result) => result.status === 'done' || result.status === 'error')
  const uploadingIndex = results.findIndex((result) => result.status === 'uploading')

  const startUpload = async () => {
    if (uploadInProgress.current) return
    uploadInProgress.current = true
    setUploading(true)
    const retrying = results.some((result) => result.status === 'error')
    const indices = files.map((_, index) => index).filter((index) => retrying ? results[index].status === 'error' : results[index].status === 'pending')
    for (const index of indices) {
      setResults((current) => current.map((result, itemIndex) => itemIndex === index ? { status: 'uploading' } : result))
      try {
        await onUpload(files[index], visualFiles.has(index))
        setResults((current) => current.map((result, itemIndex) => itemIndex === index ? { status: 'done' } : result))
      } catch (error) {
        setResults((current) => current.map((result, itemIndex) => itemIndex === index
          ? { status: 'error', error: error instanceof Error ? error.message : 'Uppladdningen misslyckades.' }
          : result))
      }
    }
    setUploading(false)
    uploadInProgress.current = false
  }

  return <Modal title={title} subtitle={subtitle} onClose={uploading ? () => undefined : onClose}>
    <p className="pdf-batch-note">Alla {files.length} valda filer laddas upp. Kryssrutorna väljer bara vilka filer som behöver bildanalys.</p>
    <div className="pdf-batch-list">
      {files.map((file, index) => {
        const result = results[index]
        return <div className="pdf-batch-row" key={`${file.name}-${file.size}-${file.lastModified}-${index}`}>
          <span className="ai-pdf-icon" aria-hidden="true">PDF</span>
          <div className="pdf-batch-file"><strong title={file.name}>{file.name}</strong><small>{(file.size / (1024 * 1024)).toFixed(1)} MB</small>
            {result.status === 'uploading' && <small role="status">Läser och sparar…</small>}
            {result.status === 'done' && <small role="status">Uppladdad · AI-indexering startad</small>}
            {result.status === 'error' && <small className="field-error" role="alert">{result.error}</small>}
          </div>
          <label className="pdf-batch-visual"><input type="checkbox" checked={visualFiles.has(index)} disabled={uploading || result.status === 'done'} onChange={() => setVisualFiles((current) => {
            const next = new Set(current)
            if (next.has(index)) next.delete(index); else next.add(index)
            return next
          })} /><span>Innehåller bilder, diagram eller handskrift</span></label>
        </div>
      })}
    </div>
    <p className="pdf-batch-note">Bildanalys används bara för markerade filer och resultatet sparas. När filerna är uppladdade fortsätter AI-indexeringen i bakgrunden. Följ statusen i AI Centers källista.</p>
    <div className="modal-actions">
      {finished
        ? <button type="button" className="secondary" onClick={onClose}>Stäng</button>
        : <button type="button" className="secondary" onClick={onClose} disabled={uploading}>Avbryt</button>}
      {!finished && <button type="button" className="primary" onClick={() => void startUpload()} disabled={uploading || !files.length}>
        <Icon name="upload" size={16} /> {uploading ? `Laddar upp ${Math.max(1, uploadingIndex + 1)} av ${files.length}…` : `Ladda upp ${files.length} ${files.length === 1 ? 'fil' : 'filer'}`}
      </button>}
      {finished && results.some((result) => result.status === 'error') && <button type="button" className="primary" onClick={() => void startUpload()}>Försök igen</button>}
    </div>
  </Modal>
}
