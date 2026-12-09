import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStudyLoop } from '../study-loop-context'
import { Icon } from './Icon'
import type { Course } from '../types'

export function CourseCard({ course, lectureCount, folderCount, masteredPercent, accent }: { // Visar en kurs i kurslistan
  course: Course
  lectureCount: number
  folderCount: number
  masteredPercent: number
  accent: 'blue' | 'purple'
}) {
  const { deleteCourse, deletingCourseId } = useStudyLoop()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const isDeleting = deletingCourseId === course.id

  // Stänger menyn vid klick utanför eller Escape, som andra dialoger.
  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMenuOpen(false); triggerRef.current?.focus() }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  // Menyn och kurslänken är separata kontroller. Stoppar menyhändelsen.
  const stop = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
    event.preventDefault()
    event.stopPropagation()
  }

  const requestDelete = () => { // Bekräftar innan kursen tas bort
    setMenuOpen(false)
    if (!window.confirm(`Ta bort kursen ${course.name} och alla dess föreläsningar?`)) return
    void deleteCourse(course.id)
  }

  return (
    <article className={accent === 'purple' ? 'course-card purple' : 'course-card'}>
      <div className="course-top">
        <span className="course-icon">{course.name.slice(0, 1).toUpperCase()}</span>
        <div className="course-menu" ref={menuRef}>
          <button
            type="button"
            ref={triggerRef}
            className="icon-btn course-menu-trigger"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`Fler alternativ för ${course.name}`}
            onClick={(event) => { stop(event); setMenuOpen((open) => !open) }}
          >
            <Icon name="more" size={16} />
          </button>
          {menuOpen && (
            <div className="course-menu-panel" role="menu" onClick={stop}>
              <button
                type="button"
                role="menuitem"
                className="course-menu-item danger"
                disabled={isDeleting}
                onClick={(event) => { stop(event); requestDelete() }}
              >
                <Icon name="trash" size={14} /> {isDeleting ? 'Tar bort…' : 'Ta bort kurs'}
              </button>
            </div>
          )}
        </div>
      </div>
      <Link className="course-name" to={`/courses/${course.id}`}>{course.name}</Link>
      <div className="course-meta">
        <span><Icon name="file" size={14} /> {lectureCount} {lectureCount === 1 ? 'fil' : 'filer'}</span>
        <span><Icon name="folder" size={14} /> {folderCount} {folderCount === 1 ? 'mapp' : 'mappar'}</span>
      </div>
      <div className="course-line"><span style={{ width: `${masteredPercent}%` }} /></div>
    </article>
  )
}
