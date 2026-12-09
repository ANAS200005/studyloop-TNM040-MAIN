import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react' // Startar appen och delar tillstånd
import { createRoot } from 'react-dom/client'
import { CloudStorageGate } from './components/CloudStorageGate'
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider } from './AuthProvider'
import { useAuth } from './auth-context'
import { StudyLoopContext } from './study-loop-context'
import type { StudyLoopContextValue } from './study-loop-context'
import { Layout } from './components/Layout'
import { LegacyImportPrompt } from './components/LegacyImportPrompt'
import type { ExtractedPdf } from './lib/pdf'
import { analyzeRagVisualPage, deleteRagSource, getRagSourceStatus, getRagVisionConfig, indexRagSource, processCloudDocument } from './lib/rag'
import { createId } from './lib/format'
import { deletePdf, getPdf, getPdfVisualIndex, legacyImportMarker, loadState, migrateLegacyPdfs, readLegacyState, savePdf, savePdfVisualIndex, saveState, setLegacyImportMarker } from './lib/storage'
import type { PdfVisualIndex } from './lib/storage'
import type { AppState, Toast, ToastTone } from './types'
import './styles/app.css'
import './styles/ai-center.css'
import './styles/responsive.css'
import { createStateStore, type StateUpdate } from './lib/stateStore'
import { createTaskPool } from './lib/taskPool'
import { waitForRagIndex } from './lib/ragIndexing'
import { RagRateLimitError } from './lib/ragRetry'
import { cloudEnabled, cloudFiles } from './lib/cloudRuntime'

type RagIndexStatus = 'indexing' | 'ready' | 'error'

// Ladda varje sida först när användaren öppnar den.
const Auth = lazy(() => import('./pages/Auth').then(({ Auth }) => ({ default: Auth })))
const Onboarding = lazy(() => import('./pages/Onboarding').then(({ Onboarding }) => ({ default: Onboarding })))
const Dashboard = lazy(() => import('./pages/Dashboard').then(({ Dashboard }) => ({ default: Dashboard })))
const Courses = lazy(() => import('./pages/Courses').then(({ Courses }) => ({ default: Courses })))
const CourseDetail = lazy(() => import('./pages/CourseDetail').then(({ CourseDetail }) => ({ default: CourseDetail })))
const AICenter = lazy(() => import('./pages/AICenter').then(({ AICenter }) => ({ default: AICenter })))
const Mindmap = lazy(() => import('./pages/Mindmap').then(({ Mindmap }) => ({ default: Mindmap })))
const Schedule = lazy(() => import('./pages/Schedule').then(({ Schedule }) => ({ default: Schedule })))
const Progress = lazy(() => import('./pages/Progress').then(({ Progress }) => ({ default: Progress })))
const Settings = lazy(() => import('./pages/Settings').then(({ Settings }) => ({ default: Settings })))

const pageLoading = <div className="auth-loading" role="status" aria-live="polite">Laddar sidan…</div>

function waitForAbort<T>(task: Promise<T>, signal?: AbortSignal): Promise<T> { // Avbryter väntan vid behov
  if (!signal) return task
  if (signal.aborted) return Promise.reject(new DOMException('Begäran avbröts.', 'AbortError'))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Begäran avbröts.', 'AbortError'))
    signal.addEventListener('abort', onAbort, { once: true })
    task.then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value) },
      (error) => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

const withVisualRequestSlot = createTaskPool(2)
const withIndexingSlot = createTaskPool(3)

