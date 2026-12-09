import { FormEvent, useEffect, useMemo, useRef, useState } from 'react' // Kursens material och chattar
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { CourseChats } from '../components/CourseChats'
import {cloudEnabled} from '../lib/cloudRuntime'
import { useStudyLoop } from '../study-loop-context'
import { useAuth } from '../auth-context'
import { EmptyState } from '../components/EmptyState'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { PdfBatchUploadModal } from '../components/PdfBatchUploadModal'
import { formatBytes, formatDate } from '../lib/format'
import { getPdf } from '../lib/storage'

type PdfPreview = { fileName: string; url?: string; loading: boolean; error?: string }

export function CourseDetail() { // Visar innehållet för vald kurs
  const { id } = useParams()
  const [searchParams,setSearchParams]=useSearchParams()
  const chatView=searchParams.get('view')==='chats'
  const { state, addLecture, deleteLecture, addFolder, moveLecture, deleteCourse, deletingCourseId, deletingLectureId } = useStudyLoop()
  const { user } = useAuth()
  const input = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[] | null>(null)
  const [error, setError] = useState('')
  const [folderName, setFolderName] = useState('')
  const [folderError, setFolderError] = useState('')
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null)
  const [pdfPreview, setPdfPreview] = useState<PdfPreview | null>(null)
  const previewRequestId = useRef(0)
  const course = state.courses.find((item) => item.id === id)
  const lectures = state.lectures.filter((lecture) => lecture.courseId === id && !lecture.notebookId)
  const folders = state.folders.filter((folder) => folder.courseId === id)
  const folderCounts = useMemo(() => new Map(folders.map((folder) => [folder.id, lectures.filter((lecture) => lecture.folderId === folder.id).length])), [folders, lectures])

  useEffect(() => {
    const url = pdfPreview?.url
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [pdfPreview?.url])

  useEffect(() => () => { previewRequestId.current += 1 }, [])

  if (!course) return <EmptyState title="Kursen hittades inte" text="Kontrollera länken eller skapa en ny kurs." action={<Link className="secondary" to="/courses">Till kurser</Link>} />
  const uploadSelected = async (file: File, analyzeVisual: boolean) => { // Laddar upp vald kursfil
    setBusy(true); setError('')
    try { await addLecture(course.id, selectedFolder, file, undefined, undefined, { analyzeVisual }) }
    catch (err) { const message = err instanceof Error ? err.message : 'Kunde inte läsa PDF-filen.'; setError(message); throw err }
    finally { setBusy(false) }
  }
  const createFolder = (event: FormEvent) => { // Skapar ny mapp
    event.preventDefault()
    const clean = folderName.trim()
    if (!clean) {
      setFolderError('Ange ett namn på mappen.')
      folderInputRef.current?.focus()
      return
    }
    setFolderError('')
    if (!addFolder(course.id, clean)) { setFolderError('Mappen kunde inte sparas. Försök igen.'); return }
    setFolderName('')
  }
  const confirmDelete = async () => { if (window.confirm(`Ta bort kursen ${course.name} och alla dess föreläsningar?`)) await deleteCourse(course.id) }
  const isDeletingCourse = deletingCourseId === course.id
  const visibleLectures = lectures.filter((lecture) => selectedFolder === null || lecture.folderId === selectedFolder)
  const newChatParams=new URLSearchParams({newCourse:course.id})
  if(selectedFolder)newChatParams.set('folder',selectedFolder)
  const newChatUrl=`/ai-center?${newChatParams}`

  const openPdfPreview = async (lecture: (typeof state.lectures)[number]) => {
    const requestId = ++previewRequestId.current
    const previewInfo = { fileName: lecture.fileName }
    setPdfPreview({ ...previewInfo, loading: true })
    if (!user) {
      setPdfPreview({ ...previewInfo, loading: false, error: 'Du behöver vara inloggad för att öppna PDF-filen.' })
      return
    }
    try {
      const file = await getPdf(user.id, lecture.id)
      if (requestId !== previewRequestId.current) return
      if (!file) {
        setPdfPreview({ ...previewInfo, loading: false, error: cloudEnabled?'PDF-filen kunde inte hämtas från ditt konto. Kontrollera synkroniseringen.':'PDF-filen finns inte längre i den här webbläsarens lagring. Ladda upp den igen för att visa den.' })
        return
      }
      setPdfPreview({ ...previewInfo, url: URL.createObjectURL(file), loading: false })
    } catch {
      if (requestId === previewRequestId.current) {
        setPdfPreview({ ...previewInfo, loading: false, error: 'PDF-filen kunde inte öppnas. Kontrollera anslutningen och försök igen.' })
      }
    }
  }

  const closePdfPreview = () => { // Stänger PDF-förhandsvisningen
    previewRequestId.current += 1
    setPdfPreview(null)
  }

  return <section>
    <div className="breadcrumb"><Link to="/courses">Kurser</Link><span aria-hidden="true">/</span><span>{course.name}</span></div>
    <div className="page-header split">
      <div><p className="eyebrow">KURS</p><h1>{course.name}</h1><p>{lectures.length} föreläsningar · {folders.length} mappar</p></div>
      <div className="action-row">
        <button className="btn-danger" onClick={() => void confirmDelete()} disabled={isDeletingCourse}>{isDeletingCourse ? 'Tar bort…' : 'Ta bort kurs'}</button>
        <button className="primary" onClick={() => input.current?.click()} disabled={busy}><Icon name="upload" size={16} /> {busy ? 'Bearbetar PDF…' : 'Ladda upp PDF'}</button>
      </div>
      <input ref={input} className="visually-hidden" type="file" accept="application/pdf" multiple aria-label="Välj PDF-filer att ladda upp" onChange={(e) => { const files = Array.from(e.target.files ?? []); if (files.length) setPendingUploadFiles(files); e.target.value = '' }} />
    </div>
    <nav className="course-view-tabs" aria-label="Kursinnehåll"><button type="button" aria-current={!chatView?'page':undefined} onClick={()=>setSearchParams({})}>Material</button><button type="button" aria-current={chatView?'page':undefined} onClick={()=>setSearchParams({view:'chats'})}>AI-chattar</button></nav>
    {chatView ? user && <CourseChats userId={user.id} courseId={course.id} lectures={state.lectures} newChatUrl={newChatUrl} /> : <>
    {lectures.length>0 && <div className="course-chat-entry"><span>Studera {selectedFolder ? 'den valda mappens material' : 'kursmaterialet'} med AI.</span><Link className="secondary" to={newChatUrl}>Börja chatta om materialet →</Link></div>}
    {error && <div className="error-banner" role="alert"><strong>Kunde inte ladda upp filen.</strong><span>{error}</span></div>}
    {pendingUploadFiles && <PdfBatchUploadModal files={pendingUploadFiles} onClose={() => setPendingUploadFiles(null)} onUpload={uploadSelected} />}
    <div className="info-banner"><strong>Så behandlas PDF:en</strong><span>{cloudEnabled ? 'Originalfilen sparas privat i ditt Supabase-konto.' : 'Originalfilen sparas i den här webbläsaren.'} Den extraherade texten skickas efter uppladdning till Supabase för AI-sökning och till embedding-tjänsten. När du ställer en fråga skickas relevanta textdelar till den valda AI-modellen.</span></div>
    <div className="course-toolbar">
      <div className="folder-tabs">
        <button className={selectedFolder === null ? 'folder-tab active' : 'folder-tab'} onClick={() => setSelectedFolder(null)}>Alla <span>{lectures.length}</span></button>
        {folders.map((folder) => <button className={selectedFolder === folder.id ? 'folder-tab active' : 'folder-tab'} key={folder.id} onClick={() => setSelectedFolder(folder.id)}>{folder.name} <span>{folderCounts.get(folder.id) ?? 0}</span></button>)}
      </div>
      <form className="folder-form" onSubmit={createFolder} noValidate>
        <input ref={folderInputRef} className="field-input" value={folderName} onChange={(e) => { setFolderName(e.target.value); if (folderError) setFolderError('') }} placeholder="Ny mapp" aria-label="Namn på ny mapp" required aria-invalid={folderError ? true : undefined} aria-describedby={folderError ? 'folder-name-error' : undefined} />
        <button className="secondary" type="submit">Skapa mapp</button>
      </form>
    </div>
    {folderError && <p className="field-error" id="folder-name-error">{folderError}</p>}
    {lectures.length === 0 ? <EmptyState title="Lägg till första föreläsningen" text={cloudEnabled ? "Välj en PDF från din dator. Originalet sparas privat i ditt Supabase-konto." : "Välj en PDF från din dator. Materialet sparas lokalt i webbläsaren."} action={<button className="secondary" onClick={() => input.current?.click()}>Välj PDF</button>} /> : <div className="lecture-list">{visibleLectures.map((lecture) => {
      const isDeletingLecture = deletingLectureId === lecture.id
      return <article className="lecture-card" key={lecture.id}>
        <div className="file-icon" aria-hidden="true"><Icon name="file" size={16} /></div>
        <div className="lecture-main">
          <h2>{lecture.title}</h2>
          <p>{lecture.fileName} · {lecture.pageCount} sidor · {formatBytes(lecture.fileSize)}</p>
          <div className="lecture-meta"><span>{lecture.concepts.length} viktiga punkter</span><span>Skapad {formatDate(lecture.createdAt)}</span></div>
        </div>
        <label className="move-control">Mapp
          <select value={lecture.folderId ?? ''} onChange={(e) => moveLecture(lecture.id, e.target.value || null)} aria-label={`Mapp för ${lecture.title}`}>
            <option value="">Ingen mapp</option>
            {folders.map((folder) => <option value={folder.id} key={folder.id}>{folder.name}</option>)}
          </select>
        </label>
        <button type="button" className="icon-btn" onClick={() => void openPdfPreview(lecture)} aria-label={`Visa PDF: ${lecture.fileName}`} title="Visa PDF"><Icon name="eye" size={17} /></button>
        <button className="btn-danger" onClick={() => { if (window.confirm('Ta bort föreläsningen?')) void deleteLecture(lecture.id) }} disabled={isDeletingLecture}>{isDeletingLecture ? 'Tar bort…' : 'Ta bort'}</button>
      </article>
    })}</div>}
    </>}
    {pdfPreview && <Modal title={pdfPreview.fileName} subtitle="Förhandsvisning av PDF från den här enheten." onClose={closePdfPreview} className="pdf-preview-modal">
      {pdfPreview.loading && <p className="pdf-preview-message" role="status">Öppnar PDF…</p>}
      {pdfPreview.error && <p className="pdf-preview-message field-error" role="alert">{pdfPreview.error}</p>}
      {pdfPreview.url && <>
        <iframe className="pdf-preview-frame" src={pdfPreview.url} title={pdfPreview.fileName} tabIndex={0} />
        <div className="pdf-preview-actions"><a href={pdfPreview.url} target="_blank" rel="noreferrer">Öppna PDF i en ny flik ↗</a></div>
      </>}
    </Modal>}
  </section>
}
