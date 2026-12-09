import { useEffect, useState } from 'react' // Lista över studentens kurser
import { Link } from 'react-router-dom'
import {cloudEnabled} from '../lib/cloudRuntime'
import { useStudyLoop } from '../study-loop-context'
import { EmptyState } from '../components/EmptyState'
import { CreateCourseModal } from '../components/CreateCourseModal'
import { Icon } from '../components/Icon'
import { formatBytes } from '../lib/format'

export function Courses() { // Visar och organiserar kurser
  const { state } = useStudyLoop()
  const libraryLectures = state.lectures.filter((lecture) => !lecture.notebookId)
  const [showCreateCourse, setShowCreateCourse] = useState(false)
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null)

  useEffect(() => {
    if (!navigator.storage?.estimate) return
    navigator.storage.estimate().then((estimate) => {
      if (estimate.usage != null && estimate.quota != null) setStorage({ usage: estimate.usage, quota: estimate.quota })
    }).catch(() => undefined)
  }, [libraryLectures.length])

  const totalSize = libraryLectures.reduce((sum, lecture) => sum + lecture.fileSize, 0)
  const storagePercent = storage && storage.quota > 0 ? Math.min(100, Math.round((storage.usage / storage.quota) * 100)) : null

  return <section>
    <div className="page-header split">
      <div><p className="eyebrow">BIBLIOTEK</p><h1>Mina kurser</h1><p>Organisera föreläsningar efter kurs och mappar.</p></div>
      {state.courses.length > 0 && <button type="button" className="primary" onClick={() => setShowCreateCourse(true)}><Icon name="plus" size={16} /> Ny kurs</button>}
    </div>

    {state.courses.length === 0 ? <EmptyState title="Inga kurser ännu" text="Skapa din första kurs och lägg sedan till en föreläsnings-PDF." action={<button type="button" className="primary" onClick={() => setShowCreateCourse(true)}>Skapa kurs</button>} /> : <>
      <div className="library-summary">
        <div className="library-summary-main">
          <span className="summary-icon"><Icon name="file" size={20} /></span>
          <div><strong>{libraryLectures.length} {libraryLectures.length === 1 ? 'fil' : 'filer'}</strong><small>i {state.courses.length} {state.courses.length === 1 ? 'kurs' : 'kurser'} · {formatBytes(totalSize)} totalt</small></div>
        </div>
        {storagePercent !== null && storage && <div className="storage-box">
          <div className="storage-copy"><span>{formatBytes(storage.usage)} av ungefär {formatBytes(storage.quota)} {cloudEnabled?'lokalt cacheutrymme (inte molnkvoten)':'webbläsarutrymme'}</span><strong>{storagePercent}%</strong></div>
          <div className="storage-track"><span style={{ width: `${storagePercent}%` }} /></div>
        </div>}
      </div>

      <div className="course-folder-grid">
        {state.courses.map((course, index) => {
          const lectures = libraryLectures.filter((lecture) => lecture.courseId === course.id)
          const folders = state.folders.filter((folder) => folder.courseId === course.id)
          const accent = index % 2 === 0 ? '' : 'purple'
          return <Link className={accent ? `course-folder ${accent}` : 'course-folder'} to={`/courses/${course.id}`} key={course.id}>
            <div className="course-folder-head">
              <span className="course-folder-icon"><Icon name="folder" size={18} /></span>
              <div><span>{lectures.length} {lectures.length === 1 ? 'fil' : 'filer'}</span><strong>{course.name}</strong></div>
              <small>{folders.length} {folders.length === 1 ? 'mapp' : 'mappar'}</small>
            </div>
          </Link>
        })}
      </div>
    </>}

    {showCreateCourse && <CreateCourseModal onClose={() => setShowCreateCourse(false)} />}
  </section>
}
