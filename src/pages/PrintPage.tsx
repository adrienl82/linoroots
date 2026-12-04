import { ArrowLeft, Printer } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { Button, Input, Select } from '../components/ui'
import { FanChart } from '../components/tree/FanChart'
import { PersonCard } from '../components/tree/PersonCard'
import { useTree } from '../hooks/treeContext'
import { fullName } from '../lib/graph'
import { computeLayout } from '../lib/layout'
import { layoutOptions, TREE_VIEWS, type TreeView } from '../lib/treeViews'

/** Largeur / hauteur utiles d'une page A4 (marges 10 mm), en pixels CSS */
const PAGE = { landscape: { w: 1046, h: 718 }, portrait: { w: 718, h: 1046 } }
const HEADER = 70

/** Impression d'un arbre en mode clair : on retire le thème sombre le temps de la page */
export function useLightForPrint() {
  useEffect(() => {
    const html = document.documentElement
    const wasDark = html.classList.contains('dark')
    html.classList.remove('dark')
    return () => { if (wasDark) html.classList.add('dark') }
  }, [])
}

export function PrintPage() {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const navigate = useNavigate()
  const [p] = useSearchParams()
  const focusId = p.get('focus') && idx.persons.has(p.get('focus')!) ? p.get('focus')! : idx.data.tree.homePersonId ?? idx.data.persons[0]?.id
  const view = (TREE_VIEWS as readonly string[]).includes(p.get('view') ?? '') ? (p.get('view') as TreeView) : 'family'
  const opts = { ancestors: +(p.get('anc') ?? 3), descendants: +(p.get('desc') ?? 2), siblings: p.get('sib') !== '0', collaterals: p.get('col') === '1' }
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>(view === 'descendants' ? 'portrait' : 'landscape')
  const [title, setTitle] = useState(() => t('print.defaultTitle', { name: fullName(idx.person(focusId)) }))
  useLightForPrint()

  const layout = useMemo(() => (focusId && view !== 'fan' ? computeLayout(idx, focusId, layoutOptions(view, opts)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [idx, focusId, view, opts.ancestors, opts.descendants, opts.siblings, opts.collaterals])
  if (!focusId) return null

  const page = PAGE[orientation]
  const area = { w: page.w, h: page.h - HEADER }
  // sans les cases « + Ajouter » ni leurs traits pointillés
  const nodes = layout?.nodes.filter((n) => n.role !== 'ghost') ?? []
  const edges = layout?.edges.filter((e) => !e.dashed) ?? []
  const b = layout?.bounds ?? { minX: 0, minY: 0, maxX: 1, maxY: 1 }
  const w = b.maxX - b.minX, h = b.maxY - b.minY
  const scale = Math.min(1, area.w / w, area.h / h)

  return (
    <div className="min-h-full bg-stone-100 p-6 print:bg-white print:p-0">
      <style>{`@page { size: A4 ${orientation}; margin: 10mm }`}</style>
      <div className="mx-auto mb-4 flex max-w-5xl flex-wrap items-center gap-3 print:hidden">
        <Button variant="ghost" icon={<ArrowLeft size={16} />} onClick={() => navigate(-1)}>{t('enhance.back')}</Button>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} className="max-w-sm" aria-label={t('print.title')} />
        <Select value={orientation} onChange={(e) => setOrientation(e.target.value as 'landscape' | 'portrait')} className="w-auto!" aria-label={t('print.orientation')}>
          <option value="landscape">{t('print.landscape')}</option>
          <option value="portrait">{t('print.portrait')}</option>
        </Select>
        <Button variant="primary" icon={<Printer size={16} />} onClick={() => window.print()}>{t('print.print')}</Button>
        <p className="w-full text-xs text-stone-500">{scale < 0.45 ? t('print.tooSmall') : t('print.hint')}</p>
      </div>

      <div className="mx-auto bg-white shadow-lg print:shadow-none" style={{ width: page.w, height: page.h }}>
        <div className="flex h-[70px] items-end justify-between border-b border-stone-300 px-1 pb-2">
          <h1 className="text-xl font-bold text-stone-800">{title}</h1>
          <span className="text-xs text-stone-500">{idx.data.tree.name} · {new Date().toLocaleDateString(i18n.language)}</span>
        </div>
        {view === 'fan' ? (
          <div style={{ width: area.w, height: area.h }}>
            <FanChart focusId={focusId} generations={Math.max(opts.ancestors, 2)} onSelect={() => undefined} onRecenter={() => undefined} onGhost={() => undefined} interactive={false} />
          </div>
        ) : (
          <div className="relative overflow-hidden" style={{ width: area.w, height: area.h }}>
            <div
              className="absolute left-1/2 top-2 origin-top"
              style={{ width: w, height: h, transform: `translateX(-50%) scale(${scale})` }}
            >
              <div className="relative" style={{ transform: `translate(${-b.minX}px, ${-b.minY}px)` }}>
                <svg className="pointer-events-none absolute overflow-visible" style={{ left: b.minX, top: b.minY, width: w, height: h }} viewBox={`${b.minX} ${b.minY} ${w} ${h}`}>
                  {edges.map((e) => <path key={e.key} d={e.d} fill="none" stroke="#9e978a" strokeWidth={1.6} />)}
                </svg>
                {nodes.map((n) => (
                  <PersonCard key={n.key} node={n} person={idx.person(n.personId)} selected={false} detailed onClick={() => undefined} onDoubleClick={() => undefined} />
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