// Appens data kopplas till den inloggade användaren så att konton hålls åtskilda.
function StudyLoopApp({ userId }: { userId: string }) { // Samlar data för inloggad användare
  const { token } = useAuth()
  const [state, setState] = useState<AppState>(() => loadState(userId))
  const stateStore = useRef<ReturnType<typeof createStateStore<AppState>> | null>(null)
  if (!stateStore.current) stateStore.current = createStateStore(state, (next) => saveState(userId, next), setState)
  const [toast, setToast] = useState<Toast | null>(null)
  const [deletingCourseId, setDeletingCourseId] = useState<string | null>(null)
  const [deletingLectureId, setDeletingLectureId] = useState<string | null>(null)
  const [ragIndexStatus, setRagIndexStatusState] = useState<Record<string, RagIndexStatus>>({})
  const [ragIndexError, setRagIndexError] = useState<Record<string, string>>({})
  const [ragIndexProgress, setRagIndexProgress] = useState<Record<string, string>>({})
  const [ragVisualStatus, setRagVisualStatus] = useState<Record<string, string>>({})
  const indexedRagSources = useRef(new Set<string>())
  const ragIndexTasks = useRef(new Map<string, Promise<void>>())
  const ragIndexControllers = useRef(new Map<string, AbortController>())
  const deletingSources = useRef(new Set<string>())

  useEffect(() => { // Synkar ändringar mellan webbläsarflikar
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea === localStorage && event.key === `studyloop-state-v2:${userId}`) {
        stateStore.current!.receive(loadState(userId))
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [userId])

  const showToast = useCallback((tone: ToastTone, message: string) => { // Visar ett kort meddelande
    setToast({ id: createId(), tone, message })
  }, [])
  const dismissToast = useCallback(() => setToast(null), [])

  useEffect(() => { // Döljer meddelandet automatiskt
    if (!toast) return
    const timeout = window.setTimeout(() => setToast(null), toast.tone === 'error' ? 6000 : 3500)
    return () => window.clearTimeout(timeout)
  }, [toast])

  const commit = (update: StateUpdate<AppState>): boolean => { // Sparar appens ändringar
    const ok = stateStore.current!.commit(update)
    if (!ok) showToast('error', 'Det gick inte att spara dina ändringar. Kontrollera lagringsutrymmet i webbläsaren.')
    return ok
  }

  const indexRagLecture = (lecture: AppState['lectures'][number], extraction?: ExtractedPdf, refresh = false, analyzeVisual = false, retryFailed = false): Promise<void> => { // Samordnar indexering för att undvika konkurrerande jobb
    if (deletingSources.current.has(lecture.id)) return Promise.reject(new DOMException('Källan raderas.', 'AbortError'))
    if (!token) return Promise.reject(new Error('Inloggningen saknas för RAG-indexering.'))
    if (refresh) indexedRagSources.current.delete(lecture.id)
    if (!refresh && indexedRagSources.current.has(lecture.id)) return Promise.resolve()
    const currentTask = ragIndexTasks.current.get(lecture.id)
    if (currentTask) return refresh
      ? currentTask.catch(() => undefined).then(() => indexRagLecture(lecture, extraction, true, analyzeVisual, retryFailed))
      : currentTask
    const controller = new AbortController()
    const { signal } = controller
    ragIndexControllers.current.set(lecture.id, controller)
    setRagIndexStatusState((current) => ({ ...current, [lecture.id]: 'indexing' }))
    setRagIndexProgress((current) => ({ ...current, [lecture.id]: 'Väntar på indexering av tidigare filer…' }))
    const task = withIndexingSlot(async () => {
      setRagIndexStatusState((current) => ({ ...current, [lecture.id]: 'indexing' }))
      const progress = (message: string) => setRagIndexProgress((current) => ({ ...current, [lecture.id]: message }))
      const markReady = () => {
        indexedRagSources.current.add(lecture.id)
        setRagIndexError((current) => { const next = { ...current }; delete next[lecture.id]; return next })
        setRagIndexStatusState((current) => ({ ...current, [lecture.id]: 'ready' }))
      }
      try {
        if (!refresh && !extraction) {
          progress('Kontrollerar sparat index…')
          const existing = await getRagSourceStatus(token, lecture.id)
          if (!(retryFailed && existing.status === 'failed') && await waitForRagIndex(existing, () => getRagSourceStatus(token, lecture.id), progress, undefined, signal)) {
            markReady()
            return
          }
        }
        if (cloudEnabled) { // Låter servern bearbeta molnlagrade dokument
          progress('Förbereder permanent dokument och bakgrundsjobb…')
          await cloudFiles(userId)?.flush()
          const queued = await processCloudDocument(token,lecture.id,lecture.visualAnalysis === true || analyzeVisual,signal)
          if (!await waitForRagIndex({status:queued.status,error:null},()=>getRagSourceStatus(token,lecture.id),progress,undefined,signal)) throw new Error('Dokumentjobbet saknas.')
          markReady()
          return
        }
        progress('Läser PDF-text…')
        const file = await getPdf(userId, lecture.id)
        if (!extraction && !file) throw new Error(`PDF-filen "${lecture.fileName}" saknas i lokal lagring.`)
        const { extractPdf } = await import('./lib/pdf')
        const extracted = extraction ?? await extractPdf(file!)
        let visualIndex: PdfVisualIndex | undefined
        let visualFailures = 0
        let visualEnabled = lecture.visualAnalysis === true || analyzeVisual
        let visualFailureReason: string | null = null
        if (file && visualEnabled) { // Läser sidbilder när visuell analys har valts
          progress('Analyserar bilder…')
          try {
            const config = await getRagVisionConfig(token, signal)
            visualEnabled = config.enabled
            if (config.enabled) {
              const cached = await getPdfVisualIndex(userId, lecture.id)
              const cacheMatches = cached
                && cached.fileName === file.name
                && cached.fileSize === file.size
                && cached.lastModified === file.lastModified
                && cached.pageCount === extracted.pages
                && Object.values(cached.pages).every((page) =>
                  (page.provider === config.provider && page.model === config.model)
                  || (page.provider === config.fallbackProvider && page.model === config.fallbackModel))
              visualIndex = cacheMatches
                ? cached
                : { fileName: file.name, fileSize: file.size, lastModified: file.lastModified, pageCount: extracted.pages, pages: {} }
              const { openPdfVisualRenderer } = await import('./lib/pdf')
              const renderer = await openPdfVisualRenderer(file)
              try {
                let nextPageNumber = 1
                let stopAfterProviderError = false
                const analyzeNextPage = async () => {
                  while (nextPageNumber <= extracted.pages && !stopAfterProviderError) {
                    const pageNumber = nextPageNumber++
                    if (visualIndex!.pages[pageNumber]) continue
                    setRagVisualStatus((current) => ({ ...current, [lecture.id]: `Läser visuellt sida ${pageNumber} av ${extracted.pages}…` }))
                    try {
                      const result = await withVisualRequestSlot(async () => {
                        signal.throwIfAborted()
                        const image = await renderer.renderPage(pageNumber)
                        return analyzeRagVisualPage(token, {
                          pageNumber,
                          ...image,
                          extractedText: extracted.pageTexts[pageNumber - 1] ?? '',
                        }, signal, (delay) => progress(delay ? `Tillfällig anropsgräns. Bildanalysen fortsätter om ${Math.ceil(delay / 1000)} sekunder…` : 'Återupptar bildanalysen…'))
                      }, signal)
                      signal.throwIfAborted()
                      visualIndex!.pages[pageNumber] = { description: result.description, provider: result.provider, model: result.model }
                      await savePdfVisualIndex(userId, lecture.id, visualIndex!)
                    } catch (error) {
                      if (signal.aborted) throw error
                      if (error instanceof RagRateLimitError) { stopAfterProviderError = true; throw error }
                      // Avbryt i stället för att upprepa anrop när leverantören inte är tillgänglig.
                      stopAfterProviderError = true
                      visualFailureReason = error instanceof Error ? error.message : 'Okänt fel från visionmodellen.'
                    }
                  }
                }
                const workers = await Promise.allSettled([analyzeNextPage(), analyzeNextPage()])
                const failure = workers.find((result) => result.status === 'rejected')
                if (failure?.status === 'rejected') throw failure.reason
              } finally {
                await renderer.destroy()
              }
            }
          } catch (error) {
            if (signal.aborted) throw error
            if (error instanceof RagRateLimitError) throw error
            // Textsökning fungerar även om visuell sidanalys saknar leverantör.
            visualFailureReason = error instanceof Error ? error.message : 'Visionmodellen kunde inte startas.'
          }
        }
        if (visualEnabled) visualFailures = extracted.pages - Object.keys(visualIndex?.pages ?? {}).length
        const extractedCharacters = extracted.pageTexts.reduce((total, text) => total + text.length, 0)
        const visualCharactersPerPage = Math.max(0, Math.floor((120_000 - extractedCharacters) / Math.max(extracted.pages, 1)))
        const pages = extracted.pageTexts.map((text, index) => { // Slår ihop sidtext och eventuell bildbeskrivning
          const description = visualIndex?.pages[index + 1]?.description.slice(0, visualCharactersPerPage)
          return {
            pageNumber: index + 1,
            text: [text, description ? `[Visuell sidanalys sida ${index + 1}]\n${description}` : ''].filter(Boolean).join('\n\n'),
          }
        })
        if (!pages.some((page) => page.text.trim())) {
          throw new Error(visualEnabled
            ? 'PDF:en innehåller ingen extraherbar text och den visuella analysen kunde inte läsa sidorna. Kontrollera visionmodellen och försök igen.'
            : 'PDF:en innehåller ingen extraherbar text. Konfigurera en visionmodell med bildstöd för att indexera skannade sidor.')
        }
        setRagVisualStatus((current) => ({
          ...current,
          [lecture.id]: visualEnabled
            ? visualCharactersPerPage === 0
              ? 'Bildanalysen kördes, men dokumentets text når RAG-gränsen på 120 000 tecken så bildbeskrivningarna kunde inte indexeras.'
              : visualFailures
                ? `Visuell indexering delvis klar (${visualFailures} sida/sidor saknas). ${visualFailureReason ?? ''}`.trim()
                : 'Bildanalys klar. Resultatet sparas och återanvänds.'
            : lecture.visualAnalysis
              ? `Endast PDF-text indexerad. Vision är inte aktiverad eller saknar provider/modell.${visualFailureReason ? ` ${visualFailureReason}` : ''}`
              : 'PDF-text läst. Visuell analys valdes inte för den här filen.',
        }))
        signal.throwIfAborted()
        const queued = await indexRagSource(token, {
          sourceId: lecture.id,
          courseId: lecture.courseId,
          title: lecture.title,
          fileName: lecture.fileName,
          pages,
        }, { signal, onWait: (delay) => progress(delay ? `Tillfällig anropsgräns. Indexeringen fortsätter om ${Math.ceil(delay / 1000)} sekunder…` : 'Återupptar indexeringen…') })
        if (!await waitForRagIndex({ status: queued.status, error: null }, () => getRagSourceStatus(token, lecture.id), progress, undefined, signal)) {
          throw new Error('Indexeringsjobbet saknas. Försök indexera om källan.')
        }
        markReady()
      } catch (error) {
        if (signal.aborted) throw error
        setRagIndexError((current) => ({ ...current, [lecture.id]: error instanceof Error ? error.message : 'Okänt indexeringsfel.' }))
        setRagIndexStatusState((current) => ({ ...current, [lecture.id]: 'error' }))
        throw error
      }
    }, signal).finally(() => {
      ragIndexTasks.current.delete(lecture.id)
      ragIndexControllers.current.delete(lecture.id)
    })
    ragIndexTasks.current.set(lecture.id, task)
    return task
  }

  const value = useMemo<StudyLoopContextValue>(() => ({ // Samlar funktionerna som sidorna använder
    state,
    toast,
    dismissToast,
    showToast,
    deletingCourseId,
    deletingLectureId,
    ragIndexStatus,
    ragIndexError,
    ragIndexProgress,
    ragVisualStatus,
    ensureRagIndexed: (lectureId, signal, refresh, analyzeVisual) => { // Kontrollerar att vald PDF går att söka i
      const lecture = state.lectures.find((item) => item.id === lectureId)
      if (!lecture) return Promise.reject(new Error('PDF-källan finns inte längre.'))
      const selectedLecture = analyzeVisual ? { ...lecture, visualAnalysis: true } : lecture
      if (analyzeVisual && !lecture.visualAnalysis) commit((current) => ({ ...current, lectures: current.lectures.map((item) => item.id === lectureId ? { ...item, visualAnalysis: true } : item) }))
      return waitForAbort(indexRagLecture(selectedLecture, undefined, refresh, analyzeVisual), signal)
    },
    resumeRagIndexing: async (lectureIds) => { // Försöker indexera källor igen
      const ids = [...new Set(lectureIds)].slice(0, 50)
      const results = await Promise.allSettled(ids.map((id) => {
        const lecture = stateStore.current!.getSnapshot().lectures.find((item) => item.id === id)
        return lecture ? indexRagLecture(lecture, undefined, ragIndexStatus[id] === 'error', false, true) : Promise.reject(new Error('Källan saknas.'))
      }))
      const ready = results.filter((result) => result.status === 'fulfilled').length
      return { ready, failed: results.length - ready }
    },
    addCourse: (name) => { // Bekräftar kursens skapande först vid lyckad lagring
      const clean = name.trim()
      if (!clean) return false
      if (!commit((current) => ({ ...current, courses: [...current.courses, { id: createId(), name: clean, createdAt: new Date().toISOString(), status: 'ongoing' }] }))) return false
      showToast('success', 'Kursen skapades.')
      return true
    },
    updateCourseStatus: (id, status) => { // Ändrar kursens status
      if (!commit((current) => ({ ...current, courses: current.courses.map((course) => course.id === id ? { ...course, status } : course) }))) return false
      showToast('success', status === 'completed' ? 'Kursen markerades som avklarad.' : 'Kursen är pågående igen.')
    },
    deleteCourse: async (id) => { // Avbryter indexering innan dokument och metadata tas bort
      setDeletingCourseId(id)
      try {
        const lectureIds = stateStore.current!.getSnapshot().lectures.filter((lecture) => lecture.courseId === id && !lecture.notebookId).map((lecture) => lecture.id)
        lectureIds.forEach((lectureId) => { deletingSources.current.add(lectureId); ragIndexControllers.current.get(lectureId)?.abort() })
        await Promise.all(lectureIds.map((lectureId) => ragIndexTasks.current.get(lectureId)?.catch(() => undefined)))
        if (token) await Promise.all(lectureIds.map((lectureId) => deleteRagSource(token, lectureId)))
        await Promise.all(lectureIds.map((lectureId) => deletePdf(userId, lectureId)))
        if (!commit((current) => ({
          ...current,
          courses: current.courses.filter((course) => course.id !== id),
          folders: current.folders.filter((folder) => folder.courseId !== id),
          lectures: current.lectures.filter((lecture) => !lectureIds.includes(lecture.id)),
          reviewEvents: current.reviewEvents.filter((event) => !lectureIds.includes(event.lectureId)),
        }))) return
        lectureIds.forEach((lectureId) => indexedRagSources.current.delete(lectureId))
        setRagIndexStatusState((current) => {
          const next = { ...current }
          lectureIds.forEach((lectureId) => delete next[lectureId])
          return next
        })
        setRagIndexError((current) => { const next = { ...current }; lectureIds.forEach((lectureId) => delete next[lectureId]); return next })
        showToast('success', 'Kursen togs bort.')
      } catch {
        showToast('error', 'Det gick inte att ta bort kursen. Försök igen.')
      } finally {
        stateStore.current!.getSnapshot().lectures.filter((lecture) => lecture.courseId === id).forEach((lecture) => deletingSources.current.delete(lecture.id))
        setDeletingCourseId(null)
      }
    },
    addFolder: (courseId, name) => { // Skapar en mapp i kursen
      const clean = name.trim()
      if (!clean) return false
      if (!commit((current) => ({ ...current, folders: [...current.folders, { id: createId(), courseId, name: clean, createdAt: new Date().toISOString() }] }))) return false
      showToast('success', 'Mappen skapades.')
      return true
    },
    moveLecture: (lectureId, folderId) => commit((current) => ({ ...current, lectures: current.lectures.map((lecture) => lecture.id === lectureId ? { ...lecture, folderId } : lecture) })),
    addLecture: async (courseId, folderId, file, notebookId, preparedExtraction, options) => { // Kontrollerar och sparar PDF innan indexeringen börjar
      if (file.type !== 'application/pdf' && !(file.type === '' && /\.pdf$/i.test(file.name))) throw new Error('Endast PDF-filer stöds.')
      if (file.size > 25 * 1024 * 1024) throw new Error('PDF-filen är större än 25 MB.')
      let extracted = preparedExtraction
      if (cloudEnabled) extracted = { pages: 0, text: '', concepts: [], pageTexts: [] }
      else if (!extracted) {
        const { extractPdf } = await import('./lib/pdf')
        extracted = await extractPdf(file)
      }
      const id = createId()
      await savePdf(userId, id, file)
      const lecture = {
        id, courseId, folderId, ...(notebookId ? { notebookId } : {}), title: file.name.replace(/\.pdf$/i, ''), fileName: file.name,
        createdAt: new Date().toISOString(), pageCount: extracted.pages, extractedText: extracted.text,
        concepts: extracted.concepts, fileSize: file.size, visualAnalysis: options?.analyzeVisual === true,
      }
      const saved = commit((current) => ({ ...current, lectures: [lecture, ...current.lectures] }))
      if (!saved) {
        await deletePdf(userId, id)
        throw new Error('PDF-filen kunde inte sparas. Kontrollera lagringsutrymmet och försök igen.')
      }
      showToast('success', 'Föreläsningen laddades upp.')
      if (token) void indexRagLecture(lecture, extracted).catch((error) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        showToast('error', `PDF:en sparades men AI-indexeringen misslyckades: ${error instanceof Error ? error.message : 'försök igen från AI Center.'}`)
      })
      return id
    },
    renameLecture: (id, name) => { // Byter filnamn och uppdaterar sökindex
      const clean = name.trim().replace(/\.pdf$/i, '')
      if (!clean) return false
      const lecture = stateStore.current!.getSnapshot().lectures.find((item) => item.id === id)
      if (!lecture || deletingSources.current.has(id)) return false
      const renamed = { ...lecture, title: clean, fileName: `${clean}.pdf` }
      if (!commit((current) => ({ ...current, lectures: current.lectures.map((item) => item.id === id ? { ...item, title: clean, fileName: `${clean}.pdf` } : item) }))) return false
      indexedRagSources.current.delete(id)
      if (renamed && token) {
        const pending = ragIndexTasks.current.get(id)
        if (pending) void pending.catch(() => undefined).then(() => indexRagLecture(renamed, undefined, true)).catch(() => undefined)
        else void indexRagLecture(renamed, undefined, true).catch(() => undefined)
      }
      return true
    },
    deleteLecture: async (id) => { // Avbryter och tar bort dokumentet
      if (deletingSources.current.has(id)) return false
      deletingSources.current.add(id)
      ragIndexControllers.current.get(id)?.abort()
      setDeletingLectureId(id)
      try {
        await ragIndexTasks.current.get(id)?.catch(() => undefined)
        if (token) await deleteRagSource(token, id)
        indexedRagSources.current.delete(id)
        setRagIndexStatusState((current) => { const next = { ...current }; delete next[id]; return next })
        setRagIndexError((current) => { const next = { ...current }; delete next[id]; return next })
        setRagVisualStatus((current) => { const next = { ...current }; delete next[id]; return next })
        await deletePdf(userId, id)
        if (!commit((current) => ({ ...current, lectures: current.lectures.filter((lecture) => lecture.id !== id), reviewEvents: current.reviewEvents.filter((event) => event.lectureId !== id) }))) return false
        showToast('success', 'Föreläsningen togs bort.')
        return true
      } catch (error) {
        showToast('error', error instanceof Error ? error.message : 'Det gick inte att ta bort föreläsningen. Försök igen.')
        return false
      } finally {
        deletingSources.current.delete(id)
        setDeletingLectureId(null)
      }
    },
    saveStudySession: (courseId, minutes, notebookId) => { // Sparar studietid, inte ett mått på kunskap
      if (!Number.isFinite(minutes) || minutes <= 0) return false
      const session = { id: createId(), courseId, minutes, ...(notebookId ? { notebookId } : {}), createdAt: new Date().toISOString() }
      if (!commit((current) => ({ ...current, studySessions: [session, ...current.studySessions] }))) return false
      showToast('success', `${minutes} min studietid sparades.`)
      return true
    },
    resetStudySessions: () => {
      if (!state.studySessions.length) return
      if (!commit((current) => ({ ...current, studySessions: [] }))) return false
      showToast('success', 'Studietiden har återställts.')
    },
    addScheduleEvent: (title, courseId, date) => {
      const clean = title.trim()
      if (!clean || !date) return false
      const event = { id: createId(), courseId, title: clean, date, createdAt: new Date().toISOString() }
      if (!commit((current) => ({ ...current, scheduleEvents: [...current.scheduleEvents, event].sort((a, b) => a.date.localeCompare(b.date)) }))) return false
      showToast('success', 'Händelsen lades till.')
      return true
    },
    deleteScheduleEvent: (id) => {
      commit((current) => ({ ...current, scheduleEvents: current.scheduleEvents.filter((event) => event.id !== id) }))
    },
    completeOnboarding: (patch) => commit((current) => ({ ...current, ...patch, onboarded: true })),
    updateSettings: (patch) => commit((current) => ({ ...current, ...patch })),
    requestNotifications: async () => {
      if (!('Notification' in window)) return false
      try {
        const permission = await Notification.requestPermission()
        const enabled = permission === 'granted'
        commit((current) => ({ ...current, notificationsEnabled: enabled }))
        return enabled
      } catch {
        showToast('error', 'Det gick inte att aktivera notiser. Försök igen.')
        return false
      }
    },
  }), [state, toast, dismissToast, showToast, deletingCourseId, deletingLectureId, userId, token, ragIndexStatus, ragIndexError, ragIndexProgress, ragVisualStatus])

  // Erbjud import av äldre material bara när kontot är tomt och ännu inte frågat.
  const [legacyPrompt, setLegacyPrompt] = useState<AppState | null>(null)
  useEffect(() => {
    if (!state.onboarded) return
    if (state.courses.length > 0 || state.lectures.length > 0) return
    if (legacyImportMarker(userId)) return
    setLegacyPrompt(readLegacyState())
    // Kontrollera igen efter onboarding eller kontobyte, inte vid varje ändring.
  }, [state.onboarded, userId])
  const importLegacy = async () => { // Importerar äldre lokala data
    if (!legacyPrompt) return
    await migrateLegacyPdfs(userId, legacyPrompt.lectures.map((l) => l.id))
    const merge = <T extends {id:string}>(current:T[],incoming:T[]) => [...current,...incoming.filter((item)=>!current.some((existing)=>existing.id===item.id))]
    commit((current)=>({
      ...current,
      courses: merge(current.courses,legacyPrompt.courses),
      folders: merge(current.folders,legacyPrompt.folders),
      lectures: merge(current.lectures,legacyPrompt.lectures),
      reviewEvents: merge(current.reviewEvents,legacyPrompt.reviewEvents),
      studySessions: merge(current.studySessions,legacyPrompt.studySessions),
      scheduleEvents: merge(current.scheduleEvents,legacyPrompt.scheduleEvents),
    }))
    setLegacyImportMarker(userId, 'imported')
    setLegacyPrompt(null)
    showToast('success', 'Det gamla materialet har förts över till ditt konto.')
  }
  const declineLegacy = () => { // Hoppar över äldre data
    setLegacyImportMarker(userId, 'declined')
    setLegacyPrompt(null)
  }

  if (!state.onboarded) {
    return <StudyLoopContext.Provider value={value}>
      <Suspense fallback={pageLoading}><Onboarding /></Suspense>
    </StudyLoopContext.Provider>
  }

  return <StudyLoopContext.Provider value={value}>
    <Suspense fallback={pageLoading}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/courses" element={<Courses />} />
          <Route path="/courses/:id" element={<CourseDetail />} />
          <Route path="/ai-center" element={<AICenter />} />
          <Route path="/mindmap/:lectureId" element={<Mindmap />} />
          <Route path="/schedule" element={<Schedule />} />
          <Route path="/progress" element={<Progress />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Dashboard />} />
        </Route>
      </Routes>
    </Suspense>
    {legacyPrompt && <LegacyImportPrompt legacyState={legacyPrompt} onImport={importLegacy} onDecline={declineLegacy} />}
  </StudyLoopContext.Provider>
}

// Visar inloggningen eller appen beroende på om en användare är inloggad.
function AuthGate() { // Väljer vy utifrån inloggning
  const { user, loading } = useAuth()
  const { pathname } = useLocation()
  if (loading) return <div className="auth-loading" role="status">Laddar…</div>
  // Återställningslänken måste fungera även när Supabase har skapat en session.
  if (pathname === '/reset-password') return <Auth />
  if (!user) return <Auth />
  return <CloudStorageGate key={user.id} userId={user.id} authOwner={user.authUserId??undefined}><StudyLoopApp userId={user.id} /></CloudStorageGate>
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter><AuthProvider><Suspense fallback={pageLoading}><AuthGate /></Suspense></AuthProvider></BrowserRouter>
)
