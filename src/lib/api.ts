// Thin fetch client for the StudyLoop account server (see server/index.ts).
// Every call throws ApiError with a Swedish message straight from the server
// so pages can show it to the user without re-wording anything here.

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000'
import { apiAccessToken } from './apiIdentity' // Anrop till appens server

export interface PasswordCheck {
  id: string
  label: string
  met: boolean
}

export interface AccountUser {
  id: string
  authUserId?:string|null
  name: string
  email: string
  education: string | null
  university: string | null
  programYear: string | null
  avatarUrl?: string | null
  customAvatarUrl?: string | null
}

export class ApiError extends Error {
  passwordChecks?: PasswordCheck[]
  constructor(message: string, passwordChecks?: PasswordCheck[]) {
    super(message)
    this.passwordChecks = passwordChecks
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  const bearer = headers.get('Authorization')
  if (bearer?.startsWith('Bearer ') && path !== '/api/auth/supabase/exchange') headers.set('Authorization', `Bearer ${await apiAccessToken(bearer.slice(7))}`)
  let response: Response
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...Object.fromEntries(headers.entries()) },
    })
  } catch {
    throw new ApiError('Kunde inte nå servern. Kontrollera att den körs (npm run server).')
  }
  const body = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok) {
    throw new ApiError(typeof body.error === 'string' ? body.error : 'Något gick fel.', body.passwordChecks as PasswordCheck[] | undefined)
  }
  return body as T
}

export function register(input: { name: string; email: string; password: string; education?: string; university?: string; programYear?: string }) {
  return request<{ token: string; user: AccountUser }>('/api/auth/register', { method: 'POST', body: JSON.stringify(input) })
}

export function login(input: { email: string; password: string }) {
  return request<{ token: string; user: AccountUser }>('/api/auth/login', { method: 'POST', body: JSON.stringify(input) })
}

export function exchangeSupabaseSession(accessToken: string) {
  return request<{ token: string; user: AccountUser }>('/api/auth/supabase/exchange', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  })
}

export function forgotPassword(email: string) {
  return request<{ message: string }>('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) })
}

export function resetPassword(input: { token: string; password: string }) {
  return request<{ message: string }>('/api/auth/reset-password', { method: 'POST', body: JSON.stringify(input) })
}

export function logout(token: string) {
  return request<{ message: string }>('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
}

export function fetchMe(token: string) {
  return request<{ user: AccountUser }>('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
}

export function updateMe(token: string, input: { name?: string; education?: string; university?: string; programYear?: string }) {
  return request<{ user: AccountUser }>('/api/auth/me', { method: 'PATCH', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(input) })
}

export function deleteMe(token:string,confirmation:string){
 return request<{message:string}>('/api/auth/me',{method:'DELETE',headers:{Authorization:`Bearer ${token}`},body:JSON.stringify({confirmation})})
}
