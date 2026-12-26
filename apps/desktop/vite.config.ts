import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // Sem isso o Vite observa o build do Rust e enche o terminal de erros EBUSY.
  server: { port: 5173, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
})
