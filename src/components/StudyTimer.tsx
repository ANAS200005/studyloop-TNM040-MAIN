import { useEffect, useMemo, useRef, useState } from 'react' // Fokuspass och sparad studietid
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import {readAppCache} from '../lib/cloudCache'
import { useAuth } from '../auth-context'
import { useStudyLoop } from '../study-loop-context'
import { formatClock } from '../lib/format'
import { Icon } from './Icon'

type Status = 'idle' | 'running' | 'paused' | 'break-prompt' | 'break' | 'save'
type NotebookTimerData = { id: string; name: string; courseIds: string[]; sourceIds: string[] }

export function StudyTimer() { // Visar och styr studietimern
  const { state, saveStudySession, showToast } = useStudyLoop()
  const { user } = useAuth()
  const location = useLocation()
  const activeNotebookId = location.pathname === '/ai-center' ? new URLSearchParams(location.search).get('notebook') : null
  const [sessionNotebookId, setSessionNotebookId] = useState<string | null>(null)
  const notebooks = useMemo(() => { try { return JSON.parse(readAppCache(`studyloop-ai-notebooks:${user?.id ?? 'guest'}`) ?? '[]') as NotebookTimerData[] } catch { return [] } }, [user?.id, location.search])
  const activeNotebook = notebooks.find((notebook) => notebook.id === activeNotebookId)
  const sessionNotebook = notebooks.find((notebook) => notebook.id === sessionNotebookId)
  const notebookCourseId = activeNotebook?.courseIds.find((id) => state.courses.some((course) => course.id === id)) ?? activeNotebook?.sourceIds.map((id) => state.lectures.find((lecture) => lecture.id === id)?.courseId).find((id): id is string => Boolean(id)) ?? ''
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [open, setOpen] = useState(false)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [displayMs, setDisplayMs] = useState(0)
  const [breakSecondsLeft, setBreakSecondsLeft] = useState(0)
  const [breakOffered, setBreakOffered] = useState(false)
  const [minutesInput, setMinutesInput] = useState('1')
  const [courseId, setCourseId] = useState('')
  const runningSinceRef = useRef<number | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const focusMinutes = state.focusMinutes
  const focusThresholdMs = focusMinutes * 60000
  const breakSeconds = state.breakMinutes * 60

  useEffect(() => {
    const updateTarget = () => { const target = document.querySelector<HTMLElement>('[data-study-timer-slot]'); setPortalTarget((current) => current === target ? current : target) }
    updateTarget()
    const observer = new MutationObserver(updateTarget)
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (status !== 'running') return
    const tick = () => {
      const total = elapsedMs + (Date.now() - (runningSinceRef.current ?? Date.now()))
      if (!breakOffered && total >= focusThresholdMs) {
        runningSinceRef.current = null
        setElapsedMs(total)
        setDisplayMs(total)
        setBreakOffered(true)
        setStatus('break-prompt')
        if (state.notificationsEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('Fokuspassets tid är slut', { body: 'Ta en paus eller fortsätt fokusera.' })
        setOpen(true)
        return
      }
      setDisplayMs(total)
    }
    tick()
    const interval = window.setInterval(tick, 1000)
    return () => window.clearInterval(interval)
  }, [status, elapsedMs, breakOffered, focusThresholdMs])

  useEffect(() => {
    if (status !== 'break') return
    if (breakSecondsLeft <= 0) {
      runningSinceRef.current = Date.now()
      setStatus('running')
      showToast('success', 'Rasten är slut. Dags att fortsätta!')
      return
    }
    const interval = window.setInterval(() => setBreakSecondsLeft((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(interval)
  }, [status, breakSecondsLeft, showToast])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && status !== 'break' && status !== 'break-prompt') setOpen(false) }
    const onClick = (event: MouseEvent) => { if (panelRef.current && !panelRef.current.contains(event.target as Node) && status !== 'break' && status !== 'break-prompt') setOpen(false) }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onClick)
    return () => { document.removeEventListener('keydown', onKeyDown); document.removeEventListener('mousedown', onClick) }
  }, [open, status])

  const start = () => { runningSinceRef.current = Date.now(); setElapsedMs(0); setDisplayMs(0); setBreakOffered(false); setSessionNotebookId(activeNotebookId); if (notebookCourseId) setCourseId(notebookCourseId); setStatus('running'); showToast('success', 'Fokuspasset har startat. Timern följer med när du byter sida.') } // Använder tidsstämplar så att visningen inte styr sparad tid
  const pause = () => {
    const total = elapsedMs + (Date.now() - (runningSinceRef.current ?? Date.now()))
    runningSinceRef.current = null
    setElapsedMs(total); setDisplayMs(total); setStatus('paused')
  }
  const resume = () => { runningSinceRef.current = Date.now(); setStatus('running') }
  const startBreak = () => { setBreakSecondsLeft(breakSeconds); setStatus('break') }
  const skipBreak = () => { runningSinceRef.current = Date.now(); setStatus('running') }
  const endBreakNow = () => { runningSinceRef.current = Date.now(); setStatus('running') }
  const stop = () => {
    const total = status === 'running' ? elapsedMs + (Date.now() - (runningSinceRef.current ?? Date.now())) : elapsedMs
    runningSinceRef.current = null
    setElapsedMs(total)
    setMinutesInput(String(Math.max(1, Math.round(total / 60000))))
    setCourseId((current) => current || notebookCourseId || state.courses[0]?.id || '')
    setStatus('save')
  }
  const discard = () => { setStatus('idle'); setElapsedMs(0); setDisplayMs(0); setBreakOffered(false); setSessionNotebookId(null); setOpen(false) }
  const save = () => { // Behåller sparvyn om lagringen misslyckas
    const minutes = Math.round(Number(minutesInput))
    if (!courseId || !Number.isFinite(minutes) || minutes <= 0) return
    if (!saveStudySession(courseId, minutes, sessionNotebookId ?? undefined)) return
    setStatus('idle'); setElapsedMs(0); setDisplayMs(0); setBreakOffered(false); setSessionNotebookId(null); setOpen(false)
  }

  const pillLabel = status === 'idle' ? 'Fokuspass' : status === 'break' ? `Rast ${formatClock(breakSecondsLeft * 1000)}` : formatClock(displayMs)
  const pillRunning = status === 'running' || status === 'break'

  const timerContent = (
    <div className="study-timer">
      <button
        type="button"
        className={pillRunning ? 'study-timer-pill running' : 'study-timer-pill'}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <span className="study-timer-dot" aria-hidden="true" />
        <span>{pillLabel}</span>
      </button>
      {open && (
        <div className="study-timer-panel" role="group" aria-label="Studietimer" ref={panelRef}>
          {status === 'idle' && <>
            <h3>Fokuspass</h3>
            <p>Starta ett fokuspass på {focusMinutes} minuter. Tiden följer med när du byter sida.</p>
            {activeNotebook && <p className="study-timer-scope">Passet kopplas till notebooken: <strong>{activeNotebook.name}</strong></p>}
            <button type="button" className="primary" style={{ width: '100%' }} onClick={start}>Starta fokuspass</button>
          </>}
          {(status === 'running' || status === 'paused') && <>
            <div className="study-timer-status"><span className="study-timer-dot" aria-hidden="true" /> {status === 'running' ? 'Fokus pågår' : 'Pausad'}</div>
            <div className="study-timer-value">{formatClock(displayMs)}</div>
            <div className="study-timer-controls">
              {status === 'running'
                ? <button type="button" className="timer-round-btn accent" onClick={pause} aria-label="Pausa"><Icon name="pause" size={18} /></button>
                : <button type="button" className="timer-round-btn accent" onClick={resume} aria-label="Fortsätt"><Icon name="play" size={18} /></button>}
              <button type="button" className="timer-round-btn" onClick={stop} aria-label="Avsluta"><Icon name="stop" size={16} /></button>
            </div>
          </>}
          {status === 'break-prompt' && <div className="break-panel">
            <span className="cup" aria-hidden="true">☕</span>
            <div className="break-kicker">Bra jobbat</div>
            <div className="break-title">Dags för {state.breakMinutes} min rast</div>
            <p>Du har pluggat fokuserat i {formatClock(elapsedMs)}.</p>
            <button type="button" className="primary" onClick={startBreak}>Starta rasten</button>
            <button type="button" className="skip-break" onClick={skipBreak}>Fortsätt plugga</button>
          </div>}
          {status === 'break' && <div className="break-panel">
            <span className="cup" aria-hidden="true">☕</span>
            <div className="break-kicker">Rast pågår</div>
            <div className="break-clock">{formatClock(breakSecondsLeft * 1000)}</div>
            <button type="button" className="end-break-button" onClick={endBreakNow}>Avsluta rasten nu</button>
          </div>}
          {status === 'save' && (
            state.courses.length === 0 ? <>
              <h3>Spara studietid</h3>
              <p>Du behöver en kurs innan du kan spara studietid. Tiden ({formatClock(elapsedMs)}) går annars förlorad.</p>
              <button type="button" className="secondary" style={{ width: '100%' }} onClick={discard}>Stäng</button>
            </> : <>
              <h3>Spara studietid</h3>
              <p>Du studerade i {formatClock(elapsedMs)}. Justera vid behov och välj kurs.</p>
              {sessionNotebook && <p className="study-timer-scope">Passet sparas även på notebooken: <strong>{sessionNotebook.name}</strong></p>}
              <div className="study-timer-form">
                <label className="study-timer-field">
                  Minuter
                  <input type="number" min={1} value={minutesInput} onChange={(e) => setMinutesInput(e.target.value)} />
                </label>
                <label className="study-timer-field">
                  Spara till kurs
                  <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                    {state.courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
                  </select>
                </label>
              </div>
              <div className="study-timer-actions">
                <button type="button" className="secondary" onClick={discard}>Avbryt</button>
                <button type="button" className="primary" onClick={save}>Spara tid</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
  return portalTarget ? createPortal(timerContent, portalTarget) : timerContent
}
