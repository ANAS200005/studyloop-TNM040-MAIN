import { FormEvent, useState } from 'react'
import { useStudyLoop } from '../study-loop-context'
import { EmptyState } from '../components/EmptyState'
import { Modal } from '../components/Modal'
import { Icon } from '../components/Icon'

const DATE_ACCENTS = ['', 'purple', 'peach'] as const

export function Schedule() { // Visar studieplaneringen
  const { state, addScheduleEvent, deleteScheduleEvent } = useStudyLoop()
  const [showAdd, setShowAdd] = useState(false)
  const [title, setTitle] = useState('')
  const [courseId, setCourseId] = useState('')
  const [date, setDate] = useState('')
  const [error, setError] = useState('')

  const events = [...state.scheduleEvents].sort((a, b) => a.date.localeCompare(b.date))

  const submit = (event: FormEvent) => { // Sparar ny studiehändelse
    event.preventDefault()
    if (!title.trim() || !date) { setError('Ange både titel och datum.'); return }
    if (!addScheduleEvent(title, courseId || null, date)) { setError('Händelsen kunde inte sparas. Försök igen.'); return }
    setTitle(''); setCourseId(''); setDate(''); setError(''); setShowAdd(false)
  }

  return <section>
    <div className="page-header split">
      <div><p className="eyebrow">DIN PLANERING</p><h1>Schema</h1><p>Planera tentor, inlämningar och viktiga datum.</p></div>
      {events.length > 0 && <button type="button" className="primary" onClick={() => setShowAdd(true)}><Icon name="plus" size={16} /> Lägg till händelse</button>}
    </div>

    <div className="schedule-content">
      <div className="schedule-left">
        <div className="content-head"><div className="title-small">Händelser</div></div>
        {events.length === 0 ? <EmptyState title="Inga händelser ännu" text="Lägg till tentor, inlämningar eller andra viktiga datum." action={<button type="button" className="primary" onClick={() => setShowAdd(true)}><Icon name="plus" size={15} /> Lägg till händelse</button>} /> : <div className="event-list">
          {events.map((event, index) => {
            const course = state.courses.find((c) => c.id === event.courseId)
            const dateObj = new Date(event.date)
            const day = Number.isNaN(dateObj.getTime()) ? '–' : dateObj.getDate()
            const month = Number.isNaN(dateObj.getTime()) ? '' : new Intl.DateTimeFormat('sv-SE', { month: 'short' }).format(dateObj).toUpperCase()
            const accent = DATE_ACCENTS[index % DATE_ACCENTS.length]
            return <div className="event-row" key={event.id}>
              <div className={accent ? `date-box ${accent}` : 'date-box'}><strong>{day}</strong><span>{month}</span></div>
              <div className="event-info"><strong>{event.title}</strong><span>{course?.name ?? 'Ingen kurs vald'}</span></div>
              <button type="button" className="icon-btn" onClick={() => deleteScheduleEvent(event.id)} aria-label={`Ta bort ${event.title}`}><Icon name="trash" size={14} /></button>
            </div>
          })}
        </div>}
      </div>


    </div>

    {showAdd && <Modal title="Lägg till händelse" subtitle="T.ex. en tenta, inlämning eller presentation." onClose={() => setShowAdd(false)}>
      <form onSubmit={submit} noValidate>
        <label className="modal-field">
          <span>Titel</span>
          <input className="field-input" value={title} onChange={(e) => { setTitle(e.target.value); if (error) setError('') }} placeholder="Exempel: Tentamen" required />
        </label>
        <label className="modal-field">
          <span>Kurs (valfritt)</span>
          <select className="field-input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            <option value="">Ingen kurs</option>
            {state.courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
          </select>
        </label>
        <label className="modal-field">
          <span>Datum</span>
          <input className="field-input" type="date" value={date} onChange={(e) => { setDate(e.target.value); if (error) setError('') }} required />
        </label>
        {error && <p className="field-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={() => setShowAdd(false)}>Avbryt</button>
          <button type="submit" className="primary">Lägg till</button>
        </div>
      </form>
    </Modal>}
  </section>
}
