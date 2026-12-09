import { useEffect, useRef, useState } from 'react' // Söker i appens innehåll
import { Link } from 'react-router-dom'
import { useStudyLoop } from '../study-loop-context'
import { Icon } from './Icon'

export function TopSearch() { // Visar sökfältet
  const { state } = useStudyLoop()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onClick = (event: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false) }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKeyDown) }
  }, [open])

  const clean = query.trim().toLowerCase()
  const courseResults = clean ? state.courses.filter((course) => course.name.toLowerCase().includes(clean)) : []
  const lectureResults = clean ? state.lectures.filter((lecture) => !lecture.notebookId && (lecture.title.toLowerCase().includes(clean) || lecture.fileName.toLowerCase().includes(clean))) : []
  const hasResults = courseResults.length > 0 || lectureResults.length > 0

  return (
    <div className="top-search" ref={boxRef}>
      <label className="top-search-box">
        <Icon name="search" size={16} />
        <input
          type="search"
          placeholder="Sök bland kurser och filer"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          aria-label="Sök bland kurser och filer"
        />
      </label>
      {open && clean && (
        <div className="top-search-results" role="region" aria-label="Sökresultat">
          {!hasResults && <div className="top-search-empty">Inga träffar för "{query.trim()}".</div>}
          {courseResults.map((course) => (
            <Link key={course.id} className="top-search-item" to={`/courses/${course.id}`} onClick={() => setOpen(false)}>
              <Icon name="folder" size={16} />
              <div><strong>{course.name}</strong><span>Kurs</span></div>
            </Link>
          ))}
          {lectureResults.map((lecture) => (
            <Link key={lecture.id} className="top-search-item" to={`/courses/${lecture.courseId}`} onClick={() => setOpen(false)}>
              <Icon name="file" size={16} />
              <div><strong>{lecture.title}</strong><span>{lecture.pageCount} sidor</span></div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
