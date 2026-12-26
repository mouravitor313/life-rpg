import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { checkInstallerEnv } from './installerEnv.ts'

export default defineConfig(({ command, mode }) => {
  // O Tauri define TAURI_ENV_PLATFORM ao empacotar; o `vite build` avulso segue sem exigir o .env.local.
  if (command === 'build' && process.env['TAURI_ENV_PLATFORM']) {
    checkInstallerEnv(loadEnv(mode, import.meta.dirname, 'VITE_'))
  }
  return {
    plugins: [react()],
    clearScreen: false,
    // Sem isso o Vite observa o build do Rust e enche o terminal de erros EBUSY.
    server: { port: 5173, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  }
})
