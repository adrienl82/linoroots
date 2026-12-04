import { Cake, Cross, Heart } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ID } from '../../db/types'
import { useTree } from '../../hooks/treeContext'
import { useStoredState } from '../../hooks/useTreeData'
import { parseStoredDate } from '../../lib/dates'
import { fullName } from '../../lib/graph'
import { Card, EmptyState, Select } from '../ui'

interface Anniversary {
  key: string
  kind: 'birth' | 'marriage' | 'death'
  month: number
  day: number
  year: number
  personIds: ID[]
  living: boolean
}

const ICON = { birth: Cake, marriage: Heart, death: Cross }

/** Anniversaires de naissance, de mariage et de décès (dates complètes uniquement) */
export function CalendarTab() {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const [filter, setFilter] = useStoredState<'all' | 'living'>('calendar.filter', 'all')
  const today = new Date()

  const items = useMemo(() => {
    const out: Anniversary[] = []
    const exact = (stored?: string) => {
      const p = parseStoredDate(stored)
      return p?.mod === 'exact' && p.d1?.d && p.d1.m && p.d1.y ? { d: p.d1.d, m: p.d1.m, y: p.d1.y } : undefined
    }
    for (const p of idx.persons.values()) {
      const b = exact(idx.firstEvent(p.id, ['BIRT'])?.date)
      if (b) out.push({ key: `b${p.id}`, kind: 'birth', month: b.m, day: b.d, year: b.y, personIds: [p.id], living: !p.deceased })
      const d = exact(idx.firstEvent(p.id, ['DEAT'])?.date)
      if (d) out.push({ key: `d${p.id}`, kind: 'death', month: d.m, day: d.d, year: d.y, personIds: [p.id], living: false })
    }
    for (const f of idx.families.values()) {
      const m = exact(idx.firstEvent(f.id, ['MARR'])?.date)
      if (!m || idx.firstEvent(f.id, ['DIV'])) continue
      const ids = [f.partner1Id, f.partner2Id].filter((x): x is ID => !!x)
      const living = ids.length > 0 && ids.every((id) => !idx.person(id)?.deceased)
      out.push({ key: `m${f.id}`, kind: 'marriage', month: m.m, day: m.d, year: m.y, personIds: ids, living })
    }
    return out
  }, [idx])

  const shown = items.filter((a) => filter === 'all' || a.living)
  // jours avant le prochain anniversaire
  const daysUntil = (a: Anniversary) => {
    const y = today.getFullYear()
    const start = new Date(y, today.getMonth(), today.getDate())
    let next = new Date(y, a.month - 1, a.day)
    if (next < start) next = new Date(y + 1, a.month - 1, a.day)
    return Math.round((next.getTime() - start.getTime()) / 86400000)
  }
  const upcoming = shown.map((a) => ({ a, n: daysUntil(a) })).filter((x) => x.n <= 30).sort((x, y) => x.n - y.n)
  const monthName = (m: number) => new Intl.DateTimeFormat(i18n.language, { month: 'long' }).format(new Date(2000, m - 1, 1))

  const Row = ({ a, n }: { a: Anniversary; n?: number }) => {
    const Icon = ICON[a.kind]
    // dans « À venir », un anniversaire déjà passé cette année tombe l'an prochain
    const passed = a.month < today.getMonth() + 1 || (a.month === today.getMonth() + 1 && a.day < today.getDate())
    const years = today.getFullYear() - a.year + (n !== undefined && passed ? 1 : 0)
    return (
      <li className="flex items-center gap-3 py-1.5 text-sm">
        <span className="w-14 shrink-0 text-right tabular-nums text-stone-500">{a.day} {monthName(a.month).slice(0, 4)}.</span>
        <Icon size={15} className={a.kind === 'birth' ? 'text-brand-600' : a.kind === 'marriage' ? 'text-rose-500' : 'text-stone-500'} aria-label={t(`calendar.kind.${a.kind}`)} />
        <span className="min-w-0 flex-1">
          {a.personIds.map((id, i) => (
            <span key={id}>{i > 0 && ' & '}<Link to={`/tree/${idx.data.tree.id}/person/${id}`} className="font-medium hover:text-brand-700">{fullName(idx.person(id))}</Link></span>
          ))}
          <span className="text-stone-500"> — {t(`calendar.label.${a.kind}${a.living || a.kind !== 'birth' ? '' : 'Past'}`, { year: a.year, count: years })}</span>
        </span>
        {n !== undefined && <span className="shrink-0 text-xs text-brand-700">{n === 0 ? t('calendar.today') : t('calendar.inDays', { count: n })}</span>}
      </li>
    )
  }

  if (!items.length) return <EmptyState title={t('calendar.empty')}>{t('calendar.emptyHint')}</EmptyState>
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <p className="mr-auto text-sm text-stone-500">{t('calendar.intro')}</p>
        <Select value={filter} onChange={(e) => setFilter(e.target.value as 'all' | 'living')} className="w-auto! py-1!" aria-label={t('calendar.filter')}>
          <option value="all">{t('calendar.all')}</option>
          <option value="living">{t('calendar.livingOnly')}</option>
        </Select>
      </div>
      <Card className="p-4">
        <h3 className="mb-1 font-semibold">{t('calendar.upcoming')}</h3>
        {upcoming.length ? <ul className="divide-y divide-stone-100">{upcoming.map(({ a, n }) => <Row key={a.key} a={a} n={n} />)}</ul> : <p className="text-sm text-stone-500">{t('calendar.noUpcoming')}</p>}
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
          const list = shown.filter((a) => a.month === m).sort((x, y) => x.day - y.day)
          if (!list.length) return null
          return (
            <Card key={m} className="p-4">
              <h3 className="mb-1 font-semibold first-letter:uppercase">{monthName(m)}</h3>
              <ul className="divide-y divide-stone-100">{list.map((a) => <Row key={a.key} a={a} />)}</ul>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
