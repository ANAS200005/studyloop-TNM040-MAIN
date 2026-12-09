import {studioTools,studioPrompt,type StudioToolId,type StudioOptions} from '../lib/studio' // Notebookar, källor och AI-chatt
import {studyStarters,studyStarterQuestion} from '../lib/studyStarters'
import {filterNotebooks,notebookCourseIds} from '../lib/notebookFilters'
import {StudioOptionsModal} from '../components/StudioOptionsModal'
import {CONTINUE_ANSWER,questionHistory} from '../lib/chatContinuation'
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useStudyLoop } from '../study-loop-context'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { PageHelp } from '../components/PageHelp'
import { PdfBatchUploadModal } from '../components/PdfBatchUploadModal'
import { AssistantMarkdown } from '../components/AssistantMarkdown'
import { useAuth } from '../auth-context'
import { getPdf } from '../lib/storage'
import { useChatScroll } from '../lib/useChatScroll'
import { cloudEnabled, notifyCloudChange } from '../lib/cloudRuntime'
import {readAppCache,writeAppCache,flushAppCache} from '../lib/cloudCache'
import { exerciseNumber } from '../lib/exerciseReference'
import { askRag, type RagCitation, type RagConversationTurn, type RagPageReading } from '../lib/rag'
import { createId, formatDateTime } from '../lib/format'
import { normalizeNotebooks, mergeNotebookLists, nextNotebookTimestamp, notebookSourceLectures, notebookSourceScopes, selectedNotebookSources, type ChatMessage, type Notebook } from '../lib/notebooks'
import {sourcePolicy} from '../lib/questionSources'
import {cloudFiles} from '../lib/cloudRuntime'

type CitationViewerState = { citation: RagCitation; pdfUrl?: string; loading: boolean; excerptLabel?: string } // Samlar uppgifter för visning av källhänvisningen
type AiCenterOutletContext = { aiSidebarOpen: boolean; toggleAiSidebar: () => void }
const NOTEBOOK_ONLY_SCOPE = '__current_notebook_only__'

function deletedNotebookIds(storageKey: string): Set<string> { // Läser borttagna notebook-ID:n
  try { return new Set(JSON.parse(readAppCache(`${storageKey}:deleted`) ?? '[]') as string[]) } catch { return new Set() }
}

const questionOptions = [
  { label: 'Steg för steg', prompt: 'Förklara det vi diskuterar steg för steg med ett konkret exempel.' },
  { label: 'Jämförelse', prompt: 'Jämför de viktigaste begreppen i en tabell och förklara skillnaderna.' },
  { label: 'Diagram', prompt: 'Illustrera det vi diskuterar med ett tydligt Mermaid-diagram och förklara sambanden.' },
  { label: 'Kodexempel', prompt: 'Visa ett litet kodexempel för det vi diskuterar och förklara hur det fungerar.' },
  { label: 'Övning', prompt: 'Ge mig en övningsfråga om det vi diskuterar. Vänta med facit tills jag har försökt svara.' },
]

