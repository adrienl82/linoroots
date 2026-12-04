import { Merge, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { deleteUnusedPlaces, mergePlaces, updatePlace } from '../../db/repo'
import type { ID } from '../../db/types'
import { useTree } from '../../hooks/treeContext'
import { findSimilarPlaces, type PlaceGroup } from '../../lib/analysis/places'
import { normalizeText } from '../../lib/graph'
import { askConfirm } from '../ConfirmDialog'
import { Button, Card, EmptyState, Input } from '../ui'

function GroupCard({ group, usage }: { group: PlaceGroup; usage: Map<ID, number> }) {
  const { t } = useTranslation()
  const [keepId, setKeepId] = useState(group.suggestedId)
  const [name, setName] = useState(group.places.find((p) => p.id === group.suggestedId)!.name)
  return (
    <Card className="p-4">
      <ul className="space-y-1">
        {group.places.map((p) => (
          <li key={p.id}>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="radio" checked={keepId === p.id} onChange={() => { setKeepId(p.id); setName(p.name) }} className="accent-brand-600" />
              <span className="flex-1">{p.name}</span>
              <span className="text-xs text-stone-500">{t('places.usage', { count: usage.get(p.id) ?? 0 })}{p.lat !== undefined ? ' · 📍' : ''}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} className="max-w-md flex-1" aria-label={t('places.finalName')} />
        <Button size="sm" variant="primary" icon={<Merge size={14} />}
          onClick={() => mergePlaces(keepId, group.places.map((p) => p.id).filter((id) => id !== keepId), name)}>
          {t('places.merge', { count: group.places.length })}
        </Button>
      </div>
    </Card>
  )
}

/** Doublons de lieux, renommage et nettoyage */
export function PlacesTab() {
  const { t } = useTranslation()
  const idx = useTree()
  const [q, setQ] = useState('')
  const [removed, setRemoved] = useState<number | null>(null)
  const places = useMemo(() => [...idx.places.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr')), [idx])
  const usage = useMemo(() => {
    const m = new Map<ID, number>()
    for (const e of idx.data.events) if (e.placeId) m.set(e.placeId, (m.get(e.placeId) ?? 0) + 1)
    return m
  }, [idx])
  const groups = useMemo(() => findSimilarPlaces(places, usage), [places, usage])
  const unused = places.filter((p) => !usage.get(p.id)).length
  const filtered = q ? places.filter((p) => normalizeText(p.name).includes(normalizeText(q))) : places

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h3 className="font-semibold">{t('places.similarTitle')}</h3>
        <p className="text-sm text-stone-500">{t('places.similarHint')}</p>
        {groups.length === 0
          ? <EmptyState title={t('places.noSimilar')} />
          : groups.map((g) => <GroupCard key={g.places.map((p) => p.id).join()} group={g} usage={usage} />)}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="mr-auto font-semibold">{t('places.allTitle', { count: places.length })}</h3>
          {unused > 0 && (
            <Button size="sm" icon={<Trash2 size={14} />} onClick={async () => {
              if (await askConfirm({ title: t('places.cleanTitle'), message: t('places.cleanConfirm', { count: unused }), confirmLabel: t('common.delete'), tone: 'danger' })) {
                setRemoved(await deleteUnusedPlaces(idx.data.tree.id))
              }
            }}>
              {t('places.clean', { count: unused })}
            </Button>
          )}
        </div>
        {removed !== null && <p className="text-sm text-brand-700">{t('places.cleaned', { count: removed })}</p>}
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('places.search')} className="max-w-sm" />
        <Card>
          <ul className="divide-y divide-stone-100">
            {filtered.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-1.5">
                <Input
                  defaultValue={p.name}
                  onBlur={(e) => e.target.value.trim() && e.target.value !== p.name && updatePlace(p.id, { name: e.target.value.trim() })}
                  className="flex-1 border-transparent! shadow-none! hover:border-stone-300! focus:border-brand-500!"
                  aria-label={t('places.rename')}
                />
                <span className="w-28 shrink-0 text-right text-xs text-stone-500">{t('places.usage', { count: usage.get(p.id) ?? 0 })}</span>
              </li>
            ))}
          </ul>
        </Card>
      </section>
    </div>
  )
}
