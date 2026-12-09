import { cloudEnabled } from '../lib/cloudRuntime'
import { useRef, useState, type DragEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useStudyLoop } from '../study-loop-context'
import { useAuth } from '../auth-context'
import { EmptyState } from '../components/EmptyState'
import { CourseCard } from '../components/CourseCard'
import { CreateCourseModal } from '../components/CreateCourseModal'
import { Modal } from '../components/Modal'
import { PdfBatchUploadModal } from '../components/PdfBatchUploadModal'
import { Icon } from '../components/Icon'
import { formatDate } from '../lib/format'

function greeting(): string { // Väljer hälsning efter tid
  const hour = new Date().getHours()
  if (hour >= 5 && hour < 10) return 'God morgon'
  if (hour >= 18 || hour < 5) return 'God kväll'
  return 'Hej'
}

export function Dashboard() { // Visar sammanfattning av studierna
  const { state, addLecture } = useStudyLoop()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [showCreateCourse, setShowCreateCourse] = useState(false)
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null)
  const [courseConfirmed, setCourseConfirmed] = useState(false)
  const [pickCourseId, setPickCourseId] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const libraryLectures = state.lectures.filter((lecture) => !lecture.notebookId)

  const minutesToday = state.studySessions.filter((session) => new Date(session.createdAt).toDateString() === new Date().toDateString()).reduce((sum, session) => sum + session.minutes, 0)
  const goalPercent = state.dailyGoalMinutes > 0 ? Math.min(100, Math.round((minutesToday / state.dailyGoalMinutes) * 100)) : 0
  const recent = [...libraryLectures].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4)
  const dateLabel = new Intl.DateTimeFormat('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())

  const courseStats = (courseId: string) => { // Beräknar kursens studiestatistik
    const lectures = libraryLectures.filter((lecture) => lecture.courseId === courseId)
    const folders = state.folders.filter((folder) => folder.courseId === courseId)
    const courseConcepts = lectures.flatMap((lecture) => lecture.concepts)
    const masteredPercent = courseConcepts.length ? Math.round((courseConcepts.filter((c) => c.status === 'mastered').length / courseConcepts.length) * 100) : 0
    return { lectureCount: lectures.length, folderCount: folders.length, masteredPercent }
  }

  const startStudying = () => navigate(state.courses.length > 0 ? '/ai-center' : '/courses')

  const onFilesChosen = (files: File[]) => { // Tar emot valda filer
    if (!files.length) return
    if (state.courses.length === 0) { setShowCreateCourse(true); return }
    setPendingFiles(files)
    setCourseConfirmed(state.courses.length === 1)
    setPickCourseId(state.courses[0].id)
  }

  const uploadSelected = async (file: File, analyzeVisual: boolean) => { // Laddar upp vald fil
    setUploading(true); setUploadError('')
    try {
      await addLecture(pickCourseId, null, file, undefined, undefined, { analyzeVisual })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Kunde inte l\u00e4sa PDF-filen.'
      setUploadError(message)
      throw err
    } finally {
      setUploading(false)
    }
  }
  // Real drag-and-drop for the drop-zone, routed through the same
  // onFileChosen/upload pipeline the "Välj filer" button uses — no
  // duplicated validation or extraction logic. preventDefault on every
  // drag/drop phase stops the browser from navigating to the dropped file.
  const onDropZoneDragEnter = (event: DragEvent<HTMLDivElement>) => { // Markerar filens släppområde
    event.preventDefault()
    dragDepth.current += 1
    if (!uploading) setDragActive(true)
  }
  const onDropZoneDragOver = (event: DragEvent<HTMLDivElement>) => { // Tillåter att filer släpps
    event.preventDefault()
  }
  const onDropZoneDragLeave = (event: DragEvent<HTMLDivElement>) => { // Tar bort markeringen
    event.preventDefault()
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragActive(false)
  }
  const onDropZoneDrop = (event: DragEvent<HTMLDivElement>) => { // Tar emot släppta filer
    event.preventDefault()
    dragDepth.current = 0
    setDragActive(false)
    if (uploading) return
    const files = Array.from(event.dataTransfer.files ?? [])
    if (!files.length) return
    if (files.some((file) => file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
      setUploadError('Endast PDF-filer kan laddas upp.')
      return
    }
    onFilesChosen(files)
  }
  // Safety net: a file dropped anywhere else on the page (outside the
  // drop-zone) must not make the browser navigate away from the app.
  const preventStrayDrop = (event: DragEvent<HTMLElement>) => event.preventDefault()

  return <section onDragOver={preventStrayDrop} onDrop={preventStrayDrop}>
    <div className="hero">
      <div>
        <p className="eyebrow">{dateLabel.toUpperCase()}</p>
        <h1>{greeting()}{user ? `, ${user.name.split(/\s+/)[0]}` : ''}.</h1>
        <p className="hero-copy">Vad vill du plugga idag?</p>
      </div>
      {state.courses.length > 0 && <div className="hero-actions">
        <button type="button" className="primary" onClick={startStudying}><Icon name="sparkle" size={16} /> Starta plugget <span aria-hidden="true">→</span></button>
      </div>}
    </div>

    {(state.courses.length > 0 || minutesToday > 0) && <div className="goal-banner">
      <div className="goal-dial"><span>{minutesToday}</span><small>min</small></div>
      <div className="goal-copy">
        <span>Dagens mål</span>
        <strong>{goalPercent >= 100 ? 'Dagens mål är klart!' : minutesToday > 0 ? 'Bra start — fortsätt så!' : 'Starta ett fokuspass för att komma igång.'}</strong>
        <small>{minutesToday} min av {Math.round(state.dailyGoalMinutes / 60 * 10) / 10} h studerade</small>
      </div>
      <div className="goal-track"><span style={{ width: `${goalPercent}%` }} /></div>
      <div className="goal-percent">{goalPercent}%</div>
    </div>}

    {(state.courses.length > 0 || state.studySessions.length > 0) && <div className="stats-grid">
      <div className="stat"><span>Kurser</span><strong>{state.courses.length}</strong></div>
      <div className="stat"><span>Kursmaterial</span><strong>{libraryLectures.length}</strong></div>
      <div className="stat"><span>Studerat idag</span><strong>{minutesToday} min</strong></div>
    </div>}

    {state.courses.length > 0 && <div className="content-head">
      <div className="title-small">Mina kurser <span>{state.courses.length}</span></div>
      {state.courses.length > 0 && <Link className="text-action" to="/courses">Visa alla →</Link>}
    </div>}
    {state.courses.length === 0 ? <EmptyState title="Inga kurser ännu" text="Skapa din första kurs och ladda sedan upp en föreläsnings-PDF." action={<button type="button" className="primary" onClick={() => setShowCreateCourse(true)}>Skapa kurs</button>} /> : <>
      <div className="course-grid">
        {state.courses.slice(0, 5).map((course, index) => (
          <CourseCard key={course.id} course={course} accent={index % 2 === 0 ? 'blue' : 'purple'} {...courseStats(course.id)} />
        ))}
        <button type="button" className="add-course" onClick={() => setShowCreateCourse(true)}>
          <span><Icon name="plus" size={16} /></span>
          <strong>Lägg till kurs</strong>
          <small>Skapa en ny kursyta</small>
        </button>
      </div>

      <div
        className={dragActive ? 'drop-zone drag-active' : 'drop-zone'}
        onDragEnter={onDropZoneDragEnter}
        onDragOver={onDropZoneDragOver}
        onDragLeave={onDropZoneDragLeave}
        onDrop={onDropZoneDrop}
      >
        <span className="icon-wrap" aria-hidden="true"><Icon name="upload" size={18} /></span>
        <div><strong>{dragActive ? 'Släpp för att ladda upp' : 'Släpp dina PDF-filer här'}</strong><small>eller välj filer från datorn</small></div>
        <button type="button" className="secondary" onClick={() => fileInput.current?.click()} disabled={uploading}>{uploading ? 'Bearbetar…' : 'Välj filer'}</button>
        <input ref={fileInput} className="visually-hidden" type="file" accept="application/pdf" multiple aria-label="Välj PDF-filer att ladda upp" onChange={(e) => { const files = Array.from(e.target.files ?? []); if (files.length) onFilesChosen(files); e.target.value = '' }} />
      </div>
      <div className="info-banner"><strong>PDF och AI-sökning</strong><span>{cloudEnabled ? 'Originalfilen sparas privat i ditt Supabase-konto.' : 'Originalfilen sparas i den här webbläsaren.'} Extraherad text skickas efter uppladdning till Supabase och embedding-tjänsten för AI-sökning. Relevanta textdelar skickas till AI-modellen när du ställer en fråga.</span></div>
      {uploadError && <div className="error-banner" role="alert"><strong>Kunde inte ladda upp filen.</strong><span>{uploadError}</span></div>}
    </>}

    {recent.length > 0 && <div className="content-grid">
      <section className="panel"><div className="panel-heading"><h2>Senast tillagt</h2><Link to="/courses">Alla kurser</Link></div><div className="review-list">{recent.map((lecture) => <Link className="review-row" to={`/courses/${lecture.courseId}`} key={lecture.id}><div><strong>{lecture.title}</strong><span>{formatDate(lecture.createdAt)} · {lecture.pageCount} sidor</span></div><span aria-hidden="true">→</span></Link>)}</div></section>
    </div>}
    <div className="tip"><strong>Fokus:</strong><span>Ett fokuspass kan startas fr&aring;n klockan h&ouml;gst upp och sparas p&aring; en kurs eller notebook.</span></div>

    {showCreateCourse && <CreateCourseModal onClose={() => setShowCreateCourse(false)} />}
    {pendingFiles && !courseConfirmed && <Modal title="V&#228;lj kurs" subtitle="Vilken kurs tillh&#246;r filerna?" onClose={() => setPendingFiles(null)}>
      <label className="modal-field">
        <span>Kurs</span>
        <select className="field-input" value={pickCourseId} onChange={(e) => setPickCourseId(e.target.value)}>
          {state.courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
        </select>
      </label>
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={() => setPendingFiles(null)}>Avbryt</button>
        <button type="button" className="primary" onClick={() => setCourseConfirmed(true)} disabled={!pickCourseId}>Forts&#228;tt</button>
      </div>
    </Modal>}
    {pendingFiles && courseConfirmed && <PdfBatchUploadModal files={pendingFiles} onClose={() => { setPendingFiles(null); setCourseConfirmed(false) }} onUpload={uploadSelected} />}
  </section>
}
