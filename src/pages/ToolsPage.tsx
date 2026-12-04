import { AlertCircle, AlertTriangle, ArrowRight, Info, Merge } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ID, Person } from '../db/types'
import { Avatar } from '../components/Avatar'
import { PersonPicker } from '../components/inputs'
import { Badge, Button, Card, EmptyState, Tabs } from '../components/ui'
import { useTree } from '../hooks/treeContext'
import { useStoredState } from '../hooks/useTreeData'
import { checkConsistency, type Severity } from '../lib/analysis/consistency'
import { findDuplicates } from '../lib/analysis/duplicates'
import { mergePersons } from '../lib/analysis/merge'
import { findRelationship } from '../lib/analysis/relationship'
import { computeStats } from '../lib/analysis/stats'
import { formatDate } from '../lib/dates'
import { lifespan } from '../lib/format'
import { fullName, type TreeIndex } from '../lib/graph'
import { askConfirm } from '../components/ConfirmDialog'
import { CalendarTab } from '../components/tools/CalendarTab'
import { LeadsTab } from '../components/tools/LeadsTab'
import { PlacesTab } from '../components/tools/PlacesTab'
import { SosaTab } from '../components/tools/SosaTab'

type Tab = 'leads' | 'consistency' | 'duplicates' | 'places' | 'relationship' | 'sosa' | 'calendar' | 'stats'

export function ToolsPage() {
  const { t } = useTranslation()
  const [tab, setTab] = useStoredState<Tab>('tools.tab', 'consistency')
  return (
    <div className="mx-auto max-w-5xl p-6">
      <h1 className="mb-4 text-2xl font-bold">{t('tools.title')}</h1>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'leads', label: t('tools.leads') },
          { id: 'consistency', label: t('tools.consistency') },
          { id: 'duplicates', label: t('tools.duplicates') },
          { id: 'places', label: t('tools.places') },
          { id: 'relationship', label: t('tools.relationship') },
          { id: 'sosa', label: t('tools.sosa') },
          { id: 'calendar', label: t('tools.calendar') },
          { id: 'stats', label: t('tools.stats') },
        ]}
      />
      <div className="mt-5">
        {tab === 'leads' && <LeadsTab />}
        {tab === 'consistency' && <ConsistencyTab />}
        {tab === 'places' && <PlacesTab />}
        {tab === 'sosa' && <SosaTab />}
        {tab === 'calendar' && <CalendarTab />}
        {tab === 'duplicates' && <DuplicatesTab />}
        {tab === 'relationship' && <RelationshipTab />}
        {tab === 'stats' && <StatsTab />}
      </div>
    </div>
  )
}

function PersonLink({ p }: { p?: Person }) {
  const { t } = useTranslation()
  const idx = useTree()
  if (!p) return <span>?</span>
  return <Link to={`/tree/${idx.data.tree.id}/person/${p.id}`} className="font-medium text-brand-700 hover:underline">{fullName(p) || t('person.unnamed')}</Link>
}

const SEV: Record<Severity, { icon: typeof Info; cls: string; tone: 'red' | 'amber' | 'blue' }> = {
  error: { icon: AlertCircle, cls: 'text-red-600', tone: 'red' },
  warning: { icon: AlertTriangle, cls: 'text-amber-600', tone: 'amber' },
  info: { icon: Info, cls: 'text-sky-600', tone: 'blue' },
}

function ConsistencyTab() {
  const { t } = useTranslation()
  const idx = useTree()
  const issues = useMemo(() => checkConsistency(idx), [idx])
  const [filter, setFilter] = useState<Severity | ''>('')
  const counts = { error: 0, warning: 0, info: 0 }
  for (const i of issues) counts[i.severity]++
  const shown = issues.filter((i) => !filter || i.severity === filter)

  if (!issues.length) return <EmptyState title={t('tools.noIssues')}>{t('tools.noIssuesText')}</EmptyState>
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        <Button size="sm" variant={filter === '' ? 'primary' : 'secondary'} onClick={() => setFilter('')}>{t('people.all')} ({issues.length})</Button>
        {(Object.keys(counts) as Severity[]).map((s) => counts[s] > 0 && (
          <Button key={s} size="sm" variant={filter === s ? 'primary' : 'secondary'} onClick={() => setFilter(s)}>
            {t(`tools.severity.${s}`)} ({counts[s]})
          </Button>
        ))}
      </div>
      <Card>
        <ul className="divide-y divide-stone-100">
          {shown.map((issue, i) => {
            const { icon: Icon, cls } = SEV[issue.severity]
            const persons = issue.personIds.map((id) => idx.person(id))
            return (
              <li key={i} className="flex items-start gap-3 px-4 py-3 text-sm">
                <Icon size={18} className={`mt-0.5 shrink-0 ${cls}`} aria-label={t(`tools.severity.${issue.severity}`)} />
                <div className="flex-1">
                  <div className="flex flex-wrap gap-x-2">
                    {persons.map((p, j) => <span key={j}>{j > 0 && <span className="text-stone-400">→ </span>}<PersonLink p={p} /></span>)}
                  </div>
                  <div className="text-stone-600">{t(`issues.${issue.code}`, { ...issue.params, type: issue.params?.type ? t(`events.${issue.params.type}`) : undefined })}</div>
                </div>
              </li>
            )
          })}
        </ul>
      </Card>
    </div>
  )
}

