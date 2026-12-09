import { Link } from 'react-router-dom'
import { useStudyLoop } from '../study-loop-context'
import { EmptyState } from '../components/EmptyState'
import { Modal } from '../components/Modal'
import { Icon } from '../components/Icon'
import { useState } from 'react'

export function Progress() { // Visar studietid och utveckling
  const { state, updateCourseStatus, resetStudySessions } = useStudyLoop()
  const [confirmReset, setConfirmReset] = useState(false)
  const lectures = state.lectures.filter((lecture) => !lecture.notebookId)
  const sessions = state.studySessions
  const now = new Date()
  // Summerar sparade minuter per dag och vecka.
  const todayMinutes = sessions.filter((session) => new Date(session.createdAt).toDateString() === now.toDateString()).reduce((total, session) => total + session.minutes, 0)
  const weekStart = new Date(now)
  weekStart.setDate(now.getDate() - ((now.getDay() + 6) % 7))
  weekStart.setHours(0, 0, 0, 0)
  const weekSessions = sessions.filter((session) => new Date(session.createdAt) >= weekStart)
  const weekMinutes = weekSessions.reduce((total, session) => total + session.minutes, 0)
  const totalMinutes = sessions.reduce((total, session) => total + session.minutes, 0)
  const dailyProgressPercent = Math.min(100, Math.round(todayMinutes / Math.max(1, state.dailyGoalMinutes) * 100)) // Begränsar dagens måluppfyllelse till 100 procent
  // Sammanställer verklig studietid och antal dokument för varje kurs.
  const courseProgress = state.courses.map((course) => {
    const courseLectures = lectures.filter((lecture) => lecture.courseId === course.id)
    const courseSessions = sessions.filter((session) => session.courseId === course.id)
    const minutes = courseSessions.reduce((total, session) => total + session.minutes, 0)
    return { course, lectureCount: courseLectures.length, minutes }
  })
  const ongoingCourses = courseProgress.filter(({ course }) => course.status !== 'completed')
  const completedCourses = courseProgress.filter(({ course }) => course.status === 'completed')
  const ongoingMinutes = ongoingCourses.reduce((total, item) => total + item.minutes, 0)

  return <section>
    <div className="page-header split"><div><p className="eyebrow">LÄRANDEÖVERSIKT</p><h1>Din progression</h1><p>Följ studietid, fokuspass och material per kurs.</p></div>{sessions.length > 0 && <button type="button" className="secondary progress-reset-button" onClick={() => setConfirmReset(true)}><Icon name="trash" size={15} /> Återställ progression</button>}</div>
    {sessions.length === 0 ? <EmptyState
      title={state.courses.length === 0 ? 'Skapa en kurs för att följa din studietid' : 'Din studietid visas här'}
      text={state.courses.length === 0
        ? 'Lägg först till en kurs. Starta sedan Fokuspass högst upp och spara tiden på kursen när du är klar.'
        : 'Starta Fokuspass högst upp. När du avslutar väljer du en kurs och sparar minuterna här. Du kan plugga med dina PDF-källor i AI Center.'}
      action={state.courses.length === 0
        ? <Link className="primary" to="/courses">Skapa kurs</Link>
        : <Link className="secondary" to="/ai-center">Öppna AI Center</Link>}
    /> : <>
      <div className="stats-grid">
        <div className="stat"><span>Idag</span><strong>{todayMinutes} min</strong></div>
        <div className="stat"><span>Den här veckan</span><strong>{weekMinutes} min</strong></div>
        <div className="stat"><span>Fokuspass den här veckan</span><strong>{weekSessions.length}</strong></div>
        <div className="stat"><span>Totalt sparat</span><strong>{Math.floor(totalMinutes / 60)} h {totalMinutes % 60} min</strong></div>
      </div>
      <div className="progress-hero"><div className="progress-hero-head"><div><span className="eyebrow">DAGENS MÅL</span><strong>{dailyProgressPercent}%</strong></div><span>{todayMinutes} av {state.dailyGoalMinutes} min</span></div><div className="large-progress"><span style={{ width: `${dailyProgressPercent}%` }} /></div><p>Studietid som sparats i dag mot ditt dagliga mål.</p></div>
    </>}

    {courseProgress.length > 0 && <section className="panel course-progress-panel">
      <div className="panel-heading"><h2>Per kurs</h2></div>
      <p className="course-progress-note">Andelen visar hur studietiden fördelas mellan pågående kurser. Avklarade kurser visas separat med sin sparade tid.</p>
      {ongoingCourses.length > 0 ? <div className="course-progress">
        {ongoingCourses.map(({ course, lectureCount, minutes }) => {
          const share = ongoingMinutes ? Math.round(minutes / ongoingMinutes * 100) : 0
          return <div className="course-progress-row" key={course.id}>
            <div><strong>{course.name}</strong><span>{lectureCount} {lectureCount === 1 ? 'föreläsning' : 'föreläsningar'} · {Math.floor(minutes / 60)} h {minutes % 60} min fokus</span></div>
            <div className="progress-track" role="img" aria-label={`${share}% av studietiden för pågående kurser`}><span style={{ width: `${share}%` }} /></div>
            <b>{share}%</b>
            <button type="button" className="course-status-button" onClick={() => updateCourseStatus(course.id, 'completed')}>Markera avklarad</button>
          </div>
        })}
      </div> : <p className="course-progress-empty">Alla dina kurser är markerade som avklarade.</p>}

      {completedCourses.length > 0 && <div className="completed-courses">
        <h3>Avklarade kurser</h3>
        {completedCourses.map(({ course, lectureCount, minutes }) => <div className="completed-course-row" key={course.id}>
          <div><strong>{course.name}</strong><span>{lectureCount} {lectureCount === 1 ? 'föreläsning' : 'föreläsningar'}</span></div>
          <span className="completed-course-time">{Math.floor(minutes / 60)} h {minutes % 60} min studietid</span>
          <button type="button" className="course-status-button" onClick={() => updateCourseStatus(course.id, 'ongoing')}>Återöppna kurs</button>
        </div>)}
      </div>}
    </section>}
    {confirmReset && <Modal title="Återställ progression?" subtitle="Det här tar bort den sparade studietiden från översikten." onClose={() => setConfirmReset(false)}>
      <p className="progress-reset-copy">Dina fokuspass och minuter nollställs för idag, veckan och totalen. Kurser, kursstatus och kursmaterial finns kvar.</p>
      <div className="modal-actions"><button type="button" className="secondary" onClick={() => setConfirmReset(false)}>Avbryt</button><button type="button" className="btn-danger" onClick={() => { resetStudySessions(); setConfirmReset(false) }}><Icon name="trash" size={15} /> Återställ</button></div>
    </Modal>}
  </section>
}
