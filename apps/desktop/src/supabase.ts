import { createSessionStorage, type SecretVault } from '@life-rpg/data'
import { createClient } from '@supabase/supabase-js'
import { invoke, isTauri } from '@tauri-apps/api/core'

const url = import.meta.env['VITE_SUPABASE_URL'] as string | undefined
const key = import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'] as string | undefined

/** Cofre do Windows (Gerenciador de Credenciais), pelos comandos de `src-tauri/src/vault.rs`. */
const vault: SecretVault = {
  get: (name) => invoke<string | null>('vault_get', { name }),
  set: (name, value) => invoke('vault_set', { name, value }),
  delete: (name) => invoke('vault_delete', { name }),
}

// No navegador não há cofre: o Supabase usa o localStorage, como sempre.
const options = isTauri()
  ? { auth: { storage: createSessionStorage({ vault, legacy: window.localStorage, warn: console.warn }) } }
  : undefined

/** Nulo quando o .env.local não foi preenchido; a tela avisa em vez de quebrar. */
export const supabase = url && key ? createClient(url, key, options) : null
