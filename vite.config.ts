/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type ProxyOptions } from 'vite'

/**
 * Relais vers les bases généalogiques ouvertes qui n'autorisent pas les appels directs
 * depuis une page web (pas d'en-têtes CORS). Seuls ces deux services sont relayés :
 * ce n'est pas un proxy ouvert. Disponible avec `npm run dev` et `npm run preview`.
 */
const external: Record<string, ProxyOptions> = {
  '/ext/matchid': {
    target: 'https://deces.matchid.io',
    changeOrigin: true,
    rewrite: (p) => p.replace(/^\/ext\/matchid/, '/deces/api/v1'),
  },
  '/ext/wikitree': {
    target: 'https://api.wikitree.com',
    changeOrigin: true,
    rewrite: (p) => p.replace(/^\/ext\/wikitree/, '/api.php'),
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  server: { proxy: external },
  preview: { proxy: external },
  test: {
    environment: 'node',
    setupFiles: ['./src/test/setup.ts'],
  },
})
