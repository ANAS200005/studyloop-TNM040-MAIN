import type { RagCitation } from './rag' // Sparar och läser notebookar
import type { Lecture } from '../types'
import type {StudioToolId,StudioOptions} from './studio'

export type SourceScope = { courseId: string; folderId: string | null }

export function notebookSourceScopes(notebook: Pick<Notebook, 'sourceIds' | 'sourceScopes'>, lectures: Lecture[]): SourceScope[] {
  const scopes = new Map<string, SourceScope>()
  for (const scope of notebook.sourceScopes ?? []) scopes.set(JSON.stringify(scope), scope)
  for (const lecture of lectures) {
    if (!lecture.notebookId && notebook.sourceIds.includes(lecture.id)) {
      const scope = { courseId: lecture.courseId, folderId: lecture.folderId ?? null }
      scopes.set(JSON.stringify(scope), scope)
    }
  }
  return [...scopes.values()]
}

export function notebookSourceLectures(notebook: Notebook | undefined, lectures: Lecture[]): Lecture[] {
  if (!notebook) return []
  const scopes = notebookSourceScopes(notebook, lectures)
  return lectures.filter((lecture) => lecture.notebookId
    ? lecture.notebookId === notebook.id
    : scopes.some((scope) => scope.courseId === lecture.courseId && scope.folderId === (lecture.folderId ?? null)))
}

/** The checkbox state is intersected with this notebook's currently available sources. */
export function selectedNotebookSources(notebook:Notebook|undefined,lectures:Lecture[],selectedIds:Iterable<string>):Lecture[]{
  const selected=new Set(selectedIds)
  return notebookSourceLectures(notebook,lectures).filter((lecture)=>selected.has(lecture.id)).slice(0,50)
}

export type ChatMessage = { id: string; role: 'assistant' | 'user'; text: string; citations?: RagCitation[]; createdAt?: number; position?:number;canContinue?:boolean;truncated?:boolean;sourceIds?:string[];studioTool?:StudioToolId;studioOptions?:StudioOptions }
export type Notebook = { id: string; name: string; sourceIds: string[]; courseIds: string[]; sourceScopes?: SourceScope[]; messages: ChatMessage[]; createdAt: string; updatedAt: string }

export function normalizeNotebooks(value: unknown): Notebook[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is Notebook => Boolean(item && typeof item === 'object' && typeof item.id === 'string'))
    .map((notebook) => ({
      ...notebook,
      sourceIds: Array.isArray(notebook.sourceIds) ? notebook.sourceIds : [],
      courseIds: Array.isArray(notebook.courseIds) ? notebook.courseIds : [],
      messages: Array.isArray(notebook.messages) ? notebook.messages.map((message, index) => ({
        ...message,
        id: typeof message.id === 'string' ? message.id : `legacy-${notebook.id}-${index}`,
        createdAt: message.createdAt ?? index,
      })) : [],
    }))
}

/** Each notebook is a snapshot: unioning messages would restore history removed by editing. */
export function mergeNotebookLists(current: Notebook[], incoming: Notebook[]): Notebook[] {
  const merged = new Map(current.map((notebook) => [notebook.id, notebook]))
  for (const next of incoming) {
    const previous = merged.get(next.id)
    if (!previous || next.updatedAt >= previous.updatedAt) merged.set(next.id, next)
  }
  return [...merged.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
}

export function nextNotebookTimestamp(previous: string) {
  return new Date(Math.max(Date.now(), (Date.parse(previous) || 0) + 1)).toISOString()
}
