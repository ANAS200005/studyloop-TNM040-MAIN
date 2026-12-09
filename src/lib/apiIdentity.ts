import { cloudEnabled } from './cloudRuntime' // Användaridentitet vid API-anrop

/** Molnläget kräver en Supabase-session och använder inte en äldre lokal session som reserv. */
export async function apiAccessToken(legacyToken: string): Promise<string> {
  if (!cloudEnabled) return legacyToken
  const {supabase} = await import('./supabase')
  const {data,error} = await supabase.auth.getSession()
  if (error || !data.session) throw new Error('Logga in med Supabase igen.')
  return data.session.access_token
}
