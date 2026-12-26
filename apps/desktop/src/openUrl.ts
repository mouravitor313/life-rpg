import { isTauri } from '@tauri-apps/api/core'
import { openUrl as openInBrowser } from '@tauri-apps/plugin-opener'

/** Abre no navegador padrão. Na janela do Tauri, a permissão `opener:allow-open-url` só aceita http e https. */
export async function openUrl(url: string): Promise<void> {
  if (isTauri()) return openInBrowser(url)
  const tab = window.open(url, '_blank')
  if (!tab) throw new Error('O navegador bloqueou a nova aba. Permita pop-ups e tente de novo.')
  tab.opener = null
}
