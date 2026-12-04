import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ID, Person } from '../db/types'
import { useTree } from '../hooks/treeContext'
import { formatDate, parseDateInput, toGedcomDate, type Translate } from '../lib/dates'
import { communeKey, communeLabel, communesIfLoaded, loadCommunes, searchCommunes, type Commune } from '../lib/communes'
import { lifespan } from '../lib/format'
import { fullName, normalizeText } from '../lib/graph'
import { Avatar } from './Avatar'
import { FloatingList } from './FloatingList'
import { Input } from './ui'

/** Convertit une date stockée en texte éditable (forme française relisible par le parseur) */
export function dateToInput(stored: string | undefined, t: Translate, lang: string): string {
  return stored ? formatDate(stored, t, lang) : ''
}

/** Saisie de date libre : « vers 1850 », « 12/03/1890 », « entre 1850 et 1860 »… */
export function DateInput({ id, value, onChange, placeholder }: { id?: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const { t, i18n } = useTranslation()
  const parsed = useMemo(() => parseDateInput(value), [value])
  let hint: ReactNode = null
  if (parsed) {
    hint = parsed.mod === 'text'
      ? <span className="text-amber-700">{t('date.unrecognized')}</span>
      : <span className="text-brand-700">✓ {formatDate(toGedcomDate(parsed), t, i18n.language)}</span>
  }
  return (
    <div>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? t('date.placeholder')} autoComplete="off" />
      <div className="mt-0.5 min-h-4 text-xs">{hint}</div>
    </div>
  )
}

type PlaceSuggestion = { label: string; title: string; detail?: string; fromTree: boolean }

/**
 * Champ « lieu » avec suggestions : lieux déjà utilisés dans l'arbre, puis communes de France
 * (liste officielle embarquée, rien n'est envoyé en ligne). Clavier : flèches, Entrée, Échap.
 */
export function PlaceInput({ id, value, onChange }: { id?: string; value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation()
  const idx = useTree()
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const anchor = useRef<HTMLDivElement>(null)
  const [communes, setCommunes] = useState<Commune[] | undefined>(communesIfLoaded)
  const treePlaces = useMemo(() => [...idx.places.values()].map((p) => ({ name: p.name, key: communeKey(p.name) })), [idx])

  const suggestions = useMemo<PlaceSuggestion[]>(() => {
    const q = communeKey(value)
    if (q.length < 2) return []
    const mine = treePlaces.filter((p) => p.key.includes(q)).slice(0, 5)
      .map((p) => ({ label: p.name, title: p.name, fromTree: true }))
    const taken = new Set(mine.map((m) => communeKey(m.label)))
    const fr = (communes ? searchCommunes(communes, value, 8) : [])
      .map((c) => ({
        label: communeLabel(c),
        title: c.name,
        detail: [
          `${c.deptName} (${c.dept})`,
          c.region,
          c.kind === 2 ? t('place.formerCommune', { parent: c.parent }) : c.kind === 1 ? t('place.arrondissement') : '',
        ].filter(Boolean).join(' · '),
        fromTree: false,
      }))
      .filter((s) => !taken.has(communeKey(s.label)))
    return [...mine, ...fr]
  }, [value, treePlaces, communes, t])

  const load = () => {
    if (!communes) loadCommunes().then(setCommunes).catch(() => undefined)
  }
  const pick = (s: PlaceSuggestion) => {
    onChange(s.label)
    setOpen(false)
  }
  const show = open && suggestions.length > 0

  return (
    <div className="relative" ref={anchor}>
      <Input
        id={id}
        value={value}
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={t('place.placeholder')}
        onFocus={() => { load(); setOpen(true) }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(0) }}
        onKeyDown={(e) => {
          if (!show) return
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % suggestions.length) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + suggestions.length) % suggestions.length) }
          else if (e.key === 'Enter') { e.preventDefault(); pick(suggestions[active]) }
          else if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
        }}
      />
      <FloatingList anchor={anchor} open={show} id={listId} role="listbox">
        <ul>
          {suggestions.map((s, i) => (
            <li key={(s.fromTree ? 't' : 'c') + s.label} role="option" aria-selected={i === active}>
              {(i === 0 || suggestions[i - 1].fromTree !== s.fromTree) && (
                <div className="px-3 pb-0.5 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                  {s.fromTree ? t('place.inTree') : t('place.frenchCommunes')}
                </div>
              )}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(s)}
                className={`block w-full cursor-pointer px-3 py-1.5 text-left text-sm ${i === active ? 'bg-brand-50' : ''}`}
              >
                <span className="font-medium">{s.title}</span>
                {s.detail && <span className="block text-xs text-stone-500">{s.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      </FloatingList>
    </div>
  )
}

export function searchPersons(persons: Iterable<Person>, query: string, limit = 30): Person[] {
  const q = normalizeText(query)
  if (!q) return []
  const terms = q.split(' ')
  const out: Person[] = []
  for (const p of persons) {
    const hay = normalizeText(`${p.givenNames} ${p.surname} ${p.marriedName ?? ''} ${p.nickname ?? ''}`)
    if (terms.every((t) => hay.includes(t))) {
      out.push(p)
      if (out.length >= limit) break
    }
  }
  return out
}

/** Recherche et sélection d'une personne de l'arbre */
export function PersonPicker({
  value, onChange, exclude = [], placeholder, autoFocus,
}: { value?: ID; onChange: (id: ID | undefined) => void; exclude?: ID[]; placeholder?: string; autoFocus?: boolean }) {
  const { t } = useTranslation()
  const idx = useTree()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const selected = idx.person(value)
  const results = useMemo(
    () => searchPersons(idx.persons.values(), q, 40).filter((p) => !exclude.includes(p.id)),
    [idx, q, exclude],
  )
  if (selected) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-stone-300 bg-surface px-3 py-2">
        <Avatar person={selected} size={32} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{fullName(selected) || t('person.unnamed')}</div>
          <div className="text-xs text-stone-500">{lifespan(idx, selected.id, t)}</div>
        </div>
        <button type="button" className="cursor-pointer text-sm text-brand-700 hover:underline" onClick={() => onChange(undefined)}>
          {t('common.change')}
        </button>
      </div>
    )
  }
  return (
    <div className="relative" ref={anchor}>
      <Input
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder ?? t('person.searchPlaceholder')}
      />
      <FloatingList anchor={anchor} open={open && !!q}>
          {results.length === 0 && <div className="px-3 py-2 text-sm text-stone-500">{t('common.noResults')}</div>}
          {results.map((p) => (
            <button
              key={p.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onChange(p.id); setQ(''); setOpen(false) }}
              className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-stone-50"
            >
              <Avatar person={p} size={28} />
              <div className="min-w-0">
                <div className="truncate text-sm">{fullName(p) || t('person.unnamed')}</div>
                <div className="text-xs text-stone-500">{lifespan(idx, p.id, t)}</div>
              </div>
            </button>
          ))}
      </FloatingList>
    </div>
  )
}
