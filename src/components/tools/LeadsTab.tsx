import { useLiveQuery } from 'dexie-react-hooks'
import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { db } from '../../db/db'
import { useTree } from '../../hooks/treeContext'
import { useStoredState } from '../../hooks/useTreeData'
import { computeLeads, type LeadKind } from '../../lib/analysis/leads'
import { lifespan } from '../../lib/format'
import { fullName } from '../../lib/graph'
import { Avatar } from '../Avatar'
import { Badge, Button, Card, EmptyState } from '../ui'

const KINDS: LeadKind[] = ['noFather', 'noMother', 'noBirthDate', 'noBirthPlace', 'approxBirth', 'noDeath', 'noMarriage', 'noSource']

/** Fiches à compléter, triées par priorité (ancêtres directs d'abord) */
export function LeadsTab() {
  const { t } = useTranslation()
  const idx = useTree()
  const treeId = idx.data.tree.id
  const cited = useLiveQuery(async () => new Set((await db.citations.where('treeId').equals(treeId).toArray()).map((c) => c.targetId)), [treeId])
  const [ancestorsOnly, setAncestorsOnly] = useStoredState('leads.ancestorsOnly', true)
  const [kindFilter, setKindFilter] = useState<LeadKind | ''>('')
  const leads = useMemo(() => (cited ? computeLeads(idx, cited) : []), [idx, cited])
  const shown = leads.filter((l) => (!ancestorsOnly || l.sosa !== undefined) && (!kindFilter || l.kinds.includes(kindFilter)))
  const counts = Object.fromEntries(KINDS.map((k) => [k, leads.filter((l) => (!ancestorsOnly || l.sosa !== undefined) && l.kinds.includes(k)).length]))

  if (!cited) return <p className="text-sm text-stone-500">{t('common.loading')}</p>
  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-500">{t('leads.intro')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="mr-2 flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={ancestorsOnly} onChange={(e) => setAncestorsOnly(e.target.checked)} className="accent-brand-600" />
          {t('leads.ancestorsOnly')}
        </label>
        <Button size="sm" variant={kindFilter === '' ? 'primary' : 'secondary'} onClick={() => setKindFilter('')}>{t('people.all')}</Button>
        {KINDS.filter((k) => counts[k] > 0).map((k) => (
          <Button key={k} size="sm" variant={kindFilter === k ? 'primary' : 'secondary'} onClick={() => setKindFilter(k)}>
            {t(`leads.kinds.${k}`)} ({counts[k]})
          </Button>
        ))}
      </div>
      {shown.length === 0 ? (
        <EmptyState title={t('leads.none')} />
      ) : (
        <Card>
          <ul className="divide-y divide-stone-100">
            {shown.slice(0, 300).map((l) => {
              const p = idx.person(l.personId)!
              return (
                <li key={l.personId} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                  <Avatar person={p} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Link to={`/tree/${treeId}/person/${p.id}`} className="truncate font-medium hover:text-brand-700">{fullName(p) || t('person.unnamed')}</Link>
                      {l.sosa !== undefined && <Badge tone="blue">Sosa {l.sosa}</Badge>}
                      <span className="text-xs text-stone-500">{lifespan(idx, p.id, t)}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {l.kinds.map((k) => <Badge key={k} tone={k === 'noFather' || k === 'noMother' ? 'amber' : 'stone'}>{t(`leads.kinds.${k}`)}</Badge>)}
                    </div>
                  </div>
                  <Link to={`/tree/${treeId}/person/${p.id}?tab=search`}>
                    <Button size="sm" icon={<Search size={14} />}>{t('leads.search')}</Button>
                  </Link>
                </li>
              )
            })}
          </ul>
        </Card>
      )}
    </div>
  )
}
