import 'react-native-url-polyfill/auto';
// Instala um `localStorage` síncrono guardado em SQLite, dentro da área privada do app.
// Não é cifrado: serve ao cache e à fila de saída. A sessão fica no cofre do Android.
import 'expo-sqlite/localStorage/install';

import { createSessionStorage } from '@life-rpg/data';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Valores cifrados com uma chave do Android Keystore. */
const storage = createSessionStorage({
  vault: {
    get: (name) => SecureStore.getItemAsync(name),
    set: (name, value) => SecureStore.setItemAsync(name, value),
    delete: (name) => SecureStore.deleteItemAsync(name),
  },
  legacy: localStorage,
  warn: console.warn,
});

/** Nulo quando o .env.local não foi preenchido; a tela avisa em vez de quebrar. */
export const supabase =
  url && key
    ? createClient(url, key, {
        auth: {
          storage,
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
