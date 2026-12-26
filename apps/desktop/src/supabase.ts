import { createClient } from '@supabase/supabase-js'

const url = import.meta.env['VITE_SUPABASE_URL'] as string | undefined
const key = import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'] as string | undefined

/** Nulo quando o .env.local não foi preenchido; a tela avisa em vez de quebrar. */
export const supabase = url && key ? createClient(url, key) : null
