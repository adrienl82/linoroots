import { SlidersHorizontal, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { Avatar } from '../components/Avatar'
import { PersonForm } from '../components/PersonForm'
import { searchPersons } from '../components/inputs'
import { Button, Field, Input, Select } from '../components/ui'
import { applyAdvancedFilters, EMPTY_FILTERS, type AdvancedFilters } from '../lib/peopleFilters'
import { useTree } from '../hooks/treeContext'
import { formatDate } from '../lib/dates'
import { fullName } from '../lib/graph'

type Sort = 'surname' | 'given' | 'birth'

export function PeoplePage() {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('surname')
  const [sex, setSex] = useState('')
  const [surname, setSurname] = useState('')
  const [adding, setAdding] = useState(false)
  const [adv, setAdv] = useState<AdvancedFilters>(EMPTY_FILTERS)
  const [showAdv, setShowAdv] = useState(false)
  const setF = <K extends keyof AdvancedFilters>(k: K, v: AdvancedFilters[K]) => setAdv((x) => ({ ...x, [k]: v }))
  const advCount = Object.entries(adv).filter(([k, v]) => v !== EMPTY_FILTERS[k as keyof AdvancedFilters]).length

  const surnames = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of idx.persons.values()) if (p.surname) m.set(p.surname, (m.get(p.surname) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], i18n.language))
  }, [idx, i18n.language])

  const rows = useMemo(() => {
    let list = q ? searchPersons(idx.persons.values(), q, 100000) : [...idx.persons.values()]
    if (sex) list = list.filter((p) => p.sex === sex)
    if (surname) list = list.filter((p) => p.surname === surname)
    list = applyAdvancedFilters(idx, list, adv)
    const coll = new Intl.Collator(i18n.language, { sensitivity: 'base' })
    list.sort((a, b) => {
      if (sort === 'birth') return (idx.birthKey(a.id) ?? 9e9) - (idx.birthKey(b.id) ?? 9e9)
      if (sort === 'given') return coll.compare(a.givenNames, b.givenNames) || coll.compare(a.surname, b.surname)
      return coll.compare(a.surname, b.surname) || coll.compare(a.givenNames, b.givenNames)
    })
    return list
  }, [idx, q, sort, sex, surname, adv, i18n.language])

  const shown = rows.slice(0, 500)
  const base = `/tree/${idx.data.tree.id}`

  return (
    <div className="mx-auto flex max-w-6xl gap-6 p-6">
      <aside className="hidden w-56 shrink-0 lg:block">
        <h2 className="mb-2 text-sm font-semibold text-stone-500">{t('people.surnameIndex')}</h2>
        <div className="max-h-[75vh] space-y-0.5 overflow-y-auto pr-1">
          <button type="button" onClick={() => setSurname('')} className={`flex w-full cursor-pointer justify-between rounded px-2 py-1 text-sm ${!surname ? 'bg-brand-100 text-brand-800' : 'hover:bg-stone-100'}`}>
            {t('people.all')} <span className="text-stone-400">{idx.persons.size}</span>
          </button>
          {surnames.map(([s, n]) => (
            <button key={s} type="button" onClick={() => setSurname(s)} className={`flex w-full cursor-pointer justify-between rounded px-2 py-1 text-sm ${surname === s ? 'bg-brand-100 text-brand-800' : 'hover:bg-stone-100'}`}>
              <span className="truncate">{s}</span> <span className="text-stone-400">{n}</span>
            </button>
          ))}
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h1 className="mr-auto text-2xl font-bold">{t('people.title')} <span className="text-base font-normal text-stone-400">({rows.length})</span></h1>
          <Button variant="primary" icon={<UserPlus size={16} />} onClick={() => setAdding(true)}>{t('tree.addPerson')}</Button>
        </div>
        <div className="mb-4 flex flex-wrap gap-2">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('person.searchPlaceholder')} className="max-w-sm" />
          <Select value={sex} onChange={(e) => setSex(e.target.value)} className="w-auto!" aria-label={t('person.sex')}>
            <option value="">{t('people.allSexes')}</option>
            <option value="M">{t('sex.M')}</option>
            <option value="F">{t('sex.F')}</option>
            <option value="U">{t('sex.U')}</option>
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="w-auto!" aria-label={t('people.sort')}>
            <option value="surname">{t('people.sortSurname')}</option>
            <option value="given">{t('people.sortGiven')}</option>
            <option value="birth">{t('people.sortBirth')}</option>
          </Select>
          <Button icon={<SlidersHorizontal size={16} />} variant={advCount ? 'primary' : 'secondary'} onClick={() => setShowAdv(!showAdv)}>
            {t('people.advanced')}{advCount ? ` (${advCount})` : ''}
          </Button>
        </div>
        {showAdv && (
          <div className="mb-4 grid grid-cols-2 gap-3 rounded-2xl border border-stone-200 bg-surface p-4 sm:grid-cols-4">
            <Field label={t('people.f.bornFrom')}>{(id) => <Input id={id} inputMode="numeric" value={adv.bornFrom} onChange={(e) => setF('bornFrom', e.target.value)} placeholder="1800" />}</Field>
            <Field label={t('people.f.bornTo')}>{(id) => <Input id={id} inputMode="numeric" value={adv.bornTo} onChange={(e) => setF('bornTo', e.target.value)} placeholder="1900" />}</Field>
            <Field label={t('people.f.place')} className="col-span-2">{(id) => <Input id={id} value={adv.place} onChange={(e) => setF('place', e.target.value)} placeholder={t('people.f.placeHint')} />}</Field>
            <Field label={t('people.f.status')}>{(id) => (
              <Select id={id} value={adv.status} onChange={(e) => setF('status', e.target.value as AdvancedFilters['status'])}>
                <option value="">{t('people.all')}</option><option value="living">{t('person.living')}</option><option value="deceased">{t('person.deceased')}</option>
              </Select>)}</Field>
            <Field label={t('people.f.branch')} className="col-span-2">{(id) => (
              <Select id={id} value={adv.branch} onChange={(e) => setF('branch', e.target.value as AdvancedFilters['branch'])}>
                <option value="">{t('people.f.branchAll')}</option>
                <option value="ancestors">{t('people.f.ancestors')}</option>
                <option value="paternal">{t('people.f.paternal')}</option>
                <option value="maternal">{t('people.f.maternal')}</option>
                <option value="descendants">{t('people.f.descendants')}</option>
              </Select>)}</Field>
            <div className="flex flex-col justify-end gap-1.5 text-sm">
              <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={adv.noParents} onChange={(e) => setF('noParents', e.target.checked)} className="accent-brand-600" />{t('people.f.noParents')}</label>
              <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={adv.withPhoto} onChange={(e) => setF('withPhoto', e.target.checked)} className="accent-brand-600" />{t('people.f.withPhoto')}</label>
            </div>
            <div className="col-span-2 flex items-end justify-end sm:col-span-4">
              <Button size="sm" variant="ghost" onClick={() => setAdv(EMPTY_FILTERS)} disabled={!advCount}>{t('people.f.reset')}</Button>
            </div>
          </div>
        )}
        <div className="overflow-hidden rounded-2xl border border-stone-200 bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th className="px-4 py-2.5">{t('people.name')}</th>
                <th className="px-4 py-2.5">{t('events.BIRT')}</th>
                <th className="hidden px-4 py-2.5 md:table-cell">{t('event.place')}</th>
                <th className="px-4 py-2.5">{t('events.DEAT')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const b = idx.birth(p.id), d = idx.death(p.id)
                return (
                  <tr key={p.id} onClick={() => navigate(`${base}/person/${p.id}`)} className="cursor-pointer border-t border-stone-100 hover:bg-stone-50">
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-3">
                        <Avatar person={p} size={32} />
                        <span className="font-medium">{fullName(p) || t('person.unnamed')}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2 text-stone-600">{formatDate(b?.date, t, i18n.language)}</td>
                    <td className="hidden px-4 py-2 text-stone-600 md:table-cell">{idx.placeName(b?.placeId)}</td>
                    <td className="px-4 py-2 text-stone-600">{formatDate(d?.date, t, i18n.language) || (p.deceased ? '†' : '')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length > shown.length && <div className="px-4 py-2 text-center text-xs text-stone-500">{t('people.truncated', { shown: shown.length, total: rows.length })}</div>}
        </div>
      </div>
      {adding && <PersonForm mode={{ type: 'create' }} onClose={() => setAdding(false)} onSaved={(p) => navigate(`${base}/person/${p.id}`)} />}
    </div>
  )
}
