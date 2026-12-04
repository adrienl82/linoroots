import { Crosshair, Home, Pencil, Search, User, UserPlus, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ID, Person } from '../../db/types'
import type { RelativeKind } from '../../db/repo'
import { useTree } from '../../hooks/treeContext'
import { formatDate } from '../../lib/dates'
import { eventLabel, lifespan, sexContext } from '../../lib/format'
import { fullName } from '../../lib/graph'
import { Avatar } from '../Avatar'
import { SosaBadge } from '../SosaBadge'
import { Button, IconButton } from '../ui'

export function PersonPanel({
  person, onClose, onEdit, onAdd, onRecenter, onSetHome, onSelect,
}: {
  person: Person
  onClose: () => void
  onEdit: () => void
  onAdd: (kind: RelativeKind, familyId?: ID) => void
  onRecenter: () => void
  onSetHome: () => void
  onSelect: (id: ID) => void
}) {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const { father, mother } = idx.parents(person.id)
  const spouses = idx.spouses(person.id)
  const siblings = idx.siblings(person.id)
  const keyEvents = idx.events(person.id).filter((e) => ['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'OCCU'].includes(e.type))
  const isHome = idx.data.tree.homePersonId === person.id

  const Row = ({ p, label }: { p: Person; label: string }) => (
    <button type="button" onClick={() => onSelect(p.id)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-stone-100">
      <Avatar person={p} size={30} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{fullName(p) || t('person.unnamed')}</span>
        <span className="block text-xs text-stone-500">{label} · {lifespan(idx, p.id, t)}</span>
      </span>
    </button>
  )

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-stone-200 bg-surface">
      <div className="flex justify-end p-2">
        <IconButton label={t('common.close')} onClick={onClose}><X size={18} /></IconButton>
      </div>
      <div className="flex-1 overflow-y-auto px-5 pb-5">
        <div className="flex flex-col items-center text-center">
          <Avatar person={person} size={88} />
          <h2 className="mt-3 text-lg font-bold leading-tight">{fullName(person) || t('person.unnamed')}</h2>
          {person.marriedName && <div className="text-sm text-stone-500">{t('person.marriedNameShort', { name: person.marriedName, context: sexContext(person.sex) })}</div>}
          <div className="mt-1 text-sm text-stone-500">{lifespan(idx, person.id, t)}</div>
          <div className="mt-1"><SosaBadge personId={person.id} /></div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <Link to={`/tree/${idx.data.tree.id}/person/${person.id}`} className="contents">
            <Button variant="primary" size="sm" icon={<User size={14} />} className="w-full">{t('tree.viewProfile')}</Button>
          </Link>
          <Button size="sm" icon={<Pencil size={14} />} onClick={onEdit}>{t('common.edit')}</Button>
          <Button size="sm" icon={<Crosshair size={14} />} onClick={onRecenter}>{t('tree.recenter')}</Button>
          <Button size="sm" icon={<Home size={14} />} onClick={onSetHome} disabled={isHome}>{isHome ? t('tree.isHome') : t('tree.setHome')}</Button>
          <Link to={`/tree/${idx.data.tree.id}/person/${person.id}?tab=search`} className="col-span-2">
            <Button size="sm" icon={<Search size={14} />} className="w-full">{t('search.searchElsewhere')}</Button>
          </Link>
        </div>

        {keyEvents.length > 0 && (
          <dl className="mt-5 space-y-2 text-sm">
            {keyEvents.map((e) => (
              <div key={e.id}>
                <dt className="text-xs font-medium uppercase tracking-wide text-stone-400">{eventLabel(e, t)}</dt>
                <dd className="text-stone-700">
                  {[e.description, formatDate(e.date, t, i18n.language), idx.placeName(e.placeId)].filter(Boolean).join(' · ') || '—'}
                </dd>
              </div>
            ))}
          </dl>
        )}

        <div className="mt-5">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-stone-400">
            <UserPlus size={14} /> {t('tree.addRelative')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {!father && <Button size="sm" onClick={() => onAdd('father')}>{t('relative.kind.father')}</Button>}
            {!mother && <Button size="sm" onClick={() => onAdd('mother')}>{t('relative.kind.mother')}</Button>}
            <Button size="sm" onClick={() => onAdd('spouse')}>{t('relative.kind.spouse')}</Button>
            {spouses.length <= 1
              ? <Button size="sm" onClick={() => onAdd('child', spouses[0]?.family.id)}>{t('relative.kind.child')}</Button>
              : spouses.map((s) => (
                <Button key={s.family.id} size="sm" onClick={() => onAdd('child', s.family.id)}>
                  {t('relative.childWith', { name: s.spouse ? s.spouse.givenNames : '?' })}
                </Button>
              ))}
            <Button size="sm" onClick={() => onAdd('sibling')}>{t('relative.kind.sibling')}</Button>
          </div>
        </div>

        <div className="mt-5 space-y-1">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-400">{t('person.immediateFamily')}</div>
          {father && <Row p={father} label={t('rel.father')} />}
          {mother && <Row p={mother} label={t('rel.mother')} />}
          {spouses.map((s) => s.spouse && <Row key={s.family.id} p={s.spouse} label={t(s.spouse.sex === 'F' ? 'rel.wife' : 'rel.husband')} />)}
          {idx.children(person.id).map((c) => <Row key={c.id} p={c} label={t(c.sex === 'F' ? 'rel.daughter' : 'rel.son')} />)}
          {siblings.map(({ person: s, half }) => (
            <Row key={s.id} p={s} label={t(half ? (s.sex === 'F' ? 'rel.halfSister' : 'rel.halfBrother') : s.sex === 'F' ? 'rel.sister' : 'rel.brother')} />
          ))}
        </div>
      </div>
    </aside>
  )
}