export function AICenter() { // Visar arbetsytan för AI-studier
  const { state, addLecture, renameLecture, deleteLecture, deletingLectureId, ensureRagIndexed, resumeRagIndexing, showToast, ragIndexStatus, ragIndexError, ragIndexProgress, ragVisualStatus } = useStudyLoop()
  const { token, user } = useAuth()
  const { aiSidebarOpen, toggleAiSidebar } = useOutletContext<AiCenterOutletContext>()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeNotebookId = searchParams.get('notebook')
  const [notebookCourseFilter,setNotebookCourseFilter]=useState('')
  const [notebookQuery,setNotebookQuery]=useState('')
  const [notebookSort,setNotebookSort]=useState('recent')
  const notebookStorageKey = `studyloop-ai-notebooks:${user?.id ?? 'guest'}`
  const [notebooks, setNotebooks] = useState<Notebook[]>(() => {
    try { return normalizeNotebooks(JSON.parse(readAppCache(`studyloop-ai-notebooks:${user?.id ?? 'guest'}`) ?? '[]')) } catch { return [] }
  })
  const filteredNotebooks = useMemo(() => filterNotebooks(notebooks,state.courses,state.lectures,state.courses.some(c=>c.id===notebookCourseFilter)||notebookCourseFilter==='unassigned'?notebookCourseFilter:'',notebookQuery,notebookSort), [notebooks,state.courses,state.lectures,notebookCourseFilter,notebookQuery,notebookSort])
  const [creatingNotebook, setCreatingNotebook] = useState(false) // Håller formulärets val tills notebooken sparats
  const [notebookName, setNotebookName] = useState('')
  const [uploadCourseId, setUploadCourseId] = useState('')
  const [uploadFolderId, setUploadFolderId] = useState('')
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[] | null>(null)
  const [resumingIndexes, setResumingIndexes] = useState(false)
  const [notebookCourses, setNotebookCourses] = useState<Set<string>>(() => new Set())
  const [notebookSources, setNotebookSources] = useState<Set<string>>(() => new Set())
  const courseEntryHandled=useRef('')
  useEffect(()=>{ // Öppnar en ny notebook från vald kurs
    const requestedCourse=searchParams.get('newCourse')
    if(!requestedCourse||activeNotebookId)return
    const course=state.courses.find(item=>item.id===requestedCourse)
    if(!course)return
    const folderId=searchParams.get('folder')
    const entry=`${requestedCourse}:${folderId??''}`
    if(courseEntryHandled.current===entry)return
    courseEntryHandled.current=entry
    const folder=state.folders.find(item=>item.id===folderId&&item.courseId===course.id)
    const sources=state.lectures.filter(item=>item.courseId===course.id&&!item.notebookId&&(!folder||item.folderId===folder.id)).slice(0,50)
    setNotebookName(folder?`${course.name} – ${folder.name}`:course.name)
    setNotebookCourses(new Set([course.id]))
    setNotebookSources(new Set(sources.map(item=>item.id)))
    setUploadCourseId(course.id)
    setUploadFolderId(folder?.id??'')
    setCreatingNotebook(true)
  },[searchParams,activeNotebookId,state.courses,state.folders,state.lectures])
  const wideLayout = typeof window !== 'undefined' && window.matchMedia('(min-width: 1025px)').matches // Anpassar panelerna efter skärmbredd
  const [sourcesOpen, setSourcesOpen] = useState(wideLayout)
  const [studioOpen, setStudioOpen] = useState(wideLayout)
  const [selectedSources, setSelectedSources] = useState<Set<string>>(() => new Set())
  const [search, setSearch] = useState('')
  const [courseId, setCourseId] = useState(state.courses[0]?.id ?? '')
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Välkommen till AI Center. Välj upp till 50 PDF-källor och ställ en fråga. Svaren bygger på hämtade textstycken och visar klickbara källor.',
    },
  ])
  const [selectedTool, setSelectedTool] = useState<string | null>(null)
  const [studioConfig,setStudioConfig]=useState<StudioToolId|null>(null)
  const [renameLectureId, setRenameLectureId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [sourceMenuId, setSourceMenuId] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [olderMessages,setOlderMessages]=useState(false)
  const [loadingHistory,setLoadingHistory]=useState(false)
  useEffect(()=>{ // Läser sparad chatthistorik
    let active=true
    setOlderMessages(false)
    const load=user?cloudFiles(user.id)?.loadMessages:undefined
    if(user&&activeNotebookId&&load){
      setLoadingHistory(true)
      void load(activeNotebookId).then((more)=>{if(active)setOlderMessages(more)}).catch(()=>{if(active)showToast('error','Chatthistoriken kunde inte hämtas.')}).finally(()=>{if(active)setLoadingHistory(false)})
    }else setLoadingHistory(false)
    return()=>{active=false}
  },[activeNotebookId,user,showToast])
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [citationViewer, setCitationViewer] = useState<CitationViewerState | null>(null)
  const [sourceWidth, setSourceWidth] = useState(285)
  const [studioWidth, setStudioWidth] = useState(290)
  const sourceDrag = useRef<{ startX: number; startWidth: number } | null>(null)
  const studioDrag = useRef<{ startX: number; startWidth: number } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const chatScroll = useChatScroll(activeNotebookId, messages, selectedTool)
  const activeNotebookIdRef = useRef(activeNotebookId)
  const activeRequestRef = useRef<{ chatId: string | null; responseId: string; controller: AbortController; partial?: string } | null>(null)
  const privacyLogout=useRef(false)
  useEffect(()=>{ // Avbryter AI-anrop vid utloggning
    const stop=()=>{privacyLogout.current=true;activeRequestRef.current?.controller.abort();activeRequestRef.current=null}
    window.addEventListener('studyloop-privacy-logout',stop)
    return()=>window.removeEventListener('studyloop-privacy-logout',stop)
  },[])
  const citationRequestId = useRef(0)
  const sourceMenuRef = useRef<HTMLDivElement>(null)

  activeNotebookIdRef.current = activeNotebookId

  const updateChatMessages = (chatId: string | null, updater: (items: ChatMessage[]) => ChatMessage[]) => { // Uppdaterar rätt samtal även om användaren byter notebook
    if (activeNotebookIdRef.current === chatId) setMessages(updater)
    if (chatId) setNotebooks((current) => current.map((notebook) => notebook.id === chatId
      ? { ...notebook, messages: updater(notebook.messages), updatedAt: nextNotebookTimestamp(notebook.updatedAt) }
      : notebook))
  }

  useEffect(() => { // Sparar notebookar utan att återställa raderade poster
    try {
      const stored = normalizeNotebooks(JSON.parse(readAppCache(notebookStorageKey) ?? '[]'))
      const deleted = deletedNotebookIds(notebookStorageKey)
      const serialized = JSON.stringify(mergeNotebookLists(stored, notebooks).filter((item) => !deleted.has(item.id)))
      if (serialized !== readAppCache(notebookStorageKey)) { writeAppCache(notebookStorageKey, serialized); if (user) notifyCloudChange(user.id) }
    } catch { showToast('error', 'Notebookarna kunde inte sparas i webbläsaren.') }
  }, [notebookStorageKey, notebooks, showToast])

  useEffect(() => { // Tar emot ändringar från lagringen
    const onStorage = (event: StorageEvent) => {
      if (event.key !== notebookStorageKey && event.key !== `${notebookStorageKey}:deleted`) return
      try {
        const deleted = deletedNotebookIds(notebookStorageKey)
        const latest = normalizeNotebooks(JSON.parse(readAppCache(notebookStorageKey) ?? '[]'))
        setNotebooks((current) => {
          const merged = mergeNotebookLists(current, latest).filter((item) => !deleted.has(item.id))
          return JSON.stringify(merged) === JSON.stringify(current) ? current : merged
        })
      } catch { /* Ignore malformed cross-tab storage. */ }
    }
    window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
  }, [notebookStorageKey])

  useEffect(() => { // Nollställer tillfälliga chattfält
    setDraft('')
    setEditingMessageId(null)
    setSelectedTool(null)
    citationRequestId.current += 1
    setCitationViewer(null)
    const activeRequest = activeRequestRef.current
    if (activeRequest && activeRequest.chatId !== activeNotebookId) {
      activeRequest.controller.abort()
      updateChatMessages(activeRequest.chatId, (items) => items.map((message) => message.id === activeRequest.responseId
        ? { ...message, text: activeRequest.partial ? `${activeRequest.partial}\n\n*Svaret avbröts när du lämnade chatten.*` : 'Svaret avbröts när du lämnade chatten.' }
        : message))
      activeRequestRef.current = null
      setSending(false)
    }
    if (!activeNotebookId) {
      setMessages([{ id: 'welcome', role: 'assistant', text: 'Välkommen till AI Center. Välj PDF-källor och ställ en fråga.' }])
      setSelectedSources(new Set())
      if(!searchParams.get('newCourse'))setNotebookCourses(new Set())
      return
    }
    const notebook = notebooks.find((item) => item.id === activeNotebookId)
    if (!notebook) {
      setSearchParams({}, { replace: true })
      return
    }
    setMessages(notebook.messages)
    setSelectedSources(new Set(notebook.sourceIds))
    setNotebookCourses(new Set(notebook.courseIds))
  // A notebook is loaded only when navigation changes, not on every saved message.
  }, [activeNotebookId])

  useEffect(() => { // Kontrollerar att aktiv notebook fortfarande finns
    if (!activeNotebookId) return
    const notebook = notebooks.find((item) => item.id === activeNotebookId)
    if (!notebook) {
      setSearchParams({}, { replace: true })
      return
    }
    setMessages(notebook.messages)
  }, [activeNotebookId, notebooks, setSearchParams])

  useEffect(() => () => { // Avslutar pågående anrop när vyn lämnas
    if(privacyLogout.current)return
    const active = activeRequestRef.current
    if (!active) return
    active.controller.abort()
    activeRequestRef.current = null
    // The component is leaving the route: persist the interruption without setting unmounted state.
    try {
      const stored = normalizeNotebooks(JSON.parse(readAppCache(notebookStorageKey) ?? '[]'))
      const deleted = deletedNotebookIds(notebookStorageKey)
      const interrupted = stored.filter((notebook) => !deleted.has(notebook.id)).map((notebook) => notebook.id === active.chatId
        ? { ...notebook, updatedAt: nextNotebookTimestamp(notebook.updatedAt), messages: notebook.messages.map((message) => message.id === active.responseId
          ? { ...message, text: active.partial ? `${active.partial}\n\n*Svaret avbröts när du lämnade chatten.*` : 'Svaret avbröts när du lämnade chatten.' }
          : message) }
        : notebook)
      writeAppCache(notebookStorageKey, JSON.stringify(interrupted))
      if (user) notifyCloudChange(user.id)
    } catch { /* Preserve the existing history if browser storage is unavailable. */ }
  }, [notebookStorageKey])

  const openCitation = async (citation: RagCitation, excerptLabel = 'Text som stöder svaret') => { // Öppnar sidan som stöder svaret
    const requestId = ++citationRequestId.current
    setCitationViewer({ citation, loading: true, excerptLabel })
    if (!user) {
      setCitationViewer({ citation, loading: false, excerptLabel })
      return
    }
    try {
      const file = await getPdf(user.id, citation.sourceId)
      if (requestId !== citationRequestId.current) return
      if (!file) {
        setCitationViewer({ citation, loading: false, excerptLabel })
        showToast('error', cloudEnabled?'PDF-filen kunde inte hämtas från ditt konto. Kontrollera synkroniseringen.':'PDF-filen finns inte längre i den här webbläsarens lokala lagring.')
        return
      }
      setCitationViewer({ citation, pdfUrl: URL.createObjectURL(file), loading: false, excerptLabel })
    } catch {
      if (requestId === citationRequestId.current) {
        setCitationViewer({ citation, loading: false, excerptLabel })
        showToast('error', 'Det gick inte att öppna PDF-filen från lokal lagring.')
      }
    }
  }

  const closeCitation = () => { // Stänger källvyn
    citationRequestId.current += 1
    setCitationViewer(null)
  }

  const openLecturePdf = (lecture: (typeof state.lectures)[number]) => {
    void openCitation({ id: lecture.id, sourceId: lecture.id, fileName: lecture.fileName, title: lecture.title, pageNumber: 1, excerpt: lecture.extractedText.slice(0, 3000) }, 'Förhandsvisning av PDF')
  }

  const submitRename = (event: FormEvent<HTMLFormElement>) => { // Sparar nytt namn
    event.preventDefault()
    if (!renameLectureId || !renameValue.trim()) return
    const renamedTitle = renameValue.trim().replace(/\.pdf$/i, '')
    const renamedFileName = `${renamedTitle}.pdf`
    if (!renameLecture(renameLectureId, renamedTitle)) return
    const updateCitationNames = (items: ChatMessage[]) => items.map((message) => ({
      ...message,
      citations: message.citations?.map((citation) => citation.sourceId === renameLectureId ? { ...citation, title: renamedTitle, fileName: renamedFileName } : citation),
    }))
    setMessages((current) => updateCitationNames(current))
    setNotebooks((current) => current.map((notebook) => notebook.sourceIds.includes(renameLectureId)
      ? { ...notebook, messages: updateCitationNames(notebook.messages), updatedAt: nextNotebookTimestamp(notebook.updatedAt) }
      : notebook))
    setRenameLectureId(null)
    setRenameValue('')
    showToast('success', 'Källan fick ett nytt namn.')
  }

  const removeSource = async (lecture: (typeof state.lectures)[number]) => {
    if (!window.confirm(`Ta bort källan "${lecture.title}"? Den tas också bort från notebookar som använder den.`)) return
    if (selectedSources.has(lecture.id) && activeRequestRef.current) stopQuestion()
    if (!await deleteLecture(lecture.id)) return
    setSelectedSources((current) => { const next = new Set(current); next.delete(lecture.id); return next })
    setNotebooks((current) => current.map((notebook) => notebook.sourceIds.includes(lecture.id)
      ? { ...notebook, sourceIds: notebook.sourceIds.filter((id) => id !== lecture.id), updatedAt: nextNotebookTimestamp(notebook.updatedAt) }
      : notebook))
    setSourceMenuId(null)
  }

  const reindexSource = (lecture: (typeof state.lectures)[number], analyzeVisual = false) => {
    setSourceMenuId(null)
    void ensureRagIndexed(lecture.id, undefined, true, analyzeVisual).then(
      () => showToast('success', `AI-indexeringen av ${lecture.title} är klar.`),
      (error) => showToast('error', error instanceof Error ? error.message : 'Det gick inte att indexera om källan.'),
    )
  }

  const toggleSources = () => { // Visar eller döljer källpanelen
    setSourcesOpen((open) => !open)
    if (window.matchMedia('(max-width: 1024px)').matches) setStudioOpen(false)
  }
  const toggleStudio = () => { // Visar eller döljer studiopanelen
    setStudioOpen((open) => !open)
    if (window.matchMedia('(max-width: 1024px)').matches) setSourcesOpen(false)
  }

  useEffect(() => { // Visar bara en sidopanel åt gången på mindre skärmar
    const keepMobilePanelsExclusive = () => {
      if (window.matchMedia('(max-width: 1024px)').matches && sourcesOpen && studioOpen) setStudioOpen(false)
    }
    window.addEventListener('resize', keepMobilePanelsExclusive)
  return () => window.removeEventListener('resize', keepMobilePanelsExclusive)
  }, [sourcesOpen, studioOpen])

  useEffect(() => { // Frigör PDF-länken när källvyn stängs
    const url = citationViewer?.pdfUrl
  return () => { if (url) URL.revokeObjectURL(url) }
  }, [citationViewer?.pdfUrl])

  useEffect(() => { // Behåller endast giltiga källor
    setSelectedSources((current) => {
      const validIds = new Set(state.lectures.map((lecture) => lecture.id))
      if (activeNotebookId) {
        const notebookSourceIds = new Set(notebooks.find((item) => item.id === activeNotebookId)?.sourceIds ?? [])
        return new Set([...notebookSourceIds].filter((id) => validIds.has(id)))
      }
      const next = new Set([...current].filter((id) => validIds.has(id)))
      state.lectures.filter((lecture) => !lecture.notebookId).slice(0, 50).forEach((lecture) => {
        if (!current.has(lecture.id)) next.add(lecture.id)
      })
      return new Set([...next].slice(0, 50))
    })
  }, [activeNotebookId, notebooks, state.lectures])

  useEffect(() => { // Väljer en befintlig kurs
    if (courseId === NOTEBOOK_ONLY_SCOPE && activeNotebookId) return
    if (!state.courses.some((course) => course.id === courseId)) {
      setCourseId(state.courses[0]?.id ?? '')
    }
  }, [activeNotebookId, courseId, state.courses])

  useEffect(() => { // Stänger källmenyn med Escape eller klick utanför
    if (!sourceMenuId) return
    const closeMenu = (event: Event) => {
      if (event instanceof globalThis.KeyboardEvent && event.key === 'Escape') { setSourceMenuId(null); return }
      if (event instanceof globalThis.MouseEvent && event.target instanceof Node && !sourceMenuRef.current?.contains(event.target)) setSourceMenuId(null)
    }
    document.addEventListener('mousedown', closeMenu)
    document.addEventListener('keydown', closeMenu)
  return () => { document.removeEventListener('mousedown', closeMenu); document.removeEventListener('keydown', closeMenu) }
  }, [sourceMenuId])

  const availableSourceLectures = useMemo(() => notebookSourceLectures(notebooks.find((item) => item.id === activeNotebookId), state.lectures), [activeNotebookId, notebooks, state.lectures])
  const visibleLectures = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('sv-SE')
    return availableSourceLectures.filter((lecture) => {
      const course = state.courses.find((item) => item.id === lecture.courseId)
      return !query || `${lecture.title} ${lecture.fileName} ${course?.name ?? ''}`.toLocaleLowerCase('sv-SE').includes(query)
    })
  }, [availableSourceLectures, search, state.courses])

  const sharedCourseLectures = state.lectures.filter((lecture) => !lecture.notebookId)
  const pickerLectures = sharedCourseLectures.filter((lecture) => notebookCourses.size === 0 || notebookCourses.has(lecture.courseId))
  const failedSourceIds = visibleLectures.filter((lecture) => ragIndexStatus[lecture.id] === 'error').map((lecture) => lecture.id)
  const selectedLectureCount = availableSourceLectures.filter((lecture) => selectedSources.has(lecture.id)).length
  const activeSourceItems = selectedNotebookSources(notebooks.find((item)=>item.id===activeNotebookId),state.lectures,selectedSources)
  const selectedConceptCount = state.lectures
    .filter((lecture) => selectedSources.has(lecture.id) && (!lecture.notebookId || lecture.notebookId === activeNotebookId))
    .reduce((total, lecture) => total + lecture.concepts.length, 0)

  const resumeSources = async () => { // Återupptar arbetet med källorna
    if (resumingIndexes) return
    const ids = (failedSourceIds.length ? failedSourceIds : selectedSources.size ? [...selectedSources] : visibleLectures.map((lecture) => lecture.id)).slice(0, 50)
    if (!ids.length) return
    setResumingIndexes(true)
    try {
      const result = await resumeRagIndexing(ids)
      showToast(result.failed ? 'error' : 'success', result.failed
        ? `${result.ready} källor är klara. ${result.failed} kunde inte indexeras; se felmeddelandet vid filen.`
        : `${result.ready} källor är redo för AI-frågor.`)
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Indexeringen kunde inte återupptas. Försök igen.')
    } finally { setResumingIndexes(false) }
  }

  const toggleSource = (lectureId: string) => { // Väljer eller avmarkerar en källa
    if (!selectedSources.has(lectureId) && selectedSources.size >= 50) {
      showToast('error', 'Högst 50 källor kan väljas per fråga.')
      return
    }
    setSelectedSources((current) => {
      const next = new Set(current)
      if (next.has(lectureId)) next.delete(lectureId)
      else next.add(lectureId)
      return next
    })
    setNotebooks((current) => current.map((notebook) => {
      if (notebook.id !== activeNotebookId) return notebook
      const sourceIds = selectedSources.has(lectureId) ? notebook.sourceIds.filter((id) => id !== lectureId) : [...notebook.sourceIds, lectureId].slice(0, 50)
      return { ...notebook, sourceScopes: notebookSourceScopes(notebook, state.lectures), sourceIds, courseIds: [...new Set(state.lectures.filter((lecture) => sourceIds.includes(lecture.id)).map((lecture) => lecture.courseId))], updatedAt: nextNotebookTimestamp(notebook.updatedAt) }
    }))
  }

  const selectAllSources = () => { // Väljer alla källor
    setSelectedSources((current) => {
      const next = availableSourceLectures.some((lecture)=>current.has(lecture.id))
        ? new Set<string>()
        : new Set(availableSourceLectures.slice(0, 50).map((lecture) => lecture.id))
      setNotebooks((items) => items.map((notebook) => notebook.id === activeNotebookId
        ? { ...notebook, sourceScopes: notebookSourceScopes(notebook, state.lectures), sourceIds: [...next], courseIds: [...new Set(state.lectures.filter((lecture) => next.has(lecture.id)).map((lecture) => lecture.courseId))], updatedAt: nextNotebookTimestamp(notebook.updatedAt) }
        : notebook))
      return next
    })
  }

  const selectOnlySource = (lectureId: string) => { // Väljer en enda källa
    if(activeRequestRef.current) stopQuestion()
    setSelectedSources(new Set([lectureId]))
    setNotebooks((items)=>items.map((notebook)=>notebook.id===activeNotebookId
      ? {...notebook,sourceScopes:notebookSourceScopes(notebook,state.lectures),sourceIds:[lectureId],courseIds:[...new Set(state.lectures.filter((lecture)=>lecture.id===lectureId).map((lecture)=>lecture.courseId))],updatedAt:nextNotebookTimestamp(notebook.updatedAt)}
      : notebook))
    setSourceMenuId(null)
  }

  const uploadSource = async (event: ChangeEvent<HTMLInputElement>) => { // Tar emot vald fil
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!files.length) return
    const notebookOnly = courseId === NOTEBOOK_ONLY_SCOPE && Boolean(activeNotebookId) && !creatingNotebook
    const storageCourseId = notebookOnly ? state.courses[0]?.id ?? '' : creatingNotebook ? uploadCourseId : courseId
    if (!storageCourseId || storageCourseId === NOTEBOOK_ONLY_SCOPE) {
      showToast('error', 'Skapa eller v\u00e4lj en kurs innan du l\u00e4gger till en k\u00e4lla.')
      return
    }
    const notebookSourceCount = creatingNotebook ? notebookSources.size : activeNotebookId ? selectedSources.size : 0
    if (notebookSourceCount + files.length > 50) {
      showToast('error', `Notebooken kan inneh\u00e5lla h\u00f6gst 50 k\u00e4llor. Du kan l\u00e4gga till ${Math.max(0, 50 - notebookSourceCount)} fil(er) till.`)
      return
    }
    setPendingUploadFiles(files)
  }

  const uploadSelectedPdf = async (file: File, analyzeVisual: boolean) => { // Laddar upp vald PDF
    const notebookOnly = courseId === NOTEBOOK_ONLY_SCOPE && Boolean(activeNotebookId) && !creatingNotebook
    const storageCourseId = notebookOnly ? state.courses[0]?.id ?? '' : creatingNotebook ? uploadCourseId : courseId
    const sourceId = await addLecture(storageCourseId, creatingNotebook ? uploadFolderId || null : null, file, notebookOnly ? activeNotebookId ?? undefined : undefined, undefined, { analyzeVisual })
    if (creatingNotebook) {
      setNotebookSources((current) => new Set([...current, sourceId]))
    } else if (activeNotebookId && selectedSources.size < 50) {
      setSelectedSources((current) => new Set([...current, sourceId]))
      setNotebooks((current) => current.map((notebook) => notebook.id === activeNotebookId
        ? { ...notebook, sourceIds: [...new Set([...notebook.sourceIds, sourceId])].slice(0, 50), courseIds: [...new Set([...notebook.courseIds, storageCourseId])], updatedAt: nextNotebookTimestamp(notebook.updatedAt) }
        : notebook))
    }
  }
  const sendQuestion = async (question: string, studioTool?:StudioToolId,continuationMessage?:ChatMessage,studioOptions?:StudioOptions) => { // Skickar frågan med valda källor
    if (sending) return
    if(continuationMessage && continuationMessage.id!==messages.at(-1)?.id)return
    const clean = question.trim()
    if (!clean) return
    if (!token || !user) { showToast('error', 'Din inloggning saknas. Logga in igen och f\u00f6rs\u00f6k p\u00e5 nytt.'); return }
    const chatId = activeNotebookId
    const editingId=continuationMessage?null:editingMessageId
    const userMessageId = editingId ?? createId()
    const responseId = createId()
    const controller = new AbortController()
    const continuing=Boolean(continuationMessage)
    const policy=continuing?'ready':sourcePolicy(clean,Boolean(studioTool))
    const sourceIds = continuing?(continuationMessage?.sourceIds??activeSourceItems.map(lecture=>lecture.id)).filter(id=>availableSourceLectures.some(lecture=>lecture.id===id)):policy==='none'?[]:activeSourceItems.map((lecture)=>lecture.id)
    if(continuing && continuationMessage?.sourceIds?.some(id=>!sourceIds.includes(id))){showToast('error','En källa från det ursprungliga svaret saknas i notebooken. Återställ källan innan du fortsätter svaret.');return}
    const editIndex = editingId ? messages.findIndex((message) => message.id === editingId) : -1
    const priorMessages = editingId && editIndex >= 0 ? messages.slice(0, editIndex) : messages
    const position=editingId&&editIndex>=0?messages[editIndex].position??editIndex:(priorMessages.at(-1)?.position??priorMessages.length-1)+1
    const history: RagConversationTurn[] = questionHistory(priorMessages,continuing)
    updateChatMessages(chatId, (current) => [
      ...(editingId && current.some((message) => message.id === editingId) ? current.slice(0, current.findIndex((message) => message.id === editingId)) : current),
      { id: userMessageId, role: 'user', text: clean, createdAt: Date.now(),position },
      { id: responseId, role: 'assistant', text: sourceIds.length
        ? sourceIds.some((sourceId) => ragIndexStatus[sourceId] === 'indexing')
          ? 'Väntar på att PDF-indexeringen ska bli klar…'
          : 'Kontrollerar kursmaterialet och formulerar ett svar…'
        : 'Formulerar ett svar…', createdAt: Date.now(),position:position+1,sourceIds,studioTool,studioOptions },
    ])
    setDraft('')
    setEditingMessageId(null)
    setSelectedTool(null)
    setSending(true)
    activeRequestRef.current = { chatId, responseId, controller }
    const slowNotice = window.setTimeout(() => {
      updateChatMessages(chatId, (items) => items.map((message) => message.id === responseId
        ? { ...message, text: 'Jag arbetar fortfarande med svaret. Du kan stoppa det eller l\u00e4mna chatten.' }
        : message))
    }, 20_000)
    setNotebooks((current) => current.map((notebook) => notebook.id === chatId
      ? { ...notebook, updatedAt: nextNotebookTimestamp(notebook.updatedAt), sourceIds: [...selectedSources], courseIds: [...new Set(state.lectures.filter((lecture) => selectedSources.has(lecture.id)).map((lecture) => lecture.courseId))] }
      : notebook))
    try {
      if (sourceIds.length && policy==='wait') {
        await Promise.all(sourceIds.map((sourceId) => ensureRagIndexed(sourceId, controller.signal)))
      }
      const exerciseQuestion = studioTool || continuing ? clean : exerciseNumber(clean) !== null ? clean
        : clean.length < 160 && /\b(den|det|igen|steg|lösningen|svaret)\b/i.test(clean) ? [...history].reverse().find((turn) => turn.role === 'user' && exerciseNumber(turn.content) !== null)?.content ?? clean : clean
      if (exerciseNumber(exerciseQuestion) !== null && sourceIds.length) {
        updateChatMessages(chatId, (items) => items.map((message) => message.id === responseId ? { ...message, text: 'Letar upp uppgiften och läser originalsidan…' } : message))
      }
      let pageReadingFailed=false
      let pageReadings: RagPageReading[] = []
      if (exerciseNumber(exerciseQuestion) !== null && sourceIds.length > 0) {
        const { readExercisePage, ExerciseAmbiguityError } = await import('../lib/exerciseReading')
        pageReadings = await readExercisePage(user.id, token, exerciseQuestion, state.lectures.filter((lecture) => sourceIds.includes(lecture.id)), controller.signal).catch((error) => {
          controller.signal.throwIfAborted()
          // En tvetydig uppgift behöver förtydligas; bildfel ska inte stoppa RAG.
          if (error instanceof ExerciseAmbiguityError) throw error
          pageReadingFailed=true
          updateChatMessages(chatId,(items)=>items.map(message=>message.id===responseId?{...message,text:'Sidbilden kunde inte läsas i tid. Söker vidare i det indexerade kursmaterialet…'}:message))
          console.warn('Visuell uppgiftsläsning kunde inte slutföras; fortsätter med RAG.', error instanceof Error ? error.message : 'Okänt fel')
          return []
        })
      }
      const result = await askRag(token, clean, sourceIds, controller.signal, history, (update) => {
        if (controller.signal.aborted || activeRequestRef.current?.controller !== controller) return
        window.clearTimeout(slowNotice)
        activeRequestRef.current.partial = update.answer
        updateChatMessages(chatId, (items) => items.map((message) => message.id === responseId ? { ...message, text: update.answer, citations: update.citations } : message))
      }, pageReadings,studioTool,continuing,studioOptions)
      updateChatMessages(chatId, (items) => items.map((message) => message.id === responseId ? { ...message, text: result.answer+(pageReadingFailed?'\n\n*Originalsidans bild kunde inte verifieras i detta försök. Svaret bygger på tillgänglig indexerad text; kontrollera uppgiftens formler mot PDF:en.*':''), citations: result.citations,truncated:result.truncated===true,canContinue:result.truncated===true } : message))
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return
      const message = error instanceof Error ? error.message : 'RAG-fr\u00e5gan misslyckades.'
      const partial = activeRequestRef.current?.controller === controller ? activeRequestRef.current.partial : undefined
      updateChatMessages(chatId, (items) => items.map((item) => item.id === responseId ? { ...item, canContinue:Boolean(partial), text: (partial ? `${partial}\n\n*Svaret avbröts.*\n\n` : '') + 'Kunde inte besvara fr\u00e5gan: ' + message } : item))
    } finally {
      window.clearTimeout(slowNotice)
      if (activeRequestRef.current?.controller === controller) { activeRequestRef.current = null; setSending(false) }
    }
  }

  const stopQuestion = () => { // Avbryter AI-svaret
    const active = activeRequestRef.current
    if (!active) return
    active.controller.abort()
    updateChatMessages(active.chatId, (items) => items.map((message) => message.id === active.responseId ? { ...message, text: active.partial ? `${active.partial}\n\n*Du avbröt svaret.*` : 'Du avbr\u00f6t svaret.' } : message))
    activeRequestRef.current = null
    setSending(false)
  }

  const editQuestion = (message: ChatMessage) => { // Öppnar tidigare fråga för ändring
    if (sending) return
    setDraft(message.text)
    setEditingMessageId(message.id)
    document.querySelector<HTMLTextAreaElement>('.ai-composer textarea')?.focus()
  }

  const submitQuestion = (event: FormEvent<HTMLFormElement>) => { // Skickar frågeformuläret
    event.preventDefault()
    sendQuestion(draft)
  }

  const runStudioTool = (tool: (typeof studioTools)[number]) => {
    if (sending) return
    setStudioConfig(tool.id as StudioToolId)
  }

  const beginNotebook = () => { // Öppnar dialog för ny notebook
    setNotebookName('')
    if (courseId === NOTEBOOK_ONLY_SCOPE) setCourseId(state.courses[0]?.id ?? '')
    setUploadCourseId('')
    setUploadFolderId('')
    setNotebookCourses(new Set())
    setNotebookSources(new Set())
    setCreatingNotebook(true)
  }
  const toggleNotebookCourse = (id: string) => { // Ändrar val av kurs
    const wasSelected = notebookCourses.has(id)
      const courseLectureIds = sharedCourseLectures.filter((lecture) => lecture.courseId === id).map((lecture) => lecture.id)
    if (!wasSelected) {
      const alreadySelected = courseLectureIds.filter((lectureId) => notebookSources.has(lectureId)).length
      const newSources = courseLectureIds.filter((lectureId) => !notebookSources.has(lectureId))
      const availableSlots = Math.max(0, 50 - notebookSources.size)
      const toSelect = newSources.slice(0, availableSlots)
      setNotebookSources((current) => new Set([...current, ...toSelect]))
      setNotebookCourses((current) => new Set([...current, id]))
      if (toSelect.length < newSources.length) {
        showToast('error', `Högst 50 PDF-källor kan väljas. Kursen innehåller ${courseLectureIds.length} filer och ${alreadySelected + toSelect.length} markerades.`)
      }
      return
    }
    setNotebookCourses((current) => {
      const next = new Set(current)
      next.delete(id)
      return next
    })
    setNotebookSources((current) => new Set([...current].filter((lectureId) => !courseLectureIds.includes(lectureId))))
  }
  const toggleNotebookSource = (id: string) => setNotebookSources((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else if (next.size < 50) next.add(id)
    else showToast('error', 'Välj högst 50 PDF-källor i en notebook.')
    return next
  })
  const createNotebook = async () => { // Skapar notebook med namn och valda källor
    const sourceIds = [...notebookSources]
    if (!notebookName.trim()) { showToast('error', 'Skriv ett namn på notebooken.'); return }
    const now = new Date().toISOString()
    const notebook: Notebook = {
      id: createId(), name: notebookName.trim(), sourceIds,
      courseIds: [...notebookCourses],
      sourceScopes: notebookSourceScopes({ sourceIds }, state.lectures),
      createdAt: now, updatedAt: now,
      messages: [{ id: createId(), role: 'assistant', text: `Vad vill du förstå eller öva på? ${sourceIds.length ? `Du har valt ${sourceIds.length} PDF-filer. Markera de filer du vill använda under Källor; du kan ändra urvalet inför varje fråga.` : 'Ställ en fråga om det du studerar, eller lägg till kursmaterial under Källor.'}\n\nVälj ett förslag nedan eller skriv till exempel: ”Förklara uppgift 4 steg för steg”. När svaret använder kursmaterial kan du öppna källhänvisningen och kontrollera sidan.` }],
    }
    // Spara först så att ett lagringsfel lämnar formuläret och dess inmatning kvar.
    try {
      const stored = normalizeNotebooks(JSON.parse(readAppCache(notebookStorageKey) ?? '[]'))
      const next = mergeNotebookLists(stored, [notebook, ...notebooks])
      writeAppCache(notebookStorageKey, JSON.stringify(next))
      await flushAppCache()
      setNotebooks(next)
      if (user) notifyCloudChange(user.id)
    } catch {
      showToast('error', 'Notebooken kunde inte sparas. Dina val finns kvar; försök igen.')
      return
    }
    setSelectedSources(new Set(sourceIds))
    setCreatingNotebook(false)
    const originCourse=searchParams.get('newCourse')
    setSearchParams({ notebook: notebook.id, ...(originCourse?{course:originCourse}:{}) })
  }
  const openNotebook = (notebook: Notebook) => { // Öppnar sparad notebook
    setSelectedSources(new Set(notebook.sourceIds))
    setSearchParams({ notebook: notebook.id })
  }
  const deleteNotebook = (notebook: Notebook) => { // Markerar radering så att äldre synkdata inte återställer notebooken
    if (!window.confirm(`Radera notebooken "${notebook.name}"? PDF-filer och kursmaterial behålls.`)) return
    const deleted = deletedNotebookIds(notebookStorageKey)
    deleted.add(notebook.id)
    try { writeAppCache(`${notebookStorageKey}:deleted`, JSON.stringify([...deleted])) }
    catch { showToast('error', 'Notebooken kunde inte raderas från lagringen. Försök igen.'); return }
    if (activeRequestRef.current?.chatId === notebook.id) stopQuestion()
    setNotebooks((current) => current.filter((item) => item.id !== notebook.id))
    if (activeNotebookId === notebook.id) setSearchParams({}, { replace: true })
    showToast('success', `Notebooken "${notebook.name}" raderades.`)
  }
  const returnToNotebooks = () => { // Går tillbaka till listan
    setCreatingNotebook(false)
    setSearchParams({})
  }

  const startSourceResize = (event: PointerEvent<HTMLButtonElement>) => { // Startar ändring av källpanelens bredd
    event.preventDefault()
    sourceDrag.current = { startX: event.clientX, startWidth: sourceWidth }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const moveSourceResize = (event: PointerEvent<HTMLButtonElement>) => { // Ändrar källpanelens bredd
    if (!sourceDrag.current) return
    setSourceWidth(Math.max(190, Math.min(360, sourceDrag.current.startWidth + event.clientX - sourceDrag.current.startX)))
  }
  const startStudioResize = (event: PointerEvent<HTMLButtonElement>) => { // Startar ändring av studiopanelens bredd
    event.preventDefault()
    studioDrag.current = { startX: event.clientX, startWidth: studioWidth }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const moveStudioResize = (event: PointerEvent<HTMLButtonElement>) => { // Ändrar studiopanelens bredd
    if (!studioDrag.current) return
    setStudioWidth(Math.max(190, Math.min(370, studioDrag.current.startWidth + studioDrag.current.startX - event.clientX)))
  }
  const resizeWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>, panel: 'sources' | 'studio') => { // Ändrar panelbredd med tangentbord
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const delta = event.key === 'ArrowRight' ? 12 : -12
    if (panel === 'sources') setSourceWidth((width) => Math.max(190, Math.min(360, width + delta)))
    else setStudioWidth((width) => Math.max(190, Math.min(370, width - delta)))
  }

  return (
    <section className="ai-center-page" aria-label="AI Center">
      <header className="ai-center-topbar">
        <div className="ai-center-title-wrap">
          <button type="button" className="ai-nav-toggle" onClick={toggleAiSidebar} aria-expanded={aiSidebarOpen} aria-controls="studyloop-navigation" aria-label={aiSidebarOpen ? 'Stäng StudyLoop-menyn' : 'Öppna StudyLoop-menyn'}>
            <span aria-hidden="true">☰</span>
          </button>
          <span className="ai-center-mark"><Icon name="sparkle" size={19} /></span>
          <div className="ai-center-title">
            <h1>{activeNotebookId ? notebooks.find((item) => item.id === activeNotebookId)?.name ?? 'Notebook' : 'AI Center'}</h1>
            <span>{activeNotebookId ? 'Din sparade studieyta' : 'Studera med dina kurskällor'}</span>
          </div>
          <span className="ai-prototype-badge"><i /> Prototyp</span>
        </div>
        <div className="ai-center-actions">
          <div className="ai-study-timer-slot" data-study-timer-slot />
          <PageHelp />
          {activeNotebookId && (state.courses.some(course=>course.id===searchParams.get('course')) ? <Link className="ai-top-action" to={`/courses/${encodeURIComponent(searchParams.get('course')!)}?view=chats`} aria-label="Till kursens AI-chattar" title="Till kursens AI-chattar">← <span>Till kursen</span></Link> : <button type="button" className="ai-top-action" onClick={returnToNotebooks} aria-label="Till notebookar" title="Till notebookar">← <span>Notebookar</span></button>)}
          <Link to="/settings" className="ai-avatar" aria-label="Profilinställningar">{user?.avatarUrl?<img src={user.avatarUrl} alt=""/>:user?.name?.trim().charAt(0).toUpperCase()??'S'}</Link>
        </div>
      </header>
      <input ref={fileInput} className="visually-hidden" type="file" aria-label="Lägg till PDF-källor" accept="application/pdf,.pdf" multiple onChange={(event) => void uploadSource(event)} />

      {!activeNotebookId ? <section className="ai-notebook-home">
        <div className="ai-notebook-home-heading"><div><span className="ai-chat-kicker">STUDYLOOP NOTEBOOK</span><h2>Senaste notebookar</h2><p>Samla dokument och fortsätt där du slutade.</p></div>
          {notebooks.length > 0 && <button type="button" className="ai-new-notebook-button" onClick={beginNotebook}><Icon name="plus" size={17} /> Ny notebook</button>}
        </div>
        {notebooks.length>0 && <div className="ai-notebook-filters" role="search" aria-label="Hitta notebookar">
          <label>Sök notebook<input type="search" value={notebookQuery} onChange={event=>setNotebookQuery(event.target.value)} placeholder="Namn, kurs eller PDF-fil" /></label>
          <label>Kurs<select value={state.courses.some(c=>c.id===notebookCourseFilter)||notebookCourseFilter==='unassigned'?notebookCourseFilter:''} onChange={event=>setNotebookCourseFilter(event.target.value)}><option value="">Alla kurser</option>{state.courses.map(course=><option key={course.id} value={course.id}>{course.name}</option>)}<option value="unassigned">Utan kurs</option></select></label>
          <label>Sortera<select value={notebookSort} onChange={event=>setNotebookSort(event.target.value)}><option value="recent">Senast använd</option><option value="name">Namn A–Ö</option></select></label>
          <div className="ai-notebook-filter-result"><span role="status">{filteredNotebooks.length} av {notebooks.length} notebookar</span>{(notebookCourseFilter||notebookQuery||notebookSort!=='recent')&&<button type="button" onClick={()=>{setNotebookCourseFilter('');setNotebookQuery('');setNotebookSort('recent')}}>Rensa filter</button>}</div>
        </div>}
        {notebooks.length ? <><div className="ai-notebook-grid">{filteredNotebooks.map((notebook) => {
          const sources = state.lectures.filter((lecture) => notebook.sourceIds.includes(lecture.id))
          return <article className="ai-notebook-card" key={notebook.id} data-notebook-id={notebook.id}>
            <button type="button" className="ai-notebook-open" onClick={() => openNotebook(notebook)}>
              <span className="ai-notebook-card-icon" aria-hidden="true">▱</span><strong>{notebook.name}</strong>
              <span className="ai-notebook-meta">{formatDateTime(notebook.updatedAt)} · {sources.length} {sources.length === 1 ? 'källa' : 'källor'}</span>
              <span className="ai-notebook-card-courses">{state.courses.filter(course=>notebookCourseIds(notebook,state.lectures).includes(course.id)).map(course=>course.name).join(' · ')||'Utan kurs'}</span>
              <span className="ai-notebook-card-sources">{sources.slice(0, 3).map((source) => source.fileName).join(' · ') || 'Källor saknas i det här kontot'}</span>
            </button>
            <button type="button" className="ai-notebook-delete" onClick={() => deleteNotebook(notebook)}><Icon name="trash" size={15} /> Radera</button>
          </article>
        })}</div>{!filteredNotebooks.length&&<div className="ai-notebook-empty"><h3>Inga notebookar matchar</h3><p>Prova en annan kurs eller ett annat sökord. Dina notebookar finns kvar.</p></div>}</> : <div className="ai-notebook-empty"><span className="ai-notebook-empty-icon">✧</span><h3>Skapa din första notebook</h3><p>Starta en egen AI-chatt. Du kan lägga till PDF-källor nu eller senare.</p><button type="button" className="ai-new-notebook-button" onClick={beginNotebook}><Icon name="plus" size={17} /> Skapa notebook</button></div>}

        {creatingNotebook && <Modal title="Ny AI-chatt" className="ai-notebook-dialog" subtitle="Ge chatten ett namn och välj material. Samtalet sparas som en notebook." onClose={() => setCreatingNotebook(false)}>
          <section className="ai-notebook-modal">
            <label className="ai-notebook-name-field">Vad vill du studera?<input value={notebookName} onChange={(event) => setNotebookName(event.target.value)} placeholder="Till exempel: Fysik – krafter och rörelse" /></label>
            <div className="ai-notebook-picker-section"><h3>Ämnen och kurser <span>valfritt</span></h3><div className="ai-notebook-course-list">{state.courses.length ? state.courses.map((course) => <label key={course.id}><input type="checkbox" checked={notebookCourses.has(course.id)} onChange={() => toggleNotebookCourse(course.id)} /><span>{course.name}</span></label>) : <p>Du har inga kurser ännu. Du kan skapa en kurs under Kurser.</p>}</div></div>
            <div className="ai-notebook-picker-section"><div className="ai-notebook-picker-title"><h3>PDF-källor <span>{notebookSources.size} valda · högst 50</span></h3></div>
              <div className="ai-notebook-upload-row"><label>Folder för den nya PDF-filen<select value={`${uploadCourseId}::${uploadFolderId}`} onChange={(event) => { const [targetCourseId, targetFolderId = ''] = event.target.value.split('::'); setUploadCourseId(targetCourseId); setUploadFolderId(targetFolderId); setCourseId(targetCourseId) }}><option value="::">Välj kurs/folder</option>{state.courses.map((course) => <optgroup key={course.id} label={course.name}><option value={`${course.id}::`}>{course.name} · huvudmapp</option>{state.folders.filter((folder) => folder.courseId === course.id).map((folder) => <option key={folder.id} value={`${course.id}::${folder.id}`}>{course.name} · {folder.name}</option>)}</optgroup>)}</select></label><button type="button" className="ai-add-source" onClick={() => { if (!uploadCourseId) { showToast('error', 'Välj först vilken kurs/folder PDF-filen ska sparas i.'); return } setCourseId(uploadCourseId); fileInput.current?.click() }} disabled={!state.courses.length || notebookSources.size >= 50}><Icon name="plus" size={15} /> Lägg till PDF</button></div>
              <p className="ai-notebook-upload-note">Den nya filen kopplas till den här notebooken och sparas i den valda kursmappen. Övriga notebookar ändras inte.</p>
            <div className="ai-notebook-source-list">{pickerLectures.length ? pickerLectures.map((lecture) => <label key={lecture.id}><input type="checkbox" checked={notebookSources.has(lecture.id)} onChange={() => toggleNotebookSource(lecture.id)} /><span className="ai-pdf-icon">PDF</span><span><strong>{lecture.title}</strong><small>{state.courses.find((course) => course.id === lecture.courseId)?.name} · {lecture.pageCount} sidor</small></span></label>) : <p>Du har inga PDF-källor ännu. Lägg till en fil med knappen ovan.</p>}</div>
            </div>
            <footer><button type="button" className="ai-top-action" onClick={() => setCreatingNotebook(false)}>Avbryt</button><button type="button" className="ai-new-notebook-button" onClick={createNotebook}>Skapa och öppna chatt <span>→</span></button></footer>
          </section>
        </Modal>}
      </section> : <div className={`ai-center-workspace${sourcesOpen ? ' sources-open' : ' sources-collapsed'}${studioOpen ? ' studio-open' : ' studio-collapsed'}`} style={{ '--ai-source-width': `${sourceWidth}px`, '--ai-studio-width': `${studioWidth}px` } as CSSProperties}>
        <nav className="ai-mobile-tabs" role="tablist" aria-label="Visa notebookpanel">
          <button type="button" role="tab" aria-selected={sourcesOpen} className={sourcesOpen ? 'active' : ''} onClick={() => { setSourcesOpen(true); setStudioOpen(false) }}>Källor</button>
          <button type="button" role="tab" aria-selected={!sourcesOpen && !studioOpen} className={!sourcesOpen && !studioOpen ? 'active' : ''} onClick={() => { setSourcesOpen(false); setStudioOpen(false) }}>Chatt</button>
          <button type="button" role="tab" aria-selected={studioOpen} className={studioOpen ? 'active' : ''} onClick={() => { setSourcesOpen(false); setStudioOpen(true) }}>Studio</button>
        </nav>
        {(sourcesOpen || studioOpen) && <button type="button" className="ai-panels-backdrop" aria-label="Stäng paneler" onClick={() => { setSourcesOpen(false); setStudioOpen(false) }} />}
        <section id="ai-sources-panel" className="ai-sources-panel" aria-label="Källor" hidden={!sourcesOpen}>
          <div className="ai-panel-heading">
            <div><h2>Källor</h2><span>{selectedLectureCount} valda</span></div>
            <div className="ai-panel-heading-actions">
              <button type="button" className="ai-panel-edge-toggle" onClick={toggleSources} aria-label="Fäll ihop källpanelen" title="Fäll ihop källpanelen"><Icon name="panelLeft" size={18} /></button>
              <button type="button" className="ai-icon-button" title="Visa alla eller inga källor" onClick={selectAllSources}>
                {selectedLectureCount === availableSourceLectures.length && availableSourceLectures.length > 0 ? '☑' : '▢'}
              </button>
            </div>
          </div>

          <div className="ai-source-actions">
            <label className="ai-course-picker">
              <span className="visually-hidden">Kurs för ny källa</span>
              <select value={courseId} onChange={(event) => setCourseId(event.target.value)} disabled={state.courses.length === 0}>
                {state.courses.length === 0
                  ? <option value="">Skapa en kurs först</option>
                  : <>{activeNotebookId && <option value={NOTEBOOK_ONLY_SCOPE}>Bara den här chatten</option>}{state.courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}</>}
              </select>
            </label>
            <button type="button" className="ai-add-source" onClick={() => state.courses.length ? fileInput.current?.click() : showToast('error', 'Skapa en kurs först.') }>
              <Icon name="plus" size={16} /> Lägg till källa
            </button>
          </div>

          <label className="ai-source-search">
            <Icon name="search" size={16} />
            <span className="visually-hidden">Sök bland källor</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Sök bland kursfiler" />
          </label>

          <div className="ai-source-toolbar">
            <span><Icon name="folder" size={14} /> Dina kurskällor</span>
            <button type="button" onClick={selectAllSources}>{selectedLectureCount > 0 ? 'Avmarkera alla' : 'Välj upp till 50'}</button>
          </div>

          {visibleLectures.length > 0 && <div className="ai-index-recovery"><button type="button" onClick={() => void resumeSources()} disabled={resumingIndexes}>{resumingIndexes ? 'Kontrollerar och återupptar…' : failedSourceIds.length ? `Försök igen med ${failedSourceIds.length} ${failedSourceIds.length === 1 ? 'fil' : 'filer'}` : 'Kontrollera indexering'}</button>{failedSourceIds.length > 0 && <small>Filerna är sparade. Du behöver inte ladda upp dem igen.</small>}</div>}
          <div className="ai-source-list">
            {visibleLectures.length === 0 ? (
              <div className="ai-empty-sources">
                <span className="ai-empty-icon"><Icon name="file" size={20} /></span>
                <strong>{availableSourceLectures.length ? 'Inga träffar' : 'Lägg till dina första källor'}</strong>
                <p>{availableSourceLectures.length ? 'Prova ett annat sökord.' : 'Ladda upp en föreläsnings-PDF för att samla kursmaterial här.'}</p>
                {state.courses.length === 0
                  ? <Link to="/courses" className="ai-empty-link">Skapa en kurs <span>→</span></Link>
                  : !availableSourceLectures.length && <button type="button" className="ai-empty-link" onClick={() => fileInput.current?.click()}>Lägg till PDF <span>+</span></button>}
              </div>
            ) : visibleLectures.map((lecture) => {
              const course = state.courses.find((item) => item.id === lecture.courseId)
              const checked = selectedSources.has(lecture.id)
  return (
                <div className={checked ? 'ai-source-row selected' : 'ai-source-row'} key={lecture.id}>
                  <input type="checkbox" checked={checked} onChange={() => toggleSource(lecture.id)} aria-label={checked ? `Avmarkera ${lecture.title}` : `Välj ${lecture.title}`} />
                  <button type="button" className="ai-source-open" onClick={() => openLecturePdf(lecture)} title={`Öppna ${lecture.fileName}`}>
                    <span className="ai-pdf-icon" aria-hidden="true">PDF</span>
                    <span className="ai-source-info"><strong>{lecture.title}</strong><small>{lecture.notebookId ? 'Endast den här chatten' : course?.name ?? 'Kurs'} · {lecture.pageCount} sidor</small>{ragIndexStatus[lecture.id] && <small className={`ai-index-status ${ragIndexStatus[lecture.id]}`} role="status">{ragIndexStatus[lecture.id] === 'indexing' ? ragIndexProgress[lecture.id] ?? 'Indexerar för AI…' : ragIndexStatus[lecture.id] === 'ready' ? 'Redo för AI-frågor' : ragIndexError[lecture.id] ?? 'Indexeringen misslyckades'}</small>}{ragVisualStatus[lecture.id] && <small className="ai-visual-status" role="status">{ragVisualStatus[lecture.id]}</small>}</span>
                  </button>
                  <div className="ai-source-menu-wrap" ref={sourceMenuId === lecture.id ? sourceMenuRef : null}>
                    <button type="button" className="ai-source-menu-trigger" aria-label={`Alternativ för ${lecture.title}`} aria-haspopup="menu" aria-expanded={sourceMenuId === lecture.id} onClick={() => setSourceMenuId((current) => current === lecture.id ? null : lecture.id)}>{'⋯'}</button>
                    {sourceMenuId === lecture.id && <div className="ai-source-menu" role="menu">
                      <button type="button" role="menuitem" onClick={()=>selectOnlySource(lecture.id)}>Använd bara denna</button>
                      <button type="button" role="menuitem" onClick={() => { setRenameLectureId(lecture.id); setRenameValue(lecture.title); setSourceMenuId(null) }}>Byt namn</button>
                      <button type="button" role="menuitem" onClick={() => reindexSource(lecture)}>Indexera om</button>
                      {!lecture.visualAnalysis && <button type="button" role="menuitem" onClick={() => reindexSource(lecture, true)}>Lägg till bildanalys</button>}
                      <button type="button" role="menuitem" className="danger" disabled={deletingLectureId === lecture.id} onClick={() => void removeSource(lecture)}>{deletingLectureId === lecture.id ? 'Tar bort…' : 'Ta bort källa'}</button>
                    </div>}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="ai-source-footnote">
            <span className="ai-footnote-dot" />
            <p>{cloudEnabled?'PDF-filer sparas privat i ditt Supabase-konto och indexeras i bakgrunden.':'PDF-filer sparas lokalt i den här webbläsaren. Text skickas till Supabase vid indexering.'} Relevanta utdrag och vid behov en bild av uppgiftens sida skickas till AI-tjänsten.</p>
          </div>
        </section>

        {sourcesOpen && <button
          type="button" role="separator" aria-orientation="vertical" aria-label="Ändra bredd på källpanelen"
          aria-valuemin={190} aria-valuemax={360} aria-valuenow={sourceWidth} className="ai-resizer source-resizer"
          onPointerDown={startSourceResize} onPointerMove={moveSourceResize}
          onPointerUp={() => { sourceDrag.current = null }} onPointerCancel={() => { sourceDrag.current = null }}
          onKeyDown={(event) => resizeWithKeyboard(event, 'sources')} onDoubleClick={() => setSourceWidth(285)}
        />}

        {!sourcesOpen && <section className="ai-quick-rail ai-quick-rail-sources" aria-label="Snabbåtkomst till källor">
            <button type="button" className="ai-rail-button ai-rail-panel-toggle" onClick={toggleSources} aria-expanded={false} aria-controls="ai-sources-panel" title="Visa källor" aria-label="Visa källor"><Icon name="panelLeft" size={18} /></button>
            <button type="button" className="ai-rail-button ai-rail-add" onClick={() => state.courses.length ? fileInput.current?.click() : showToast('error', 'Skapa en kurs först.')} title="Lägg till PDF-källa" aria-label="Lägg till PDF-källa"><Icon name="plus" size={20} /></button>
            <span className="ai-rail-divider" />
            <div className="ai-rail-source-list" aria-label={`${selectedLectureCount} valda PDF-källor`}>
              {activeSourceItems.map((lecture) => <button type="button" key={lecture.id} className="ai-rail-button ai-rail-pdf active" onClick={() => void openCitation({ id: lecture.id, sourceId: lecture.id, fileName: lecture.fileName, title: lecture.title, pageNumber: 1, excerpt: lecture.extractedText.slice(0, 3000) }, 'Förhandsvisning av PDF')} title={`Öppna ${lecture.fileName}`} aria-label={`Öppna ${lecture.fileName}`}><span>PDF</span></button>)}
              {!activeSourceItems.length && <button type="button" className="ai-rail-button ai-rail-pdf" onClick={toggleSources} title="Välj PDF-källor" aria-label="Välj PDF-källor"><Icon name="file" size={18} /></button>}
            </div>
        </section>}

        <section className="ai-chat-panel" aria-label="AI-chatt">
          <div className="ai-chat-heading">
            <div><span className="ai-chat-kicker">STUDYLOOP NOTEBOOK</span><h2>{notebooks.find((item) => item.id === activeNotebookId)?.name ?? 'Din studieyta'}</h2></div>
            <div className="ai-chat-heading-actions">
              <div className="ai-source-count"><Icon name="file" size={14} /> {selectedLectureCount} källor · {selectedConceptCount} begrepp</div>
            </div>
          </div>

          <div className="ai-chat-messages" {...chatScroll} aria-live="polite">
            <div className="ai-chat-stream">
            {loadingHistory&&<p role="status">Hämtar chatthistorik…</p>}
            {olderMessages&&<button type="button" className="secondary" disabled={loadingHistory||sending} onClick={()=>{
              if(!user||!activeNotebookId)return
              setLoadingHistory(true)
              void cloudFiles(user.id)?.loadMessages?.(activeNotebookId,true).then(setOlderMessages).catch(()=>showToast('error','Äldre meddelanden kunde inte hämtas.')).finally(()=>setLoadingHistory(false))
            }}>Ladda äldre meddelanden</button>}
            <div className="ai-chat-welcome">
              <span className="ai-welcome-sparkle"><Icon name="sparkle" size={22} /></span>
              <h3>Vad vill du förstå idag?</h3>
              <p>Jag kan förklara begrepp, hjälpa med programmering och resonemang eller svara utifrån dina kursdokument.</p>
              <span className="ai-chat-status">{selectedLectureCount ? 'Jag använder valda kurskällor när de är relevanta' : 'Ställ en allmän fråga utan att välja PDF-källa'}</span>
            </div>

            {messages.map((message) => (
              <article className={`ai-message ${message.role}`} key={message.id}>
                {message.role === 'assistant' && <span className="ai-message-avatar"><Icon name="sparkle" size={15} /></span>}
                <div className="ai-message-content">
                  <span className="ai-message-author">{message.role === 'assistant' ? 'StudyLoop' : 'Du'}</span>
                  {message.role === 'assistant'
                    ? <AssistantMarkdown text={message.text} citations={message.citations ?? []} onCitation={openCitation} streaming={sending && activeRequestRef.current?.responseId === message.id} />
                    : <p>{message.text}</p>}
                  {message.role==='assistant' && message.canContinue && message.id===messages.at(-1)?.id && !sending && <div className="ai-answer-continuation">
                    <span>{message.truncated?'Svaret nådde längdgränsen.':'Svaret avbröts innan det var färdigt.'}</span>
                    <button type="button" className="ai-copy-answer" onClick={()=>void sendQuestion(CONTINUE_ANSWER,message.studioTool,message,message.studioOptions)}>Fortsätt svaret</button>
                  </div>}
                  {message.role === 'user' && <button type="button" className="ai-edit-question" onClick={() => editQuestion(message)} disabled={sending}>Ändra fråga</button>}
                  {message.citations && message.citations.length > 0 && <div className="ai-answer-sources" aria-label="Källor i svaret">
                    <span>Källor</span>
                    {message.citations.map((citation, index) => <button type="button" key={citation.id} onClick={() => void openCitation(citation)}>
                      <b>[{index + 1}]</b> {citation.fileName}, s. {citation.pageNumber}
                    </button>)}
                  </div>}
                </div>
              </article>
            ))}

            {selectedTool && <div className="ai-question-options"><strong>Hur vill du studera?</strong>{questionOptions.map((option) => <button type="button" key={option.label} onClick={() => { setDraft(option.prompt); setSelectedTool(null); document.querySelector<HTMLTextAreaElement>('.ai-composer textarea')?.focus() }}>{option.label}</button>)}<button type="button" onClick={() => setSelectedTool(null)} aria-label="Stäng frågeförslag">Stäng</button></div>}
            <div />
            </div>
          </div>

          <div className="ai-chat-compose-area">
            <div className="ai-prompt-suggestions" aria-label="Förslag på frågor">
              {studyStarters.map((starter) => <button type="button" key={starter.label} onClick={() => {setDraft(studyStarterQuestion(starter.question,selectedLectureCount>0));document.querySelector<HTMLTextAreaElement>('.ai-composer textarea')?.focus()}}>{starter.label}</button>)}
            </div>
            <form className="ai-composer" onSubmit={submitQuestion}>
              <button type="button" className="ai-composer-tool" aria-label="Fler frågealternativ" aria-expanded={Boolean(selectedTool)} onClick={() => setSelectedTool((current) => current ? null : 'Frågealternativ')}>☷</button>
              <textarea value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Fråga om dina källor eller något annat…" rows={2} aria-label="Skriv en fråga" />
              <div className="ai-composer-bottom">
                <span>{editingMessageId ? 'Redigerar tidigare fråga' : selectedLectureCount ? `${selectedLectureCount} källor · används när relevanta` : 'Allmän fråga · PDF-källor är valfria'}</span>
                {editingMessageId && <button type="button" className="ai-edit-cancel" onClick={() => { setEditingMessageId(null); setDraft('') }}>Avbryt redigering</button>}
                {sending && <button type="button" className="ai-stop-button" onClick={stopQuestion}>Stoppa</button>}
                <button type="submit" className="ai-send-button" disabled={!draft.trim() || sending} aria-label="Skicka fråga">↑</button>
              </div>
            </form>
            <p className="ai-disclaimer">Dokumentbaserade svar visar källa och sida. Vid numrerade uppgifter kan originalsidan läsas visuellt. Kontrollera avlästa formler; AI kan göra fel.</p>
          </div>
          {citationViewer && <div className="ai-citation-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCitation() }} onKeyDown={(event) => { if (event.key === 'Escape') closeCitation() }}>
            <section className="ai-citation-dialog" role="dialog" aria-modal="true" aria-label={`${citationViewer.citation.fileName}, sida ${citationViewer.citation.pageNumber}`}>
              <header className="ai-citation-dialog-header">
                <div><strong>{citationViewer.citation.fileName}</strong><span>Sida {citationViewer.citation.pageNumber}</span></div>
                <button type="button" autoFocus onClick={closeCitation} aria-label="Stäng källan">Stäng</button>
              </header>
              <div className="ai-citation-dialog-body">
                <section className="ai-citation-excerpt">
                  <span>{citationViewer.excerptLabel ?? 'Text som stöder svaret'}</span>
                  <p>{citationViewer.citation.excerpt}</p>
                  {citationViewer.loading && <small>Öppnar PDF…</small>}
                  {citationViewer.pdfUrl && <a href={`${citationViewer.pdfUrl}#page=${citationViewer.citation.pageNumber}`} target="_blank" rel="noreferrer">Öppna PDF i ny flik ↗</a>}
                </section>
                {citationViewer.pdfUrl
                  ? <iframe className="ai-citation-pdf" src={`${citationViewer.pdfUrl}#page=${citationViewer.citation.pageNumber}`} title={`${citationViewer.citation.fileName}, sida ${citationViewer.citation.pageNumber}`} />
                  : <div className="ai-citation-pdf-fallback">{citationViewer.loading ? 'Laddar PDF…' : 'PDF-filen kunde inte öppnas. Textutdraget finns till vänster.'}</div>}
              </div>
            </section>
          </div>}
        </section>

        {!studioOpen && <section className="ai-quick-rail ai-quick-rail-studio" aria-label="Snabbåtkomst till Studio">
          <button type="button" className="ai-rail-button ai-rail-panel-toggle" onClick={toggleStudio} aria-expanded={false} aria-controls="ai-studio-panel" title="Visa Studio" aria-label="Visa Studio"><Icon name="panelRight" size={18} /></button>
          <span className="ai-rail-divider" />
            <div className="ai-rail-tools" aria-label="Studiogen vägar">
              {studioTools.map((tool) => <button type="button" className="ai-rail-button" key={tool.title} disabled={sending} onClick={() => runStudioTool(tool)} title={tool.title} aria-label={`Öppna ${tool.title}`}><Icon name={tool.icon} size={17} /></button>)}
            </div>
        </section>}

        {studioOpen && <button
          type="button" role="separator" aria-orientation="vertical" aria-label="Ändra bredd på Studio-panelen"
          aria-valuemin={190} aria-valuemax={370} aria-valuenow={studioWidth} className="ai-resizer studio-resizer"
          onPointerDown={startStudioResize} onPointerMove={moveStudioResize}
          onPointerUp={() => { studioDrag.current = null }} onPointerCancel={() => { studioDrag.current = null }}
          onKeyDown={(event) => resizeWithKeyboard(event, 'studio')} onDoubleClick={() => setStudioWidth(290)}
        />}

        <section id="ai-studio-panel" className="ai-studio-panel" aria-label="Studieverktyg" hidden={!studioOpen}>
          <div className="ai-panel-heading"><div><h2>Studio</h2><span>Arbeta vidare med källorna</span></div><div className="ai-panel-heading-actions"><button type="button" className="ai-panel-edge-toggle" onClick={toggleStudio} aria-label="Fäll ihop Studio" title="Fäll ihop Studio"><Icon name="panelRight" size={18} /></button><button type="button" className="ai-icon-button" onClick={() => setSelectedTool('Studio')} aria-label="Information om Studio">···</button></div></div>
          <div className="ai-studio-banner"><span>✦</span><div><strong>Fler sätt att plugga</strong><small>Skapa studiematerial i chatten</small></div></div>
          <div className="ai-tools-grid">
            {studioTools.map((tool) => <button type="button" className="ai-tool-card" key={tool.title} disabled={sending} onClick={() => runStudioTool(tool)}>
              <span className="ai-tool-symbol">{tool.symbol}</span><strong>{tool.title}</strong><small>{tool.description}</small>
            </button>)}
          </div>
          <div className="ai-studio-empty"><span>✧</span><p>Välj ett verktyg. Resultatet visas i chatten, där du kan ställa följdfrågor och be om fler exempel.</p></div>
        </section>
      </div>}
      {studioConfig&&<StudioOptionsModal key={studioConfig} toolId={studioConfig} onClose={()=>setStudioConfig(null)} onStart={(options)=>{
        const toolId=studioConfig
        setStudioConfig(null)
        if(window.matchMedia('(max-width: 1024px)').matches){setStudioOpen(false);setSourcesOpen(false)}
        void sendQuestion(studioPrompt(toolId,options),toolId,undefined,options)
      }}/>}
      {renameLectureId && <Modal title="Byt namn på källa" subtitle="Namnet visas i källistan och i framtida källhänvisningar." onClose={() => { setRenameLectureId(null); setRenameValue('') }}>
        <form onSubmit={submitRename}>
          <label className="modal-field"><span>Namn</span><input className="field-input" autoFocus value={renameValue} onChange={(event) => setRenameValue(event.target.value)} placeholder="Dokumentnamn" required /></label>
          <div className="modal-actions"><button type="button" className="secondary" onClick={() => { setRenameLectureId(null); setRenameValue('') }}>Avbryt</button><button type="submit" className="primary" disabled={!renameValue.trim()}>Spara namn</button></div>
        </form>
      </Modal>}
      {pendingUploadFiles && <PdfBatchUploadModal files={pendingUploadFiles} onClose={() => setPendingUploadFiles(null)} onUpload={uploadSelectedPdf} />}
    </section>
  )
}
