import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './i18n'
import './index.css'
import App from './App.tsx'
import { requestPersistentStorage } from './db/db'
import './db/history'

// application installable et hors ligne (seulement la version compilée : pas en « npm run dev »)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => undefined))
}

// outil de test en développement : évaluer la détection de visages depuis la console
if (import.meta.env.DEV) {
  import('./lib/faceDetect').then((m) => { (window as unknown as Record<string, unknown>).__detectFaces = m.detectFaces })
}

// local-first : on demande au navigateur de conserver les données
requestPersistentStorage().catch(() => undefined)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
