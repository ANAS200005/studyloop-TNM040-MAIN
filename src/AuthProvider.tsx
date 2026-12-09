import { useEffect, useRef, useState, type ReactNode } from 'react' // Inloggning och användarens session
import type { User as SupabaseUser } from '@supabase/supabase-js'
import { ApiError, exchangeSupabaseSession, fetchMe, login as apiLogin, logout as apiLogout, updateMe, type AccountUser } from './lib/api'
import { supabase } from './lib/supabase'
import { checkPassword } from './lib/password'
import { cloudEnabled } from './lib/cloudRuntime'
import {authRedirectUrl} from './lib/authRedirect'
import {clearSyncedAccountCache} from './lib/logoutPrivacy'
import {deleteMe} from './lib/api'
import { AuthContext } from './auth-context'
import type { AuthContextValue } from './auth-context'

const TOKEN_KEY = 'studyloop-auth-token'

export function AuthProvider({ children }: { children: ReactNode }) { // Delar inloggningen med appen
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY))
  const [user, setUser] = useState<AccountUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState('')
  const tokenRef = useRef(token)

  const attachAvatar = async (accountUser: AccountUser, authUser: SupabaseUser | null) => { // Visar privat profilbild med tidsbegränsad länk eller Googles profilbild
    if (!authUser) return accountUser
    const metadata = authUser.user_metadata ?? {}
    const customPath = typeof metadata.studyloop_avatar_path === 'string' ? metadata.studyloop_avatar_path : ''
    const customAvatarUrl = customPath?.startsWith(`${authUser.id}/`)
      ? (await supabase.storage.from('studyloop-avatars').createSignedUrl(customPath,3600)).data?.signedUrl ?? null : null
    const googleIdentity = authUser.identities?.find((identity) => identity.provider === 'google')?.identity_data ?? {}
    const googleAvatarUrl = [googleIdentity.avatar_url, googleIdentity.picture, metadata.avatar_url, metadata.picture]
      .find((value): value is string => typeof value === 'string' && value.startsWith('https://')) ?? null
    return { ...accountUser, avatarUrl: customAvatarUrl ?? googleAvatarUrl, customAvatarUrl }
  }

  const getAuthenticatedUser = async () => { // Hämtar inloggad användare
    const { data, error } = await supabase.auth.getUser()
    if (error) throw error
    return data.user
  }

  const applySession = (session: { token: string; user: AccountUser }) => { // Håller API-token och användaruppgifter samlade
    localStorage.setItem(TOKEN_KEY, session.token)
    tokenRef.current = session.token
    setToken(session.token)
    setUser(session.user)
    setAuthError('')
  }

  const applySupabaseSession = async (accessToken: string) => { // Verifierar identiteten före koppling till appkontot
    const session = await exchangeSupabaseSession(accessToken)
    const verified=await supabase.auth.getUser(accessToken)
    if(verified.error||!verified.data.user)throw new ApiError('Supabase-sessionen kunde inte verifieras.')
    const authUser=verified.data.user
    const current=await supabase.auth.getSession()
    if(current.data.session?.user.id!==authUser.id)return
    if(cloudEnabled&&session.user.authUserId!==authUser.id)throw new ApiError('Kontot ändrades under inloggningen. Logga in igen.')
    applySession({ ...session, user: await attachAvatar(session.user, authUser) })
  }

  useEffect(() => {
    let active = true
    const initialize = async () => {
      const savedToken = localStorage.getItem(TOKEN_KEY)
      if (savedToken && !cloudEnabled) {
        try {
          const result = await fetchMe(savedToken)
          if (!active) return
          try { setUser(await attachAvatar(result.user, await getAuthenticatedUser())) }
          catch { setUser(result.user) }
          setLoading(false)
          return
        } catch {
          localStorage.removeItem(TOKEN_KEY)
          tokenRef.current = null
          if (active) setToken(null)
        }
      }

      try {
        const { data, error } = await supabase.auth.getSession()
        if (error) throw error
        if (data.session) await applySupabaseSession(data.session.access_token)
      } catch {
        if (active) setAuthError('Kunde inte verifiera Supabase-inloggningen. Försök logga in igen.')
      } finally {
        if (active) setLoading(false)
      }
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        localStorage.removeItem(TOKEN_KEY)
        tokenRef.current = null
        setToken(null)
        setUser(null)
      }
    })
    // Supabase Auth and the account API can stall while waiting for a network
    // response. Do not leave the whole app behind the loading screen forever.
    let initializationTimeout: number | undefined
    void Promise.race([
      initialize(),
      new Promise<never>((_, reject) => {
        initializationTimeout = window.setTimeout(
          () => reject(new Error('AUTH_INITIALIZATION_TIMEOUT')),
          15_000,
        )
      }),
    ]).catch((error: unknown) => {
      if (!active) return
      setAuthError(
        error instanceof Error && error.message === 'AUTH_INITIALIZATION_TIMEOUT'
          ? 'Inloggningen tar för lång tid. Kontrollera internetanslutningen och att StudyLoop-servern är igång, ladda sedan om sidan.'
          : 'Kunde inte verifiera Supabase-inloggningen. Försök logga in igen.',
      )
      setLoading(false)
    }).finally(() => {
      if (initializationTimeout !== undefined) window.clearTimeout(initializationTimeout)
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [])

  const value: AuthContextValue = {
    user,
    token,
    loading,
    authError,
    login: async (email, password) => {
      setAuthError('')
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      if (!error && data.session) {
        await applySupabaseSession(data.session.access_token)
        return
      }
      // Behåll stöd för konton som skapades före flytten till Supabase.
      if(cloudEnabled)throw new ApiError(error?.message??'Inloggningen misslyckades. Försök igen.')
      try { applySession(await apiLogin({ email, password })) }
      catch (legacyError) {
        if (legacyError instanceof ApiError) throw legacyError
        throw new ApiError(error?.message ?? 'Inloggningen misslyckades. Försök igen.')
      }
    },
    loginWithGoogle: async () => {
      setAuthError('')
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        // Start OAuth explicitly so the browser always leaves the login page.
        // This also lets us show a useful error if Supabase cannot create the URL.
        options: {
          redirectTo: authRedirectUrl(window.location.origin),
          skipBrowserRedirect: true,
        },
      })
      if (error || !data.url) {
        throw new ApiError('Google-inloggningen kunde inte starta. Kontrollera att Google är aktiverat i Supabase och att projektets redirect-adress är tillåten.')
      }
      window.location.assign(data.url)
    },
    register: async (input) => {
      setAuthError('')
      const passwordChecks = checkPassword(input.password)
      if (!input.name.trim()) throw new ApiError('Ange ditt namn.')
      if (passwordChecks.some((check) => !check.met)) throw new ApiError('Lösenordet uppfyller inte kraven.', passwordChecks)
      const { data, error } = await supabase.auth.signUp({
        email: input.email,
        password: input.password,
        options: {
          data: {
            full_name: input.name,
            education: input.education ?? null,
            university: input.university ?? null,
            program_year: input.programYear ?? null,
          },
          emailRedirectTo: authRedirectUrl(window.location.origin),
        },
      })
      if (error) throw new ApiError(error.message)
      if (!data.session) return false
      await applySupabaseSession(data.session.access_token)
      return true
    },
    requestPasswordReset: async (email) => {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: authRedirectUrl(window.location.origin,'/reset-password') })
      if (error) throw new ApiError('Kunde inte skicka återställningslänken. Kontrollera e-postadressen och försök igen.')
    },
    updatePassword: async (password) => {
      const passwordChecks = checkPassword(password)
      if (passwordChecks.some((check) => !check.met)) throw new ApiError('Lösenordet uppfyller inte kraven.', passwordChecks)
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw new ApiError(error.message)
    },
    updateProfile: async (input) => {
      const currentToken = tokenRef.current
      if (!currentToken) return
      const { user } = await updateMe(currentToken, input)
      setUser((current) => ({ ...user, avatarUrl: current?.avatarUrl ?? null, customAvatarUrl: current?.customAvatarUrl ?? null }))
    },
    updateAvatar: async (file) => {
      const authUser = await getAuthenticatedUser()
      const currentPath = typeof authUser.user_metadata?.studyloop_avatar_path === 'string'
        ? authUser.user_metadata.studyloop_avatar_path
        : null
      if (!file) {
        const { error } = await supabase.auth.updateUser({ data: { studyloop_avatar_path: null } })
        if (error) throw error
        if (currentPath?.startsWith(`${authUser.id}/`)) {
          const { error: removeError } = await supabase.storage.from('studyloop-avatars').remove([currentPath])
          if (removeError) console.warn('Could not remove previous profile image from Storage.', removeError.message)
        }
        const updatedUser = await getAuthenticatedUser()
        if(user)setUser(await attachAvatar(user,updatedUser))
        return
      }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new ApiError('Välj en JPG-, PNG- eller WebP-bild.')
      if (file.size > 2 * 1024 * 1024) throw new ApiError('Bilden får vara högst 2 MB.')
      const extension = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp'
      const path = `${authUser.id}/${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await supabase.storage.from('studyloop-avatars').upload(path, file, {
        contentType: file.type,
        cacheControl: '3600',
        upsert: false,
      })
      if (uploadError) throw new ApiError('Bilden kunde inte laddas upp. Kontrollera att profilbildslagringen är aktiverad.')
      const { error: metadataError } = await supabase.auth.updateUser({ data: { studyloop_avatar_path: path } })
      if (metadataError) {
        await supabase.storage.from('studyloop-avatars').remove([path])
        throw new ApiError('Bilden laddades upp men kunde inte sparas på profilen. Försök igen.')
      }
      if (currentPath?.startsWith(`${authUser.id}/`)) {
        const { error: removeError } = await supabase.storage.from('studyloop-avatars').remove([currentPath])
        if (removeError) console.warn('Could not remove previous profile image from Storage.', removeError.message)
      }
      const updatedUser = await getAuthenticatedUser()
      if(user)setUser(await attachAvatar(user,updatedUser))
    },
    deleteAccount:async(confirmation)=>{
      const {data}=await supabase.auth.getSession()
      if(!user||!tokenRef.current||!data.session)throw new ApiError('Logga in igen innan du raderar kontot.')
      await clearSyncedAccountCache(user.id,data.session.user.id)
      await deleteMe(tokenRef.current,confirmation)
      await supabase.auth.signOut()
      localStorage.removeItem(TOKEN_KEY);tokenRef.current=null;setToken(null);setUser(null)
    },
    logout: async () => {
      try {
        const {data}=await supabase.auth.getSession()
        if(user && data.session)await clearSyncedAccountCache(user.id,data.session.user.id)
      }catch(error){window.alert(error instanceof Error?error.message:'Den lokala datan kunde inte rensas säkert.');return}
      const currentToken = tokenRef.current
      if (currentToken) void apiLogout(currentToken).catch(() => undefined)
      void supabase.auth.signOut()
      localStorage.removeItem(TOKEN_KEY)
      tokenRef.current = null
      setToken(null)
      setUser(null)
    },
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
