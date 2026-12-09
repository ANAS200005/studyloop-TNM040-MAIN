import { createClient } from '@supabase/supabase-js' // Skapar klient för Supabase

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error('Supabase-miljövariabler saknas. Fyll i .env.local och starta om Vite.')
}

export const supabase = createClient(supabaseUrl, supabasePublishableKey)
