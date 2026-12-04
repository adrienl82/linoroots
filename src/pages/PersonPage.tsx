import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, Heart, Landmark, MapPin, Network, Pencil, Plus, Trash2, Unlink } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { db } from '../db/db'
import {
  addMediaFiles, deletePerson, patchPerson, removeChildFromFamily, removePartnerFromFamily, updateFamily,
  type RelativeKind,
} from '../db/repo'
import type { EventType, Family, ID, LifeEvent, Person, RelType } from '../db/types'
import { Avatar } from '../components/Avatar'
import { CitationList } from '../components/CitationList'
import { ExternalSearch } from '../components/ExternalSearch'
import { SosaBadge } from '../components/SosaBadge'
import { useStoredState } from '../hooks/useTreeData'
import { historyDuring } from '../lib/history'
import { EventForm } from '../components/EventForm'
import { MediaGrid } from '../components/media/MediaGrid'
import { PersonForm, type PersonFormMode } from '../components/PersonForm'
import { Badge, Button, Card, EmptyState, IconButton, Select, Tabs, Textarea } from '../components/ui'
import { useTree } from '../hooks/treeContext'
import { dateSortKey, formatDate, yearsBetween, type Translate } from '../lib/dates'
import { eventLabel, lifespan, sexContext } from '../lib/format'
import { fullName, type TreeIndex } from '../lib/graph'
import { askConfirm } from '../components/ConfirmDialog'

type Tab = 'overview' | 'photos' | 'sources' | 'search' | 'notes'
const TABS: Tab[] = ['overview', 'photos', 'sources', 'search', 'notes']

interface TimelineItem {
  key: string
  event: LifeEvent
  /** événement d'un proche (contexte) */
  relation?: string
  relative?: Person
  editable: boolean
}

function buildTimeline(idx: TreeIndex, p: Person, t: Translate): TimelineItem[] {
  const items: TimelineItem[] = idx.events(p.id).map((e) => ({ key: e.id, event: e, editable: true }))
  for (const { family, spouse } of idx.spouses(p.id)) {
    for (const e of idx.events(family.id)) {
      items.push({ key: e.id, event: e, editable: true, relative: spouse, relation: spouse ? t(spouse.sex === 'F' ? 'rel.withWife' : 'rel.withHusband') : undefined })
    }
    if (spouse) {
      const d = idx.death(spouse.id)
      if (d?.date) items.push({ key: `sd${d.id}`, event: d, relative: spouse, relation: t(spouse.sex === 'F' ? 'rel.wife' : 'rel.husband'), editable: false })
    }
  }
  const myDeath = dateSortKey(idx.death(p.id)?.date)
  const within = (e: LifeEvent) => {
    const k = dateSortKey(e.date)
    return k !== undefined && (myDeath === undefined || k <= myDeath)
  }
  for (const c of idx.children(p.id)) {
    const b = idx.birth(c.id)
    if (b?.date) items.push({ key: `cb${b.id}`, event: b, relative: c, relation: t(c.sex === 'F' ? 'rel.daughter' : 'rel.son'), editable: false })
    const d = idx.death(c.id)
    if (d?.date && within(d)) items.push({ key: `cd${d.id}`, event: d, relative: c, relation: t(c.sex === 'F' ? 'rel.daughter' : 'rel.son'), editable: false })
  }
  const { father, mother } = idx.parents(p.id)
  for (const par of [father, mother]) {
    if (!par) continue
    const d = idx.death(par.id)
    if (d?.date && within(d)) items.push({ key: `pd${d.id}`, event: d, relative: par, relation: t(par.sex === 'F' ? 'rel.mother' : 'rel.father'), editable: false })
  }
  return items.sort((a, b) => (dateSortKey(a.event.date) ?? 9e9) - (dateSortKey(b.event.date) ?? 9e9))
}

const EVENT_DOT: Partial<Record<EventType, string>> = {
  BIRT: 'bg-brand-500', CHR: 'bg-brand-400', BAPM: 'bg-brand-400', MARR: 'bg-rose-500', DEAT: 'bg-stone-600', BURI: 'bg-stone-500',
}

