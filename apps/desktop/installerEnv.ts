const URL_NAME = 'VITE_SUPABASE_URL'
const KEY_NAME = 'VITE_SUPABASE_PUBLISHABLE_KEY'

/**
 * Barra o empacotamento quando o app sairia sem conexão ou com segredo dentro.
 * As mensagens citam só o nome da variável, nunca o valor.
 */
export function checkInstallerEnv(env: Record<string, string>): void {
  const problems: string[] = []
  // O mesmo endereço que a CSP de `src-tauri/tauri.conf.json` libera.
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(env[URL_NAME] ?? '')) {
    problems.push(`${URL_NAME} ausente ou fora do formato https://<ref>.supabase.co`)
  }
  if (!/^sb_publishable_[\w-]+$/.test(env[KEY_NAME] ?? '')) {
    problems.push(`${KEY_NAME} ausente ou não é uma chave publicável (sb_publishable_...)`)
  }
  // O Vite embute no pacote toda variável VITE_, mesmo a que o código não usa.
  for (const name of Object.keys(env)) {
    if (name !== URL_NAME && name !== KEY_NAME) problems.push(`${name} iria para dentro do pacote; tire-a do ambiente`)
  }
  if (problems.length > 0) {
    throw new Error(`Instalador não gerado. Confira apps/desktop/.env.local:\n- ${problems.join('\n- ')}`)
  }
}
