import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { updateTree } from '../../db/repo'
import { useTree } from '../../hooks/treeContext'
import { computeSosa, generationOf, sosaSide } from '../../lib/analysis/sosa'
import { lifespan } from '../../lib/format'
import { fullName } from '../../lib/graph'
import { Avatar } from '../Avatar'
import { PersonPicker } from '../inputs'
import { Badge, Card, EmptyState, Select } from '../ui'

export function SosaTab() {
  const { t } = useTranslation()
  const idx = useTree()
  const root = idx.data.tree.homePersonId
  const [maxGen, setMaxGen] = useState(6)
  const s = useMemo(() => (root && idx.persons.has(root) ? computeSosa(idx, root) : null), [idx, root])

  const list = useMemo(() => {
    if (!s) return []
    const rows: { n: number; id: string }[] = []
    for (const [id, nums] of s.numbers) for (const n of nums) rows.push({ n, id })
    return rows.filter((r) => generationOf(r.n) <= maxGen).sort((a, b) => a.n - b.n)
  }, [s, maxGen])

  const picker = (
    <Card className="p-4">
      <div className="mb-1 text-sm font-medium">{t('sosa.root')}</div>
      <p className="mb-2 text-xs text-stone-500">{t('sosa.rootHint')}</p>
      <PersonPicker value={root} onChange={(id) => id && updateTree(idx.data.tree.id, { homePersonId: id })} />
    </Card>
  )
  if (!s) return <div className="space-y-4">{picker}<EmptyState title={t('sosa.noRoot')} /></div>

  const total = s.generations.reduce((a, g) => a + g.found, 0) - 1
  return (
    <div className="space-y-5">
      {picker}
      <Card className="p-4">
        <h3 className="mb-1 font-semibold">{t('sosa.byGeneration')}</h3>
        <p className="mb-3 text-sm text-stone-500">{t('sosa.summary', { count: total, implexes: s.implexes.length })}</p>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-stone-500">
            <tr><th className="py-1">{t('sosa.generation')}</th><th className="py-1 text-right">{t('sosa.expected')}</th><th className="py-1 text-right">{t('sosa.found')}</th><th className="w-1/2 py-1 pl-4">{t('sosa.completeness')}</th></tr>
          </thead>
          <tbody>
            {s.generations.map((g) => {
              const pct = Math.round((g.found / g.expected) * 100)
              return (
                <tr key={g.generation} className="border-t border-stone-100">
                  <td className="py-1.5">{g.generation}{g.generation === 1 && <span className="text-stone-400"> ({t('sosa.self')})</span>}</td>
                  <td className="py-1.5 text-right tabular-nums">{g.expected.toLocaleString('fr')}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {g.found}
                    {g.distinct < g.found && <span className="text-xs text-amber-700" title={t('sosa.implexeHint')}> ({g.distinct} {t('sosa.distinct')})</span>}
                  </td>
                  <td className="py-1.5 pl-4">
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-200">
                        <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, pct)}%` }} />
                      </div>
                      <span className="w-12 text-right text-xs tabular-nums text-stone-500">{pct} %</span>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>

      {s.implexes.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-1 font-semibold">{t('sosa.implexes')}</h3>
          <p className="mb-2 text-sm text-stone-500">{t('sosa.implexesHint')}</p>
          <ul className="space-y-1 text-sm">
            {s.implexes.map((x) => (
              <li key={x.personId}>
                <Link to={`/tree/${idx.data.tree.id}/person/${x.personId}`} className="font-medium text-brand-700 hover:underline">{fullName(idx.person(x.personId))}</Link>
                <span className="text-stone-500"> — {t('sosa.numbers', { numbers: x.numbers.join(', ') })}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-4">
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h3 className="mr-auto font-semibold">{t('sosa.list')}</h3>
          <label className="flex items-center gap-2 text-sm text-stone-600">
            {t('sosa.upTo')}
            <Select value={maxGen} onChange={(e) => setMaxGen(+e.target.value)} className="w-auto! py-1!">
              {[3, 4, 5, 6, 8, 10, 12, 15, 20].map((n) => <option key={n} value={n}>{t('sosa.genN', { n })}</option>)}
            </Select>
          </label>
        </div>
        <ul className="divide-y divide-stone-100">
          {list.map(({ n, id }) => {
            const p = idx.person(id)!
            const side = sosaSide(n)
            return (
              <li key={n} className="flex items-center gap-3 py-1.5 text-sm">
                <span className="w-14 shrink-0 text-right font-mono tabular-nums text-stone-500">{n}</span>
                <Avatar person={p} size={28} />
                <Link to={`/tree/${idx.data.tree.id}/person/${id}`} className="min-w-0 flex-1 truncate font-medium hover:text-brand-700">{fullName(p)}</Link>
                <span className="hidden text-xs text-stone-500 sm:inline">{lifespan(idx, id, t)}</span>
                {side !== 'self' && <Badge tone={side === 'paternal' ? 'blue' : 'stone'}>{t(`sosa.side.${side}`)}</Badge>}
              </li>
            )
          })}
        </ul>
      </Card>
    </div>
  )
}