export function PersonPage() {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const navigate = useNavigate()
  const { personId } = useParams()
  const person = idx.person(personId)
  const [params, setParams] = useSearchParams()
  const tab: Tab = TABS.includes(params.get('tab') as Tab) ? (params.get('tab') as Tab) : 'overview'
  const setTab = (next: Tab) => setParams(next === 'overview' ? {} : { tab: next }, { replace: true })
  const [form, setForm] = useState<PersonFormMode | null>(null)
  const [eventForm, setEventForm] = useState<{ ownerType: LifeEvent['ownerType']; ownerId: ID; event?: LifeEvent; defaultType?: EventType } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const treeId = idx.data.tree.id

  const mediaIds = useLiveQuery(
    async () => {
      if (!personId) return []
      const ids = [...new Set((await db.mediaTags.where('personId').equals(personId).toArray()).map((x) => x.mediaId))]
      // les versions améliorées sont accessibles depuis leur photo d'origine
      const media = await db.media.bulkGet(ids)
      return ids.filter((_, i) => media[i] && !media[i]!.parentMediaId)
    },
    [personId],
  ) ?? []
  const timeline = useMemo(() => (person ? buildTimeline(idx, person, t) : []), [idx, person, t])
  const [showHistory, setShowHistory] = useStoredState('person.showHistory', true)
  // repères historiques intercalés pendant la vie de la personne
  const rows = useMemo(() => {
    const evRows = timeline.map((it) => ({ kind: 'event' as const, it, key: dateSortKey(it.event.date) ?? 9e9 }))
    if (!person || !showHistory) return evRows
    const by = idx.birthYear(person.id)
    if (by === undefined) return evRows
    const end = idx.deathYear(person.id) ?? (person.deceased ? by + 80 : new Date().getFullYear())
    const hRows = historyDuring(by, end).map((h) => ({ kind: 'history' as const, h, key: Math.max(h.from, by) * 10000 + 1 }))
    return [...evRows, ...hRows].sort((a, b) => a.key - b.key)
  }, [timeline, person, idx, showHistory])

  if (!person) {
    return <div className="p-10"><EmptyState title={t('person.notFound')} /></div>
  }
  const birth = idx.birth(person.id)?.date
  const myDeathKey = dateSortKey(idx.firstEvent(person.id, ['DEAT'])?.date)
  const { father, mother, family: parentFam } = idx.parents(person.id)
  const add = (kind: RelativeKind, familyId?: ID) => setForm({ type: 'relative', anchor: person, kind, familyId })
  const link = (p: Person) => `/tree/${treeId}/person/${p.id}`

  const remove = async () => {
    if (!(await askConfirm({ title: t('confirm.deletePerson'), message: t('person.confirmDelete', { name: fullName(person) }), confirmLabel: t('common.delete'), tone: 'danger' }))) return
    await deletePerson(person)
    navigate(`/tree/${treeId}`)
  }

  const RelRow = ({ p, label, onUnlink }: { p: Person; label: string; onUnlink?: () => void }) => (
    <div className="group flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-stone-50">
      <Avatar person={p} size={36} />
      <Link to={link(p)} className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium hover:text-brand-700">{fullName(p) || t('person.unnamed')}</div>
        <div className="text-xs text-stone-500">{label} · {lifespan(idx, p.id, t)}</div>
      </Link>
      {onUnlink && (
        <IconButton label={t('family.unlink')} className="opacity-0 group-hover:opacity-100" onClick={async () => {
          if (await askConfirm({ title: t('confirm.unlink'), message: t('family.confirmUnlink'), confirmLabel: t('confirm.unlinkAction'), tone: 'danger' })) onUnlink()
        }}>
          <Unlink size={14} />
        </IconButton>
      )}
    </div>
  )

  const FamilyBlock = ({ family, spouse }: { family: Family; spouse?: Person }) => {
    const kids = idx.childrenOfFamily(family)
    const famEvents = idx.events(family.id)
    const divorced = famEvents.some((e) => e.type === 'DIV')
    return (
      <div className="rounded-xl border border-stone-200 p-3">
        <div className="flex items-center gap-2">
          <Heart size={14} className="text-rose-500" />
          <Select
            value={family.relType}
            onChange={(e) => updateFamily(family.id, { relType: e.target.value as RelType })}
            className="w-auto! border-transparent! py-0.5! shadow-none! text-xs!"
            aria-label={t('family.relType')}
          >
            {(['married', 'partners', 'unknown'] as RelType[]).map((r) => <option key={r} value={r}>{t(`family.rel.${r}`)}</option>)}
          </Select>
          {divorced && <Badge tone="stone">{t('family.divorced')}</Badge>}
        </div>
        {/* événements de l'union (mariage, divorce…) : cliquer pour modifier */}
        {famEvents.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 pl-6">
            {famEvents.map((e) => (
              <button key={e.id} type="button" className="cursor-pointer text-left text-xs text-stone-600 hover:text-brand-700" onClick={() => setEventForm({ ownerType: 'family', ownerId: family.id, event: e })}>
                <span className="font-medium">{eventLabel(e, t)}</span> {formatDate(e.date, t, i18n.language)}{e.placeId ? `, ${idx.placeName(e.placeId).split(',')[0]}` : ''}
              </button>
            ))}
          </div>
        )}
        <div className="mt-1 flex flex-wrap gap-1 pl-5">
          {!famEvents.some((e) => e.type === 'MARR') && (
            <Button size="sm" variant="ghost" icon={<Plus size={12} />} className="py-0.5! text-xs!" onClick={() => setEventForm({ ownerType: 'family', ownerId: family.id, defaultType: 'MARR' })}>{t('events.MARR')}</Button>
          )}
          {!divorced && (
            <Button size="sm" variant="ghost" icon={<Plus size={12} />} className="py-0.5! text-xs!" onClick={() => setEventForm({ ownerType: 'family', ownerId: family.id, defaultType: 'DIV' })}>{t('events.DIV')}</Button>
          )}
          <Button size="sm" variant="ghost" icon={<Plus size={12} />} className="py-0.5! text-xs!" onClick={() => setEventForm({ ownerType: 'family', ownerId: family.id, defaultType: 'ENGA' })}>{t('family.otherEvent')}</Button>
        </div>
        {spouse
          ? <RelRow p={spouse} label={t(divorced ? (spouse.sex === 'F' ? 'rel.exWife' : 'rel.exHusband') : spouse.sex === 'F' ? 'rel.wife' : 'rel.husband')} onUnlink={() => removePartnerFromFamily(family.id, spouse.id)} />
          : <div className="px-2 py-1 text-sm text-stone-500">{t('family.unknownPartner')}</div>}
        <div className="ml-6 border-l border-stone-200 pl-2">
          {kids.map((c) => (
            <RelRow key={c.id} p={c} label={t(c.sex === 'F' ? 'rel.daughter' : 'rel.son')} onUnlink={() => removeChildFromFamily(family.id, c.id)} />
          ))}
          <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => add('child', family.id)}>{t('relative.kind.child')}</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-5xl p-6">
      {/* En-tête */}
      <Card className="overflow-hidden">
        <div className={`h-20 ${person.sex === 'F' ? 'bg-female-200' : person.sex === 'M' ? 'bg-male-200' : 'bg-stone-200'}`} />
        <div className="flex flex-wrap items-end gap-5 px-6 pb-5">
          <div className="relative -mt-12">
            <Avatar person={person} size={112} className="ring-4 ring-surface" />
            <button
              type="button"
              title={t('media.upload')}
              onClick={() => fileRef.current?.click()}
              className="absolute bottom-1 right-1 cursor-pointer rounded-full bg-surface p-1.5 text-stone-600 shadow hover:text-brand-700"
            >
              <Camera size={16} />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={async (e) => {
                const files = [...(e.target.files ?? [])]
                e.target.value = ''
                if (!files.length) return
                const ids = await addMediaFiles(treeId, files, person.id)
                if (!person.photoId && ids[0]) await patchPerson(person.id, { photoId: ids[0] })
              }}
            />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold">{fullName(person) || t('person.unnamed')}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-stone-500">
              <span>{lifespan(idx, person.id, t)}</span>
              {person.marriedName && <Badge>{t('person.marriedNameShort', { name: person.marriedName, context: sexContext(person.sex) })}</Badge>}
              {person.nickname && <Badge>« {person.nickname} »</Badge>}
              <SosaBadge personId={person.id} />
              {!person.deceased && <Badge tone="green">{t('person.living')}</Badge>}
            </div>
          </div>
          <div className="flex gap-2">
            <Link to={`/tree/${treeId}?focus=${person.id}`}><Button icon={<Network size={16} />}>{t('person.viewInTree')}</Button></Link>
            <Button variant="primary" icon={<Pencil size={16} />} onClick={() => setForm({ type: 'edit', person })}>{t('common.edit')}</Button>
            <IconButton label={t('common.delete')} onClick={remove} className="text-red-600 hover:bg-red-50 hover:text-red-700"><Trash2 size={18} /></IconButton>
          </div>
        </div>
      </Card>

      <div className="mt-5">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'overview', label: t('person.tabs.overview') },
            { id: 'photos', label: `${t('person.tabs.photos')} (${mediaIds.length})` },
            { id: 'sources', label: t('person.tabs.sources') },
            { id: 'search', label: t('person.tabs.search') },
            { id: 'notes', label: t('person.tabs.notes') },
          ]}
        />
      </div>

      {tab === 'overview' && (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_360px]">
          <Card className="p-5">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <h2 className="mr-auto font-semibold">{t('person.timeline')}</h2>
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-stone-500">
                <input type="checkbox" checked={showHistory} onChange={(e) => setShowHistory(e.target.checked)} className="accent-brand-600" />
                {t('person.showHistory')}
              </label>
              <Button size="sm" icon={<Plus size={14} />} onClick={() => setEventForm({ ownerType: 'person', ownerId: person.id })}>{t('event.addTitle')}</Button>
            </div>
            {timeline.length === 0 && <p className="text-sm text-stone-500">{t('person.noEvents')}</p>}
            <ol className="relative ml-2 border-l-2 border-stone-200">
              {rows.map((row) => {
                if (row.kind === 'history') {
                  const h = row.h
                  return (
                    <li key={`h${h.from}${h.label}`} className="relative mb-3 pl-6 text-stone-500">
                      <Landmark size={12} className="absolute -left-[7px] top-1 rounded-full bg-surface text-stone-400" />
                      <div className="flex flex-wrap items-baseline gap-x-3 text-xs italic">
                        <span className="w-28 shrink-0 not-italic tabular-nums">{h.to ? `${h.from}–${h.to}` : h.from}</span>
                        <span>{h.label}</span>
                      </div>
                    </li>
                  )
                }
                const it = row.it
                const e = it.event
                // l'âge n'a de sens que du vivant de la personne
                const afterDeath = myDeathKey !== undefined && (dateSortKey(e.date) ?? 0) > myDeathKey
                const age = afterDeath ? undefined : yearsBetween(birth, e.date)
                const place = idx.placeName(e.placeId)
                return (
                  <li key={it.key} className={`relative mb-4 pl-6 ${it.editable ? '' : 'opacity-75'}`}>
                    <span className={`absolute -left-[7px] top-1.5 h-3 w-3 rounded-full ring-4 ring-surface ${it.editable ? (EVENT_DOT[e.type] ?? 'bg-sky-500') : 'bg-stone-300'}`} />
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <span className="w-28 shrink-0 text-sm font-semibold text-stone-700">{formatDate(e.date, t, i18n.language) || t('date.unknown')}</span>
                      <button
                        type="button"
                        disabled={!it.editable}
                        onClick={() => setEventForm({ ownerType: e.ownerType, ownerId: e.ownerId, event: e })}
                        className="cursor-pointer text-left disabled:cursor-default"
                      >
                        <span className="font-medium hover:text-brand-700">
                          {eventLabel(e, t)}
                          {it.relative && (
                            <> — {it.relation} <Link to={link(it.relative)} className="text-brand-700 hover:underline" onClick={(ev) => ev.stopPropagation()}>{fullName(it.relative)}</Link></>
                          )}
                        </span>
                        {e.description && <span className="text-stone-600"> · {e.description}</span>}
                      </button>
                      {age !== undefined && age >= 0 && it.event.type !== 'BIRT' && <span className="text-xs text-stone-400">{t('person.ageAt', { age })}</span>}
                    </div>
                    {place && <div className="mt-0.5 flex items-center gap-1 pl-0 text-sm text-stone-500 sm:pl-[124px]"><MapPin size={12} /> {place}</div>}
                  </li>
                )
              })}
            </ol>
          </Card>

          <div className="space-y-5">
            <Card className="p-4">
              <h2 className="mb-2 font-semibold">{t('family.parents')}</h2>
              {father && <RelRow p={father} label={t('rel.father')} onUnlink={() => parentFam && removePartnerFromFamily(parentFam.id, father.id)} />}
              {mother && <RelRow p={mother} label={t('rel.mother')} onUnlink={() => parentFam && removePartnerFromFamily(parentFam.id, mother.id)} />}
              <div className="flex gap-1">
                {!father && <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => add('father')}>{t('relative.kind.father')}</Button>}
                {!mother && <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => add('mother')}>{t('relative.kind.mother')}</Button>}
              </div>
            </Card>
            <Card className="p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold">{t('family.spousesChildren')}</h2>
                <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => add('spouse')}>{t('relative.kind.spouse')}</Button>
              </div>
              <div className="space-y-3">
                {idx.spouses(person.id).map(({ family, spouse }) => <FamilyBlock key={family.id} family={family} spouse={spouse} />)}
                {idx.spouses(person.id).length === 0 && (
                  <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => add('child')}>{t('relative.kind.child')}</Button>
                )}
              </div>
            </Card>
            <Card className="p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold">{t('family.siblings')}</h2>
                <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => add('sibling')}>{t('relative.kind.sibling')}</Button>
              </div>
              {idx.siblings(person.id).map(({ person: s, half }) => (
                <RelRow key={s.id} p={s} label={t(half ? (s.sex === 'F' ? 'rel.halfSister' : 'rel.halfBrother') : s.sex === 'F' ? 'rel.sister' : 'rel.brother')} />
              ))}
            </Card>
          </div>
        </div>
      )}

      {tab === 'photos' && (
        <div className="mt-5">
          <MediaGrid mediaIds={mediaIds} profilePersonId={person.id} uploadTagPersonId={person.id} />
        </div>
      )}

      {tab === 'sources' && (
        <Card className="mt-5 p-5">
          <CitationList targetType="person" targetId={person.id} />
        </Card>
      )}

      {tab === 'search' && (
        <div className="mt-5"><ExternalSearch key={person.id} person={person} /></div>
      )}

      {tab === 'notes' && (
        <Card className="mt-5 p-5">
          <Textarea
            key={person.id}
            rows={12}
            defaultValue={person.notes ?? ''}
            placeholder={t('person.notesPlaceholder')}
            onBlur={(e) => e.target.value !== (person.notes ?? '') && patchPerson(person.id, { notes: e.target.value || undefined })}
          />
          <p className="mt-2 text-xs text-stone-500">{t('person.notesAutosave')}</p>
        </Card>
      )}

      {form && <PersonForm mode={form} onClose={() => setForm(null)} />}
      {eventForm && <EventForm {...eventForm} onClose={() => setEventForm(null)} />}
    </div>
  )
}
