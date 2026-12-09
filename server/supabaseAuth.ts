import { createClient, type User } from '@supabase/supabase-js'

let client: ReturnType<typeof createClient> | undefined

function getAuthClient() { // Skapar klient för autentisering
  if (client) return client
  const url = process.env.SUPABASE_URL?.trim()
  const key = process.env.SUPABASE_SECRET_KEY?.trim()
  if (!url || !key) throw new Error('Supabase server auth is not configured.')
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return client
}

export async function verifySupabaseAccessToken(accessToken: string): Promise<User | null> { // Verifierar användarens token
  try {
    const { data, error } = await getAuthClient().auth.getUser(accessToken)
    return error ? null : data.user
  } catch {
    return null
  }
}