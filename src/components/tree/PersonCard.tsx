import { Plus } from 'lucide-react'
import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import type { ID, LifeEvent, Person } from '../../db/types'
import type { RelativeKind } from '../../db/repo'
import { formatDate } from '../../lib/dates'
import { useTree } from '../../hooks/treeContext'
import { lifespan } from '../../lib/format'
import { CARD_H, CARD_W, type LayoutNode } from '../../lib/layout'
import { Avatar } from '../Avatar'

const STRIP = { M: 'bg-male-500', F: 'bg-female-500', U: 'bg-stone-400' }
const BG = { M: 'bg-male-50', F: 'bg-female-50', U: 'bg-surface' }

export const PersonCard = memo(function PersonCard({
  node, person, selected, detailed, onQuickAdd, onClick, onDoubleClick,
}: {
  node: LayoutNode
  /** zoom élevé : dates complètes */
  detailed?: boolean
  person?: Person
  selected: boolean
  /** Ajout rapide d'un proche (boutons « + » autour de la carte) */
  onQuickAdd?: (personId: ID, kind: RelativeKind, familyId?: ID) => void
  onClick: () => void
  onDoubleClick: () => void
}) {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const style = { left: node.x, top: node.y, width: CARD_W, height: CARD_H }

  if (node.role === 'ghost' || !person) {
    return (
      <button
        type="button"
        style={style}
        onClick={onClick}
        className="absolute flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-stone-300 bg-surface/70 text-sm font-medium text-stone-500 transition hover:border-brand-400 hover:bg-surface hover:text-brand-700"
      >
        <Plus size={16} />
        {node.ghost?.kind === 'mother' ? t('relative.ghost.mother') : t('relative.ghost.father')}
      </button>
    )
  }

  const name = [person.givenNames, person.surname].filter(Boolean).join(' ') || t('person.unnamed')
  const focus = node.role === 'focus'

  // zoom élevé : dates complètes et ville (premier élément du lieu)
  const lines: string[] = []
  if (detailed) {
    const line = (symbol: string, ev?: LifeEvent) => {
      if (!ev) return
      const city = idx.placeName(ev.placeId).split(',')[0].trim()
      const txt = [formatDate(ev.date, t, i18n.language, { short: true }), city].filter(Boolean).join(', ')
      if (txt) lines.push(`${symbol} ${txt}`)
    }
    line(t('tree.bornSymbol'), idx.birth(person.id))
    line(t('tree.diedSymbol'), idx.death(person.id))
    if (!lines.length) lines.push(lifespan(idx, person.id, t))
  }

  // boutons d'ajout rapide autour de la carte (au survol, ou carte sélectionnée sur écran tactile)
  const { father, mother } = idx.parents(person.id)
  const parentKind: RelativeKind | undefined = !father ? 'father' : !mother ? 'mother' : undefined
  const quick = `absolute z-10 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-brand-400 bg-surface text-brand-700 shadow transition hover:scale-110 hover:bg-brand-600 hover:text-white focus-visible:opacity-100 ${
    selected ? 'opacity-100' : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100'
  }`

  return (
    <div style={style} className="group absolute transition hover:-translate-y-0.5">
      {onQuickAdd && parentKind && (
        <button type="button" className={`${quick} -top-3 left-1/2 -translate-x-1/2`} title={t(`relative.ghost.${parentKind}`)} aria-label={t(`relative.ghost.${parentKind}`)}
          onClick={() => onQuickAdd(person.id, parentKind)}>
          <Plus size={14} />
        </button>
      )}
      {onQuickAdd && (
        <button type="button" className={`${quick} -right-3 top-1/2 -translate-y-1/2`} title={t('tree.quickSpouse')} aria-label={t('tree.quickSpouse')}
          onClick={() => onQuickAdd(person.id, 'spouse')}>
          <Plus size={14} />
        </button>
      )}
      {onQuickAdd && (
        // la fenêtre d'ajout propose de choisir l'autre parent s'il y a plusieurs unions
        <button type="button" className={`${quick} -bottom-3 left-1/2 -translate-x-1/2`} title={t('tree.quickChild')} aria-label={t('tree.quickChild')}
          onClick={() => onQuickAdd(person.id, 'child')}>
          <Plus size={14} />
        </button>
      )}
    <button
      type="button"
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      title={detailed ? [name, ...lines].join('\n') : name}
      className={`relative flex h-full w-full cursor-pointer items-center gap-2.5 overflow-hidden rounded-xl border text-left shadow-sm transition group-hover:shadow-md ${BG[person.sex]} ${
        selected ? 'border-brand-500 ring-2 ring-brand-500/40' : focus ? 'border-stone-400' : 'border-stone-200'
      }`}
    >
      <span className={`absolute inset-y-0 left-0 w-1.5 ${STRIP[person.sex]}`} />
      <Avatar person={person} size={detailed ? 38 : 46} className="ml-3.5" />
      {detailed ? (
        <span className="min-w-0 flex-1 pr-2">
          <span className={`block truncate text-[13px] leading-tight text-stone-800 ${focus ? 'font-bold' : 'font-semibold'}`}>{name}</span>
          {lines.map((l) => <span key={l} className="mt-0.5 block truncate text-[11px] leading-snug text-stone-500">{l}</span>)}
        </span>
      ) : (
        <span className="min-w-0 flex-1 pr-2">
          <span className={`line-clamp-2 text-[13px] leading-tight text-stone-800 ${focus ? 'font-bold' : 'font-semibold'}`}>{name}</span>
          <span className="mt-0.5 block truncate text-xs text-stone-500">{lifespan(idx, person.id, t)}</span>
        </span>
      )}
    </button>
    </div>
  )
})
