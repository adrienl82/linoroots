import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Printer } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { db } from '../db/db'
import type { ID, Person } from '../db/types'
import { Avatar } from '../components/Avatar'
import { Button, Select } from '../components/ui'
import { useTree } from '../hooks/treeContext'
import { computeSosa, generationOf } from '../lib/analysis/sosa'
import { formatDate } from '../lib/dates'
import { eventLabel, lifespan } from '../lib/format'
import { fullName } from '../lib/graph'
import { useLightForPrint } from './PrintPage'

type Content = 'sosa' | 'all'

/** Livre de famille imprimable (PDF via le navigateur) */
export function BookPage() {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const navigate = useNavigate()
  const treeId = idx.data.tree.id
  const root = idx.data.tree.homePersonId
  const [content, setContent] = useState<Content>(root ? 'sosa' : 'all')
  const [maxGen, setMaxGen] = useState(6)
  const [photos, setPhotos] = useState(true)
  useLightForPrint()

  const citations = useLiveQuery(() => db.citations.where('treeId').equals(treeId).toArray(), [treeId]) ?? []
  const sources = useLiveQuery(() => db.sources.where('treeId').equals(treeId).toArray(), [treeId]) ?? []
  const sourceTitle = new Map(sources.map((s) => [s.id, s.title]))

  // entrées : ascendants dans l'ordre Sosa, ou tout le monde par ordre alphabétique
  const entries = useMemo(() => {
    if (content === 'sosa' && root && idx.persons.has(root)) {
      const seen = new Set<ID>()
      const rows: { n?: number; p: Person }[] = []
      const flat = [...computeSosa(idx, root).numbers.entries()].flatMap(([id, ns]) => ns.map((n) => ({ id, n }))).sort((a, b) => a.n - b.n)
      for (const { id, n } of flat) {
        if (generationOf(n) > maxGen || seen.has(id)) continue
        seen.add(id)
        rows.push({ n, p: idx.person(id)! })
      }
      return rows
    }
    const coll = new Intl.Collator(i18n.language, { sensitivity: 'base' })
    return [...idx.persons.values()].sort((a, b) => coll.compare(a.surname, b.surname) || coll.compare(a.givenNames, b.givenNames)).map((p) => ({ n: undefined, p }))
  }, [idx, content, root, maxGen, i18n.language])

  const citesFor = (ids: ID[]) => citations.filter((c) => ids.includes(c.targetId))
  const sosaOf = (id: ID) => (root ? computeSosa(idx, root).numbers.get(id)?.[0] : undefined)
  const date = (d?: string) => formatDate(d, t, i18n.language)

  let lastGen = 0
  return (
    <div className="min-h-full bg-stone-100 p-6 print:bg-white print:p-0">
      <style>{'@page { size: A4 portrait; margin: 15mm }'}</style>
      <div className="mx-auto mb-4 flex max-w-3xl flex-wrap items-center gap-3 print:hidden">
        <Button variant="ghost" icon={<ArrowLeft size={16} />} onClick={() => navigate(-1)}>{t('enhance.back')}</Button>
        <Select value={content} onChange={(e) => setContent(e.target.value as Content)} className="w-auto!" aria-label={t('book.content')}>
          <option value="sosa" disabled={!root}>{t('book.sosa')}</option>
          <option value="all">{t('book.all')}</option>
        </Select>
        {content === 'sosa' && (
          <Select value={maxGen} onChange={(e) => setMaxGen(+e.target.value)} className="w-auto!" aria-label={t('sosa.upTo')}>
            {[3, 4, 5, 6, 8, 10, 15].map((n) => <option key={n} value={n}>{t('sosa.genN', { n })}</option>)}
          </Select>
        )}
        <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} className="accent-brand-600" />{t('book.photos')}</label>
        <Button variant="primary" icon={<Printer size={16} />} onClick={() => window.print()}>{t('print.print')}</Button>
        <p className="w-full text-xs text-stone-500">{t('book.hint', { count: entries.length })}</p>
      </div>

      <article className="mx-auto max-w-3xl bg-white px-12 py-10 font-serif text-[13px] leading-relaxed text-stone-800 shadow-lg print:max-w-none print:p-0 print:shadow-none">
        <header className="flex min-h-[60vh] flex-col items-center justify-center text-center break-after-page print:min-h-[240mm]">
          <div className="text-sm uppercase tracking-[0.3em] text-stone-500">{t('book.coverKicker')}</div>
          <h1 className="mt-4 text-4xl font-bold">{idx.data.tree.name}</h1>
          {content === 'sosa' && root && <p className="mt-3 text-lg">{t('book.ancestryOf', { name: fullName(idx.person(root)) })}</p>}
          <p className="mt-8 text-sm text-stone-500">{t('book.coverStats', { count: entries.length, date: new Date().toLocaleDateString(i18n.language) })}</p>
        </header>

        {entries.map(({ n, p }) => {
          const g = n ? generationOf(n) : 0
          const heading = n && g !== lastGen ? (lastGen = g, <h2 key={`g${g}`} className="mt-8 mb-3 border-b-2 border-stone-800 pb-1 text-xl font-bold break-after-avoid">{t('book.generation', { n: g })}</h2>) : null
          const events = idx.events(p.id)
          const { father, mother } = idx.parents(p.id)
          const unions = idx.spouses(p.id)
          const cites = citesFor([p.id, ...events.map((e) => e.id)])
          return (
            <section key={p.id}>
              {heading}
              <div className="mb-5 break-inside-avoid border-b border-stone-200 pb-4">
                <div className="flex items-start gap-3">
                  {photos && p.photoId && <Avatar person={p} size={56} className="mt-1" />}
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-bold">
                      {n && <span className="mr-2 font-mono text-stone-500">{n}.</span>}
                      {p.givenNames} <span className="uppercase">{p.surname}</span>
                      {p.marriedName && <span className="font-normal text-stone-500"> ({t('person.marriedNameShort', { name: p.marriedName, context: p.sex === 'F' ? 'female' : p.sex === 'M' ? 'male' : undefined })})</span>}
                    </h3>
                    <div className="text-stone-500">{lifespan(idx, p.id, t)}</div>
                  </div>
                </div>
                {events.length > 0 && (
                  <ul className="mt-2 space-y-0.5">
                    {events.map((e) => (
                      <li key={e.id}>
                        <span className="font-semibold">{eventLabel(e, t)}</span>
                        {e.description && ` : ${e.description}`}
                        {e.date && ` — ${date(e.date)}`}
                        {e.placeId && `, ${idx.placeName(e.placeId)}`}
                      </li>
                    ))}
                  </ul>
                )}
                {(father || mother) && (
                  <p className="mt-2">
                    <span className="font-semibold">{t('family.parents')} : </span>
                    {[father, mother].filter(Boolean).map((x) => `${fullName(x)}${sosaOf(x!.id) ? ` (${sosaOf(x!.id)})` : ''}`).join(' et ')}
                  </p>
                )}
                {unions.map(({ family, spouse }) => {
                  const marr = idx.firstEvent(family.id, ['MARR'])
                  const kids = idx.childrenOfFamily(family)
                  return (
                    <p key={family.id} className="mt-1">
                      <span className="font-semibold">{t('book.union')} : </span>
                      {spouse ? fullName(spouse) : t('family.unknownPartner')}
                      {marr && ` — ${t('events.MARR').toLowerCase()} ${[date(marr.date), idx.placeName(marr.placeId)].filter(Boolean).join(', ')}`}
                      {kids.length > 0 && <>. {t('book.children', { count: kids.length })} : {kids.map((k) => `${k.givenNames}${idx.birthYear(k.id) ? ` (${idx.birthYear(k.id)})` : ''}`).join(', ')}</>}
                    </p>
                  )
                })}
                {p.notes && <p className="mt-2 whitespace-pre-line italic text-stone-600">{p.notes}</p>}
                {cites.length > 0 && (
                  <div className="mt-2 text-xs text-stone-500">
                    <span className="font-semibold">{t('sources.title')} : </span>
                    {cites.map((c) => [sourceTitle.get(c.sourceId), c.page].filter(Boolean).join(', ')).join(' ; ')}
                  </div>
                )}
              </div>
            </section>
          )
        })}
      </article>
    </div>
  )
}
