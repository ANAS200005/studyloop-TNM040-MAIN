import { createContext, useContext } from 'react' // Gemensam inloggningsstatus
import type { AccountUser } from './lib/api'

// Delat auth-state och hook för sidor och komponenter.
export interface AuthContextValue {
  user: AccountUser | null
  token: string | null
  loading: boolean
  authError: string
  login: (email: string, password: string) => Promise<void>
  loginWithGoogle: () => Promise<void>
  register: (input: { name: string; email: string; password: string; education?: string; university?: string; programYear?: string }) => Promise<boolean>
  requestPasswordReset: (email: string) => Promise<void>
  updatePassword: (password: string) => Promise<void>
  updateProfile: (input: { name?: string; education?: string; university?: string; programYear?: string }) => Promise<void>
  updateAvatar: (file: File | null) => Promise<void>
  logout: () => void
  deleteAccount: (confirmation: string) => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue { // Hämtar inloggningsstatus
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