function Compare({ idx, p }: { idx: TreeIndex; p: Person }) {
  const { t, i18n } = useTranslation()
  const b = idx.birth(p.id), d = idx.death(p.id)
  const { father, mother } = idx.parents(p.id)
  const spouses = idx.spouses(p.id).map((s) => s.spouse).filter(Boolean) as Person[]
  return (
    <div className="flex-1 space-y-1 text-sm">
      <div className="flex items-center gap-2">
        <Avatar person={p} size={36} />
        <PersonLink p={p} />
      </div>
      <div className="text-stone-600">{t('events.BIRT')} : {[formatDate(b?.date, t, i18n.language), idx.placeName(b?.placeId)].filter(Boolean).join(', ') || '—'}</div>
      <div className="text-stone-600">{t('events.DEAT')} : {[formatDate(d?.date, t, i18n.language), idx.placeName(d?.placeId)].filter(Boolean).join(', ') || '—'}</div>
      <div className="text-stone-600">{t('family.parents')} : {[father, mother].filter(Boolean).map((x) => fullName(x)).join(' & ') || '—'}</div>
      <div className="text-stone-600">{t('family.spouses')} : {spouses.map((x) => fullName(x)).join(', ') || '—'}</div>
      <div className="text-xs text-stone-400">{t('tools.eventsCount', { count: idx.events(p.id).length })}</div>
    </div>
  )
}

function DuplicatesTab() {
  const { t } = useTranslation()
  const idx = useTree()
  const [ignored, setIgnored] = useStoredState<string[]>(`dups.ignored.${idx.data.tree.id}`, [])
  const all = useMemo(() => findDuplicates(idx), [idx])
  const pairs = all.filter((c) => !ignored.includes(`${c.a}|${c.b}`))
  const [busy, setBusy] = useState(false)

  const merge = async (keep: ID, remove: ID) => {
    const k = idx.person(keep), r = idx.person(remove)
    if (!(await askConfirm({ title: t('confirm.merge'), message: t('tools.confirmMerge', { keep: fullName(k), remove: fullName(r) }), confirmLabel: t('confirm.mergeAction'), tone: 'danger' }))) return
    setBusy(true)
    try {
      await mergePersons(keep, remove)
    } finally {
      setBusy(false)
    }
  }

  if (!pairs.length) return <EmptyState title={t('tools.noDuplicates')}>{t('tools.noDuplicatesText')}</EmptyState>
  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-500">{t('tools.duplicatesIntro', { count: pairs.length })}</p>
      {pairs.slice(0, 100).map((c) => {
        const A = idx.person(c.a), B = idx.person(c.b)
        if (!A || !B) return null
        return (
          <Card key={c.a + c.b} className="p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Badge tone={c.score > 0.9 ? 'red' : 'amber'}>{t('tools.match', { pct: Math.round(c.score * 100) })}</Badge>
              {c.reasons.map((r) => <Badge key={r}>{t(`tools.reasons.${r}`)}</Badge>)}
            </div>
            <div className="flex flex-col gap-4 sm:flex-row">
              <Compare idx={idx} p={A} />
              <Compare idx={idx} p={B} />
            </div>
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setIgnored([...ignored, `${c.a}|${c.b}`])}>{t('tools.notDuplicate')}</Button>
              <Button size="sm" icon={<Merge size={14} />} disabled={busy} onClick={() => merge(A.id, B.id)}>{t('tools.keepLeft')}</Button>
              <Button size="sm" icon={<Merge size={14} />} disabled={busy} onClick={() => merge(B.id, A.id)}>{t('tools.keepRight')}</Button>
            </div>
          </Card>
        )
      })}
    </div>
  )
}

