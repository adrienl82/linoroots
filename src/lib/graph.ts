import type { Family, ID, LifeEvent, Person, Place, Tree } from '../db/types'
import { dateSortKey, dateYear } from './dates'

export interface TreeData {
  tree: Tree
  persons: Person[]
  families: Family[]
  events: LifeEvent[]
  places: Place[]
}

export interface SpouseLink {
  family: Family
  spouse?: Person
}

const BIRTH_TYPES = ['BIRT', 'CHR', 'BAPM'] as const
const DEATH_TYPES = ['DEAT', 'BURI', 'CREM'] as const

/** Index en mémoire d'un arbre : navigation rapide parents / conjoints / enfants */
export class TreeIndex {
  readonly persons = new Map<ID, Person>()
  readonly families = new Map<ID, Family>()
  readonly places = new Map<ID, Place>()
  readonly eventsByOwner = new Map<ID, LifeEvent[]>()
  readonly familiesAsPartner = new Map<ID, Family[]>()
  readonly familiesAsChild = new Map<ID, Family[]>()
  readonly data: TreeData

  constructor(data: TreeData) {
    this.data = data
    for (const p of data.persons) this.persons.set(p.id, p)
    for (const pl of data.places) this.places.set(pl.id, pl)
    for (const f of data.families) {
      this.families.set(f.id, f)
      for (const pid of [f.partner1Id, f.partner2Id]) {
        if (pid) push(this.familiesAsPartner, pid, f)
      }
      for (const c of f.childIds) push(this.familiesAsChild, c, f)
    }
    for (const e of data.events) push(this.eventsByOwner, e.ownerId, e)
    for (const list of this.eventsByOwner.values()) list.sort(compareEvents)
  }

  person(id: ID | undefined): Person | undefined {
    return id ? this.persons.get(id) : undefined
  }

  events(ownerId: ID): LifeEvent[] {
    return this.eventsByOwner.get(ownerId) ?? []
  }

  /** Famille d'origine principale (première famille où la personne est enfant) */
  parentFamily(id: ID): Family | undefined {
    return this.familiesAsChild.get(id)?.[0]
  }

  parentFamilies(id: ID): Family[] {
    return this.familiesAsChild.get(id) ?? []
  }

  /** Père et mère de la famille d'origine principale */
  parents(id: ID): { father?: Person; mother?: Person; family?: Family } {
    const f = this.parentFamily(id)
    if (!f) return {}
    const a = this.person(f.partner1Id), b = this.person(f.partner2Id)
    // partner1 est par convention le père, mais on respecte le sexe saisi
    if (a?.sex === 'F' || b?.sex === 'M') return { father: b, mother: a, family: f }
    return { father: a, mother: b, family: f }
  }

  allParents(id: ID): Person[] {
    const out: Person[] = []
    for (const f of this.parentFamilies(id)) {
      for (const pid of [f.partner1Id, f.partner2Id]) {
        const p = this.person(pid)
        if (p && !out.includes(p)) out.push(p)
      }
    }
    return out
  }

  spouses(id: ID): SpouseLink[] {
    const fams = this.familiesAsPartner.get(id) ?? []
    return fams
      .map((family) => ({
        family,
        spouse: this.person(family.partner1Id === id ? family.partner2Id : family.partner1Id),
      }))
      .sort((a, b) => (this.familySortKey(a.family) ?? 0) - (this.familySortKey(b.family) ?? 0))
  }

  childrenOfFamily(f: Family): Person[] {
    return f.childIds
      .map((c) => this.persons.get(c))
      .filter((p): p is Person => !!p)
  }

  children(id: ID): Person[] {
    const out: Person[] = []
    for (const { family } of this.spouses(id)) {
      for (const c of this.childrenOfFamily(family)) if (!out.includes(c)) out.push(c)
    }
    return out
  }

