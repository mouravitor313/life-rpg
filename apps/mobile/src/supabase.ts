import 'react-native-url-polyfill/auto';
// Instala um `localStorage` síncrono guardado em SQLite, dentro da área privada do app.
// Não é cifrado: migrar a sessão para o cofre do Android está no roadmap.
import 'expo-sqlite/localStorage/install';

import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Nulo quando o .env.local não foi preenchido; a tela avisa em vez de quebrar. */
export const supabase =
  url && key
    ? createClient(url, key, {
        auth: {
          storage: localStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
        },
      })
    : null;

// Renova a sessão só com o app em primeiro plano.
if (supabase) {
  const client = supabase;
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void client.auth.startAutoRefresh();
    else void client.auth.stopAutoRefresh();
  });
}
