import { BookOpen, Network, Printer, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { FanChart } from '../components/tree/FanChart'
import { layoutOptions, TREE_VIEWS, type TreeView } from '../lib/treeViews'
import { updateTree, type RelativeKind } from '../db/repo'
import type { ID, Person } from '../db/types'
import { PersonForm, type PersonFormMode } from '../components/PersonForm'
import { PersonPicker } from '../components/inputs'
import { PersonPanel } from '../components/tree/PersonPanel'
import { TreeCanvas } from '../components/tree/TreeCanvas'
import { Button, EmptyState, Select } from '../components/ui'
import { useTree } from '../hooks/treeContext'
import { useStoredState } from '../hooks/useTreeData'
import { computeLayout, type LayoutNode } from '../lib/layout'

export function TreeViewPage() {
  const { t } = useTranslation()
  const idx = useTree()
  const [params, setParams] = useSearchParams()
  const [form, setForm] = useState<PersonFormMode | null>(null)
  const [ancestors, setAncestors] = useStoredState('tree.ancestors', 3)
  const [descendants, setDescendants] = useStoredState('tree.descendants', 2)
  const [siblings, setSiblings] = useStoredState('tree.siblings', true)
  const [collaterals, setCollaterals] = useStoredState('tree.collaterals', false)
  const [view, setView] = useStoredState<TreeView>('tree.view', 'family')

  const requested = params.get('focus') ?? undefined
  const focusId: ID | undefined =
    (requested && idx.persons.has(requested) ? requested : undefined) ??
    (idx.data.tree.homePersonId && idx.persons.has(idx.data.tree.homePersonId) ? idx.data.tree.homePersonId : undefined) ??
    idx.data.persons[0]?.id
  const [selectedId, setSelectedId] = useState<ID | undefined>(undefined)
  const selected = idx.person(selectedId)

  const layout = useMemo(
    () => (focusId ? computeLayout(idx, focusId, layoutOptions(view, { ancestors, descendants, siblings, collaterals })) : null),
    [idx, focusId, ancestors, descendants, siblings, collaterals, view],
  )

  // centrer ici : ne change pas le panneau ouvert (ou fermé)
  const recenter = (id: ID) => setParams({ focus: id }, { replace: false })
  const onGhost = (g: NonNullable<LayoutNode['ghost']>) => {
    const child = idx.person(g.childId)
    if (child) setForm({ type: 'relative', anchor: child, kind: g.kind })
  }
  const addRel = (anchor: Person, kind: RelativeKind, familyId?: ID) => setForm({ type: 'relative', anchor, kind, familyId })

  if (!focusId || !layout) {
    return (
      <div className="mx-auto max-w-xl p-10">
        <EmptyState icon={<Network size={48} />} title={t('tree.emptyTitle')}>
          <p className="mb-4">{t('tree.emptyText')}</p>
          <Button variant="primary" icon={<UserPlus size={16} />} onClick={() => setForm({ type: 'create' })}>{t('tree.addFirst')}</Button>
        </EmptyState>
        {form && <PersonForm mode={form} onClose={() => setForm(null)} />}
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-stone-200 bg-surface px-4 py-2">
        <div className="w-72">
          <PersonPicker value={undefined} onChange={(id) => id && recenter(id)} placeholder={t('tree.jumpTo')} />
        </div>
        <div className="flex overflow-hidden rounded-lg border border-stone-300" role="radiogroup" aria-label={t('tree.views.label')}>
          {TREE_VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              onClick={() => setView(v)}
              className={`cursor-pointer px-3 py-1.5 text-sm ${view === v ? 'bg-brand-600 text-white' : 'bg-surface text-stone-600 hover:bg-stone-100'}`}
            >
              {t(`tree.views.${v}`)}
            </button>
          ))}
        </div>
        {view !== 'descendants' && <label className="flex items-center gap-2 text-sm text-stone-600">
          {t('tree.ancestors')}
          <Select value={ancestors} onChange={(e) => setAncestors(+e.target.value)} className="w-auto! py-1!">
            {(view === 'fan' ? [2, 3, 4, 5, 6, 7, 8] : [0, 1, 2, 3, 4, 5, 6, 8]).map((n) => <option key={n} value={n}>{n}</option>)}
          </Select>
        </label>}
        {view !== 'fan' && <label className="flex items-center gap-2 text-sm text-stone-600">
          {t('tree.descendants')}
          <Select value={descendants} onChange={(e) => setDescendants(+e.target.value)} className="w-auto! py-1!">
            {[0, 1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
          </Select>
        </label>}
        {view === 'family' && <>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-stone-600">
            <input type="checkbox" checked={siblings} onChange={(e) => setSiblings(e.target.checked)} className="accent-brand-600" />
            {t('tree.showSiblings')}
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-stone-600" title={t('tree.showCollateralsHint')}>
            <input type="checkbox" checked={collaterals} onChange={(e) => setCollaterals(e.target.checked)} className="accent-brand-600" disabled={ancestors < 1} />
            {t('tree.showCollaterals')}
          </label>
        </>}
        <div className="ml-auto flex gap-2">
          <Link to={`/tree/${idx.data.tree.id}/print?${new URLSearchParams({ focus: focusId, view, anc: String(ancestors), desc: String(descendants), sib: siblings ? '1' : '0', col: collaterals ? '1' : '0' })}`}>
            <Button size="sm" icon={<Printer size={14} />}>{t('tree.print')}</Button>
          </Link>
          <Link to={`/tree/${idx.data.tree.id}/book`}>
            <Button size="sm" icon={<BookOpen size={14} />}>{t('tree.book')}</Button>
          </Link>
          <Button size="sm" variant="primary" icon={<UserPlus size={14} />} onClick={() => setForm({ type: 'create' })}>{t('tree.addPerson')}</Button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          {view === 'fan' ? (
            <FanChart focusId={focusId} generations={Math.max(ancestors, 2)} selectedId={selectedId} onSelect={setSelectedId} onRecenter={recenter} onGhost={onGhost} onBackgroundClick={() => setSelectedId(undefined)} />
          ) : (
          <TreeCanvas
            layout={layout}
            focusId={focusId}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onBackgroundClick={() => setSelectedId(undefined)}
            onRecenter={recenter}
            onGhost={onGhost}
            onQuickAdd={(id, kind, familyId) => { const p = idx.person(id); if (p) addRel(p, kind, familyId) }}
          />
          )}
        </div>
        {selected && (
          <PersonPanel
            person={selected}
            onClose={() => setSelectedId(undefined)}
            onEdit={() => setForm({ type: 'edit', person: selected })}
            onAdd={(kind, familyId) => addRel(selected, kind, familyId)}
            onRecenter={() => recenter(selected.id)}
            onSetHome={() => updateTree(idx.data.tree.id, { homePersonId: selected.id })}
            onSelect={setSelectedId}
          />
        )}
      </div>
      {form && <PersonForm mode={form} onClose={() => setForm(null)} onSaved={(p) => form.type === 'create' && recenter(p.id)} />}
    </div>
  )
}