  siblings(id: ID): { person: Person; half: boolean }[] {
    const own = this.parentFamilies(id)
    const ownParents = new Set(this.allParents(id).map((p) => p.id))
    const seen = new Map<ID, boolean>()
    for (const f of own) {
      for (const c of f.childIds) if (c !== id) seen.set(c, false)
    }
    // demi-frères/sœurs : enfants d'autres unions des parents
    for (const pid of ownParents) {
      for (const f of this.familiesAsPartner.get(pid) ?? []) {
        if (own.includes(f)) continue
        for (const c of f.childIds) if (c !== id && !seen.has(c)) seen.set(c, true)
      }
    }
    return [...seen.entries()]
      .map(([pid, half]) => ({ person: this.persons.get(pid)!, half }))
      .filter((s) => s.person)
      .sort((a, b) => (this.birthKey(a.person.id) ?? 0) - (this.birthKey(b.person.id) ?? 0))
  }

  firstEvent(ownerId: ID, types: readonly string[]): LifeEvent | undefined {
    const evs = this.events(ownerId)
    for (const t of types) {
      const e = evs.find((x) => x.type === t)
      if (e) return e
    }
    return undefined
  }

  birth(id: ID): LifeEvent | undefined {
    return this.firstEvent(id, BIRTH_TYPES)
  }

  death(id: ID): LifeEvent | undefined {
    return this.firstEvent(id, DEATH_TYPES)
  }

  birthYear(id: ID): number | undefined {
    return dateYear(this.birth(id)?.date)
  }

  deathYear(id: ID): number | undefined {
    return dateYear(this.death(id)?.date)
  }

  birthKey(id: ID): number | undefined {
    return dateSortKey(this.birth(id)?.date)
  }

  familySortKey(f: Family): number | undefined {
    return dateSortKey(this.firstEvent(f.id, ['MARR', 'ENGA'])?.date)
  }

  placeName(placeId: ID | undefined): string {
    return placeId ? (this.places.get(placeId)?.name ?? '') : ''
  }

  /** Ancêtres avec leur distance en générations (BFS) */
  ancestorsWithDepth(id: ID, maxDepth = 200): Map<ID, number> {
    const out = new Map<ID, number>()
    let frontier = [id]
    out.set(id, 0)
    for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
      const next: ID[] = []
      for (const pid of frontier) {
        for (const parent of this.allParents(pid)) {
          if (!out.has(parent.id)) {
            out.set(parent.id, depth)
            next.push(parent.id)
          }
        }
      }
      frontier = next
    }
    return out
  }

  descendants(id: ID): Set<ID> {
    const out = new Set<ID>()
    const stack = [id]
    while (stack.length) {
      const cur = stack.pop()!
      for (const c of this.children(cur)) {
        if (!out.has(c.id)) {
          out.add(c.id)
          stack.push(c.id)
        }
      }
    }
    return out
  }
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const l = m.get(k)
  if (l) l.push(v)
  else m.set(k, [v])
}

const TYPE_ORDER: Record<string, number> = { BIRT: 0, CHR: 1, BAPM: 1, DEAT: 90, BURI: 91, CREM: 91 }

export function compareEvents(a: LifeEvent, b: LifeEvent): number {
  const ka = dateSortKey(a.date), kb = dateSortKey(b.date)
  if (ka !== undefined && kb !== undefined && ka !== kb) return ka - kb
  return (TYPE_ORDER[a.type] ?? 50) - (TYPE_ORDER[b.type] ?? 50)
}

export function fullName(p: Pick<Person, 'givenNames' | 'surname'> | undefined): string {
  if (!p) return ''
  return [p.givenNames, p.surname].filter(Boolean).join(' ').trim()
}

export function initials(p: Pick<Person, 'givenNames' | 'surname'>): string {
  return ((p.givenNames?.[0] ?? '') + (p.surname?.[0] ?? '')).toUpperCase() || '?'
}

/** Normalisation pour recherche / comparaison : minuscules, sans accents */
export function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
}
