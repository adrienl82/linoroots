import { lazy, Suspense, useEffect, useRef } from 'react'
import { createHashRouter, RouterProvider, useNavigate } from 'react-router'
import { AppStatus } from './components/AppStatus'
import { ConfirmHost } from './components/ConfirmDialog'
import { startAutoBackup } from './lib/autoBackup'
import { createDemoTree } from './lib/demo'
import { EnhancePage } from './pages/EnhancePage'
import { BookPage } from './pages/BookPage'
import { HomePage } from './pages/HomePage'
import { PrintPage } from './pages/PrintPage'
import { MediaPage } from './pages/MediaPage'
import { PeoplePage } from './pages/PeoplePage'
import { PersonPage } from './pages/PersonPage'
import { SettingsPage } from './pages/SettingsPage'
import { SourcesPage } from './pages/SourcesPage'
import { ToolsPage } from './pages/ToolsPage'
import { TreeShell } from './pages/TreeShell'
import { TreeViewPage } from './pages/TreeViewPage'

// Leaflet n'est chargé que lorsqu'on ouvre la carte
const MapPage = lazy(() => import('./pages/MapPage').then((m) => ({ default: m.MapPage })))

/** #/demo : crée l'arbre de démonstration et l'ouvre */
function DemoRoute() {
  const navigate = useNavigate()
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    createDemoTree().then((id) => navigate(`/tree/${id}`, { replace: true }))
  }, [navigate])
  return null
}

// Routeur par hash : fonctionne hors ligne, depuis un hébergement statique ou un fichier local
const router = createHashRouter([
  { path: '/', element: <HomePage /> },
  { path: '/demo', element: <DemoRoute /> },
  {
    path: '/tree/:treeId',
    element: <TreeShell />,
    children: [
      { index: true, element: <TreeViewPage /> },
      { path: 'people', element: <PeoplePage /> },
      { path: 'person/:personId', element: <PersonPage /> },
      { path: 'media', element: <MediaPage /> },
      { path: 'media/:mediaId/enhance', element: <EnhancePage /> },
      { path: 'sources', element: <SourcesPage /> },
      { path: 'map', element: <Suspense fallback={null}><MapPage /></Suspense> },
      { path: 'tools', element: <ToolsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'print', element: <PrintPage /> },
      { path: 'book', element: <BookPage /> },
    ],
  },
])

export default function App() {
  // sauvegardes automatiques dans le dossier choisi (si activées et autorisées)
  useEffect(() => startAutoBackup(), [])
  return (
    <>
      <RouterProvider router={router} />
      <ConfirmHost />
      <AppStatus />
    </>
  )
}
