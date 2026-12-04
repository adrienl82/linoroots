import { BookOpen, Image, Map, Network, Settings, Users, Wrench } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, Outlet, useParams } from 'react-router'
import { TreeContext } from '../hooks/treeContext'
import { useTreeIndex } from '../hooks/useTreeData'
import { EmptyState } from '../components/ui'
import { ThemeToggle } from '../components/ThemeToggle'
import { LanguageToggle } from '../components/LanguageToggle'
import { UndoButton } from '../components/UndoButton'

const NAV = [
  { to: '', icon: Network, key: 'tree', end: true },
  { to: 'people', icon: Users, key: 'people' },
  { to: 'media', icon: Image, key: 'media' },
  { to: 'sources', icon: BookOpen, key: 'sources' },
  { to: 'map', icon: Map, key: 'map' },
  { to: 'tools', icon: Wrench, key: 'tools' },
  { to: 'settings', icon: Settings, key: 'settings' },
]

export function TreeShell() {
  const { t } = useTranslation()
  const { treeId } = useParams()
  const idx = useTreeIndex(treeId)

  if (idx === undefined) return <div className="p-10 text-stone-500">{t('common.loading')}</div>
  if (idx === null) {
    return (
      <div className="mx-auto max-w-lg p-10">
        <EmptyState title={t('tree.notFound')}><Link to="/" className="text-brand-700 underline">{t('nav.home')}</Link></EmptyState>
      </div>
    )
  }

  return (
    <TreeContext.Provider value={idx}>
      <div className="flex h-full flex-col">
        <header className="flex items-center gap-4 border-b border-stone-200 bg-surface px-4 print:hidden">
          <Link to="/" className="flex items-center gap-2 py-2.5" title={t('nav.home')}>
            <img src="./favicon.svg" alt="" className="h-7 w-7" />
            <span className="hidden font-bold sm:inline">Linoroots</span>
          </Link>
          <span className="truncate text-sm font-medium text-stone-500">/ {idx.data.tree.name}</span>
          <nav className="ml-auto flex overflow-x-auto">
            {NAV.map(({ to, icon: Icon, key, end }) => (
              <NavLink
                key={key}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors ${
                    isActive ? 'border-brand-600 text-brand-700' : 'border-transparent text-stone-500 hover:text-stone-800'
                  }`
                }
              >
                <Icon size={16} />
                <span className="hidden md:inline">{t(`nav.${key}`)}</span>
              </NavLink>
            ))}
          </nav>
          <UndoButton />
          <LanguageToggle />
          <ThemeToggle />
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto print:overflow-visible">
          <Outlet />
        </main>
      </div>
    </TreeContext.Provider>
  )
}
