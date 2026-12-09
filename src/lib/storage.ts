import type { AppState, Course } from '../types' // Lagrar lokal appdata och PDF-filer
import { cloudFiles, cloudVisuals, notifyCloudChange } from './cloudRuntime'
import {readAppCache,writeAppCache} from './cloudCache'

// Varje lokal lagringsnyckel kopplas till kontots ID. Nya konton börjar med tomma listor.
const stateKey = (userId: string) => `studyloop-state-v2:${userId}`
const dbName = (userId: string) => `studyloop-files:${userId}`
const STORE = 'pdfs'
const visualIndexKey = (id: string) => `${id}::visual-index`

export type PdfVisualIndex = {
  fileName: string
  fileSize: number
  lastModified: number
  pageCount: number
  pages: Record<number, { description: string; provider: string; model: string }>
  exercisePages?: Record<number, { description: string; provider: string; model: string; version: number }>
}

// Äldre gemensamma lagringsnycklar läses endast när användaren godkänner importen.
const LEGACY_STATE_KEY = 'studyloop-state-v2'
const LEGACY_DB_NAME = 'studyloop-files'
const legacyImportMarkerKey = (userId: string) => `studyloop-legacy-import:${userId}`
const normalizeCourses = (courses: Course[] | undefined): Course[] => (courses ?? []).map((course) => ({
  ...course,
  status: course.status === 'completed' ? 'completed' : 'ongoing',
}))

export function readLegacyState(): AppState | null {
  const raw = localStorage.getItem(LEGACY_STATE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<AppState>
    if (!parsed.courses?.length && !parsed.lectures?.length) return null
    return {
      ...emptyState,
      ...parsed,
      courses: normalizeCourses(parsed.courses),
      folders: parsed.folders ?? [],
      studySessions: parsed.studySessions ?? [],
      scheduleEvents: parsed.scheduleEvents ?? [],
      lectures: (parsed.lectures ?? []).map((lecture) => ({
        ...lecture,
        folderId: lecture.folderId ?? null,
        concepts: (lecture.concepts ?? []).map((concept) => ({ ...concept, reviewCount: concept.reviewCount ?? 0 })),
      })),
    }
  } catch {
    return null
  }
}

// Sparar om kontot redan har fått frågan om att importera äldre data.
export function legacyImportMarker(userId: string): 'imported' | 'declined' | null {
  return localStorage.getItem(legacyImportMarkerKey(userId)) as 'imported' | 'declined' | null
}

export function setLegacyImportMarker(userId: string, value: 'imported' | 'declined'): void {
  localStorage.setItem(legacyImportMarkerKey(userId), value)
}

function openLegacyDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    // Öppnar bara befintlig databas för att undvika att skapa en ny.
    indexedDB.databases?.().then((list) => {
      if (!list.some((d) => d.name === LEGACY_DB_NAME)) return resolve(null)
      const request = indexedDB.open(LEGACY_DB_NAME)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
    }).catch(() => resolve(null))
  })
}

// Kopierar äldre PDF-filer till kontots databas utan att radera originalen.
export async function migrateLegacyPdfs(userId: string, lectureIds: string[]): Promise<void> {
  const legacyDb = await openLegacyDb()
  if (!legacyDb) return
  for (const id of lectureIds) {
    try {
      const file = await new Promise<File | undefined>((resolve, reject) => {
        const tx = legacyDb.transaction(STORE, 'readonly')
        const req = tx.objectStore(STORE).get(id)
        req.onsuccess = () => resolve(req.result as File | undefined)
        req.onerror = () => reject(req.error)
      })
      if (file) await savePdf(userId, id, file)
    } catch {
      // En saknad eller oläsbar PDF ska inte stoppa övriga filer.
    }
  }
  legacyDb.close()
}

export const emptyState: AppState = { // Tomma listor och ändringsbara standardvärden
  courses: [],
  folders: [],
  lectures: [],
  reviewEvents: [],
  studySessions: [],
  scheduleEvents: [],
  dailyGoalMinutes: 120,
  focusMinutes: 45,
  breakMinutes: 15,
  onboarded: false,
  reviewHour: 18,
  reviewMinute: 0,
  notificationsEnabled: false,
}

export function loadState(userId: string): AppState { // Hämtar användarens sparade data
  const raw = readAppCache(stateKey(userId))
  if (!raw) return emptyState
  try {
    const parsed = JSON.parse(raw) as Partial<AppState>
    return {
      ...emptyState,
      ...parsed,
      courses: normalizeCourses(parsed.courses),
      folders: parsed.folders ?? [],
      studySessions: parsed.studySessions ?? [],
      scheduleEvents: parsed.scheduleEvents ?? [],
      lectures: (parsed.lectures ?? []).map((lecture) => ({
        ...lecture,
        folderId: lecture.folderId ?? null,
        concepts: (lecture.concepts ?? []).map((concept) => ({ ...concept, reviewCount: concept.reviewCount ?? 0 })),
      })),
    }
  } catch {
    return emptyState
  }
}

export function saveState(userId: string, state: AppState): boolean { // Sparar användarens data
  try {
    writeAppCache(stateKey(userId), JSON.stringify(state))
    notifyCloudChange(userId)
    return true
  } catch {
    return false
  }
}

function openDb(userId: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName(userId), 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function cachePdf(userId: string, id: string, file: File): Promise<void> {
  const db = await openDb(userId)
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(file, id)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}

export async function savePdf(userId: string, id: string, file: File): Promise<void> {
  await cachePdf(userId,id,file)
  await cloudFiles(userId)?.upload(id,file)
}

export async function getPdf(userId: string, id: string): Promise<File | undefined> {
  if(cloudFiles(userId)?.canRead?.(id)===false)return undefined
  const db = await openDb(userId)
  const file = await new Promise<File | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const request = tx.objectStore(STORE).get(id)
    request.onsuccess = () => resolve(request.result as File | undefined)
    request.onerror = () => reject(request.error)
  })
  db.close()
  if (file) return file
  const remote = await cloudFiles(userId)?.download(id)
  if (remote) await cachePdf(userId,id,remote)
  return remote
}

export async function getPdfVisualIndex(userId: string, id: string): Promise<PdfVisualIndex | undefined> {
  const db = await openDb(userId)
  const index = await new Promise<PdfVisualIndex | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const request = tx.objectStore(STORE).get(visualIndexKey(id))
    request.onsuccess = () => resolve(request.result as PdfVisualIndex | undefined)
    request.onerror = () => reject(request.error)
  })
  db.close()
  return index ?? await cloudVisuals(userId)?.readVisual(id)
}

export async function savePdfVisualIndex(userId: string, id: string, index: PdfVisualIndex): Promise<void> {
  const db = await openDb(userId)
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(index, visualIndexKey(id))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
  await cloudVisuals(userId)?.writeVisual(id,index)
}

export async function deletePdf(userId: string, id: string): Promise<void> {
  await cloudFiles(userId)?.remove(id)
  const db = await openDb(userId)
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(id)
    tx.objectStore(STORE).delete(visualIndexKey(id))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}
