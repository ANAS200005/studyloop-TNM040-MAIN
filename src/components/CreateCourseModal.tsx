import { FormEvent, useRef, useState } from 'react'
import { useStudyLoop } from '../study-loop-context'
import { Modal } from './Modal'

export function CreateCourseModal({ onClose }: { onClose: () => void }) { // Visar formulär för ny kurs
  const { addCourse } = useStudyLoop()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const clean = name.trim()
    if (!clean) {
      setError('Ange ett namn på kursen.')
      inputRef.current?.focus()
      return
    }
    if (addCourse(clean)) onClose()
    else setError('Kursen kunde inte sparas. Ditt namn finns kvar; försök igen.')
  }

  return (
    <Modal title="Lägg till kurs" subtitle="Ge din kurs ett namn för att komma igång." onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <label className="modal-field">
          <span>Namn</span>
          <input
            ref={inputRef}
            className="field-input"
            value={name}
            onChange={(e) => { setName(e.target.value); if (error) setError('') }}
            placeholder="Exempel: Fysik"
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'course-name-error' : undefined}
          />
        </label>
        {error && <p className="field-error" id="course-name-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Avbryt</button>
          <button type="submit" className="primary">Skapa kurs</button>
        </div>
      </form>
    </Modal>
  )
}
