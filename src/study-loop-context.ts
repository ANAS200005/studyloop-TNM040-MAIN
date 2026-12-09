import { createContext, useContext } from 'react' // Delar appens gemensamma data
import type { AppState, CourseStatus, Toast, ToastTone } from './types'
import type { ExtractedPdf } from './lib/pdf'

// Samlar appens delade data och åtgärder på ett ställe.
export interface StudyLoopContextValue {
  state: AppState
  toast: Toast | null
  dismissToast: () => void
  showToast: (tone: ToastTone, message: string) => void
  deletingCourseId: string | null
  deletingLectureId: string | null
  ragIndexStatus: Record<string, 'indexing' | 'ready' | 'error'>
  ragIndexError: Record<string, string>
  ragIndexProgress: Record<string, string>
  ragVisualStatus: Record<string, string>
  ensureRagIndexed: (lectureId: string, signal?: AbortSignal, refresh?: boolean, analyzeVisual?: boolean) => Promise<void>
  resumeRagIndexing: (lectureIds: string[]) => Promise<{ ready: number; failed: number }>
  addCourse: (name: string) => boolean
  updateCourseStatus: (id: string, status: CourseStatus) => void
  deleteCourse: (id: string) => Promise<void>
  addFolder: (courseId: string, name: string) => boolean
  moveLecture: (lectureId: string, folderId: string | null) => void
  addLecture: (courseId: string, folderId: string | null, file: File, notebookId?: string, extracted?: ExtractedPdf, options?: { analyzeVisual?: boolean }) => Promise<string>
  renameLecture: (id: string, name: string) => boolean
  deleteLecture: (id: string) => Promise<boolean>
  saveStudySession: (courseId: string, minutes: number, notebookId?: string) => boolean
  resetStudySessions: () => void
  addScheduleEvent: (title: string, courseId: string | null, date: string) => boolean
  deleteScheduleEvent: (id: string) => void
  completeOnboarding: (patch: Partial<Pick<AppState, 'reviewHour' | 'reviewMinute' | 'notificationsEnabled' | 'dailyGoalMinutes' | 'focusMinutes' | 'breakMinutes'>>) => void
  updateSettings: (patch: Partial<Pick<AppState, 'reviewHour' | 'reviewMinute' | 'notificationsEnabled' | 'dailyGoalMinutes' | 'focusMinutes' | 'breakMinutes'>>) => boolean
  requestNotifications: () => Promise<boolean>
}

export const StudyLoopContext = createContext<StudyLoopContextValue | null>(null)

export function useStudyLoop(): StudyLoopContextValue { // Hämtar appens gemensamma data
  const value = useContext(StudyLoopContext)
  if (!value) throw new Error('useStudyLoop must be used inside StudyLoop provider')
  return value
}