function RelationshipTab() {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const [a, setA] = useState<ID | undefined>(idx.data.tree.homePersonId)
  const [b, setB] = useState<ID | undefined>()
  const result = useMemo(() => (a && b ? findRelationship(idx, a, b, i18n.language) : null), [idx, a, b, i18n.language])
  const A = idx.person(a), B = idx.person(b)

  return (
    <div className="space-y-5">
      <Card className="grid gap-4 p-5 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
        <PersonPicker value={a} onChange={setA} />
        <ArrowRight className="mx-auto text-stone-400" />
        <PersonPicker value={b} onChange={setB} />
      </Card>
      {result && A && B && (
        <Card className="p-5">
          <p className="text-lg">
            <PersonLink p={B} /> {t('tools.relIs')} <strong className="text-brand-700">{result.label}</strong> {t('tools.relOf')} <PersonLink p={A} />
          </p>
          {result.degree !== undefined && <p className="mt-1 text-sm text-stone-500">{t('tools.degree', { n: result.degree })}</p>}
          {result.commonAncestors && result.commonAncestors.length > 0 && result.kind === 'blood' && result.commonAncestors[0] !== a && result.commonAncestors[0] !== b && (
            <p className="mt-1 text-sm text-stone-500">
              {t('tools.commonAncestors')} : {result.commonAncestors.map((id, i) => <span key={id}>{i > 0 && ' & '}<PersonLink p={idx.person(id)} /></span>)}
            </p>
          )}
          {result.path.length > 1 && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {result.path.map((id, i) => {
                const p = idx.person(id)
                return (
                  <div key={id + i} className="flex items-center gap-2">
                    {i > 0 && <ArrowRight size={14} className="text-stone-300" />}
                    {p && (
                      <div className="flex items-center gap-2 rounded-full border border-stone-200 py-1 pl-1 pr-3">
                        <Avatar person={p} size={26} />
                        <span className="text-sm">{fullName(p)}</span>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  )
}

function StatsTab() {
  const { t } = useTranslation()
  const idx = useTree()
  const s = useMemo(() => computeStats(idx), [idx])
  const [hover, setHover] = useState<number | null>(null)
  const maxDec = Math.max(1, ...s.birthsByDecade.map((d) => d.count))
  const longest = idx.person(s.longestLived?.id)

  const tiles = [
    { label: t('stats.persons'), value: s.persons },
    { label: t('stats.families'), value: s.families },
    { label: t('stats.places'), value: s.places },
    { label: t('stats.generations'), value: s.maxGenerations },
    { label: t('stats.period'), value: s.earliestBirth !== undefined ? `${s.earliestBirth} – ${s.latestBirth}` : '—' },
    { label: t('stats.avgLifespan'), value: s.averageLifespan !== undefined ? t('stats.years', { n: s.averageLifespan }) : '—' },
  ]
  const List = ({ title, items }: { title: string; items: { name: string; count: number }[] }) => (
    <Card className="p-4">
      <h3 className="mb-2 font-semibold">{title}</h3>
      {items.length === 0 && <p className="text-sm text-stone-500">—</p>}
      <ol className="space-y-1 text-sm">
        {items.map((x) => (
          <li key={x.name} className="flex justify-between gap-2"><span className="truncate">{x.name}</span><span className="tabular-nums text-stone-500">{x.count}</span></li>
        ))}
      </ol>
    </Card>
  )

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {tiles.map((x) => (
          <Card key={x.label} className="p-4">
            <div className="text-sm text-stone-500">{x.label}</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{x.value}</div>
          </Card>
        ))}
      </div>
      <Card className="p-4 text-sm text-stone-600">
        {t('stats.sexSplit', { m: s.males, f: s.females, u: s.unknownSex })} · {t('stats.living', { n: s.living })}
        {longest && s.longestLived && <> · {t('stats.longest')} <PersonLink p={longest} /> ({t('stats.years', { n: s.longestLived.years })}, {lifespan(idx, longest.id, t)})</>}
      </Card>
      {s.birthsByDecade.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-3 font-semibold">{t('stats.birthsByDecade')}</h3>
          <div className="relative flex h-44 items-end gap-0.5 border-b border-stone-200" role="img" aria-label={t('stats.birthsByDecade')}>
            {s.birthsByDecade.map((d) => (
              <div
                key={d.decade}
                className="group relative flex h-full flex-1 cursor-default items-end"
                onMouseEnter={() => setHover(d.decade)}
                onMouseLeave={() => setHover(null)}
              >
                <div
                  className={`w-full rounded-t ${hover === d.decade ? 'bg-brand-700' : 'bg-brand-500'}`}
                  style={{ height: `${(d.count / maxDec) * 100}%`, minHeight: 2 }}
                />
                {hover === d.decade && (
                  <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-stone-800 px-2 py-1 text-xs text-stone-50 shadow">
                    {t('stats.decadeTooltip', { decade: d.decade, count: d.count })}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-stone-500">
            <span>{s.birthsByDecade[0].decade}</span>
            <span>{s.birthsByDecade[s.birthsByDecade.length - 1].decade}</span>
          </div>
        </Card>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        <List title={t('stats.topSurnames')} items={s.topSurnames} />
        <List title={t('stats.topGivenNames')} items={s.topGivenNames} />
        <List title={t('stats.topPlaces')} items={s.topPlaces} />
      </div>
    </div>
  )
}
