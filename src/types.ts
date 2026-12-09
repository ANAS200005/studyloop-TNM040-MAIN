export type ReviewStatus = 'new' | 'review' | 'mastered' // Status för repetition
export type ReviewOutcome = 'understood' | 'unsure' | 'review'

export interface Concept {
  id: string
  title: string
  explanation: string
  status: ReviewStatus
  nextReviewAt: string | null
  reviewCount: number
}

export interface Folder {
  id: string
  courseId: string
  name: string
  createdAt: string
}

export interface Lecture {
  id: string
  courseId: string
  folderId: string | null
  /** Set for a source that belongs only to one AI notebook. */
  notebookId?: string
  title: string
  fileName: string
  createdAt: string
  pageCount: number
  extractedText: string
  concepts: Concept[]
  fileSize: number
  /** Whether to run and cache one-time visual PDF analysis during RAG indexing. */
  visualAnalysis?: boolean
}

export interface Course {
  id: string
  name: string
  createdAt: string
  status: CourseStatus
}

export type CourseStatus = 'ongoing' | 'completed'

export interface ReviewEvent {
  id: string
  lectureId: string
  conceptId: string
  outcome: ReviewOutcome
  createdAt: string
}

export interface StudySession {
  id: string
  courseId: string
  notebookId?: string
  minutes: number
  createdAt: string
}

export interface ScheduleEvent {
  id: string
  courseId: string | null
  title: string
  date: string
  createdAt: string
}

export interface AppState {
  courses: Course[]
  folders: Folder[]
  lectures: Lecture[]
  reviewEvents: ReviewEvent[]
  studySessions: StudySession[]
  scheduleEvents: ScheduleEvent[]
  notes?: Array<{id:string;title:string;body:string;courseId:string|null;createdAt:string;updatedAt:string}>
  flashcards?: Array<{id:string;front:string;back:string;courseId:string|null;createdAt:string}>
  quizResults?: Array<{id:string;score:number;total:number;courseId:string|null;createdAt:string}>
  dailyGoalMinutes: number
  focusMinutes: number
  breakMinutes: number
  onboarded: boolean
  reviewHour: number
  reviewMinute: number
  notificationsEnabled: boolean
}

export type ToastTone = 'success' | 'error'

export interface Toast {
  id: string
  tone: ToastTone
  message: string
}
