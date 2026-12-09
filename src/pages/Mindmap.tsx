import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useStudyLoop } from '../study-loop-context'
import { EmptyState } from '../components/EmptyState'
import { Icon } from '../components/Icon'

const VIEW_W = 680
const VIEW_H = 420
const CENTER = { x: VIEW_W / 2, y: VIEW_H / 2 }
const RADIUS = { x: 230, y: 150 }

export function Mindmap() { // Visar tankekarta
  const { lectureId } = useParams()
  const { state } = useStudyLoop()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const lecture = state.lectures.find((item) => item.id === lectureId && !item.notebookId)

  if (!lecture) return <EmptyState level={1} title="Föreläsningen hittades inte" text="Kontrollera länken eller välj en annan föreläsning." action={<Link className="secondary" to="/courses">Till kurser</Link>} />
  if (lecture.concepts.length === 0) return <EmptyState level={1} title="Inga koncept att visa" text="Den här föreläsningens PDF gav inga identifierade koncept, så det finns inget att visualisera i en mindmap." action={<Link className="secondary" to={`/courses/${lecture.courseId}`}>Till kursen</Link>} />

  const course = state.courses.find((item) => item.id === lecture.courseId)
  const positions = lecture.concepts.map((concept, index) => {
    const angle = (2 * Math.PI * index) / lecture.concepts.length - Math.PI / 2
    return { concept, x: CENTER.x + RADIUS.x * Math.cos(angle), y: CENTER.y + RADIUS.y * Math.sin(angle) }
  })
  const selected = positions.find((p) => p.concept.id === selectedId)?.concept

  return <section>
    <div className="breadcrumb"><Link to="/courses">Kurser</Link><span aria-hidden="true">/</span><Link to={`/courses/${lecture.courseId}`}>{course?.name ?? 'Kurs'}</Link><span aria-hidden="true">/</span><span>Mindmap</span></div>
    <div className="map-top">
      <div className="map-top-title">
        <Link className="icon-btn" to={`/courses/${lecture.courseId}`} aria-label="Tillbaka till kursen"><Icon name="arrow" size={16} /></Link>
        <h1>{lecture.title}</h1>
        <span>{course?.name}</span>
      </div>
    </div>
    <div className="map-canvas">
      <svg className="map-lines" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} preserveAspectRatio="xMidYMid meet">
        {positions.map(({ concept, x, y }) => <path key={concept.id} d={`M${CENTER.x} ${CENTER.y} L${x} ${y}`} />)}
      </svg>
      <div className="node root-node" style={{ left: `${(CENTER.x / VIEW_W) * 100}%`, top: `${(CENTER.y / VIEW_H) * 100}%` }}>{lecture.title}</div>
      {positions.map(({ concept, x, y }) => (
        <button
          key={concept.id}
          type="button"
          className="node branch-node"
          style={{ left: `${(x / VIEW_W) * 100}%`, top: `${(y / VIEW_H) * 100}%`, cursor: 'pointer' }}
          onClick={() => setSelectedId(concept.id === selectedId ? null : concept.id)}
        >
          {concept.title}
        </button>
      ))}
    </div>
    {selected && <div className="panel" style={{ marginTop: 16 }}>
      <div className="panel-heading"><h2>{selected.title}</h2></div>
      <p className="concept-text">{selected.explanation}</p>
    </div>}
  </section>
}
