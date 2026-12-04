import type { Citation, Family, ID, LifeEvent, Person, Source } from '../../db/types'
import { normalizeText } from '../graph'
import type { GedcomRecords } from './import'

export type TreeSnapshot = GedcomRecords

type Kind = keyof GedcomRecords
export interface ReconcileStats {
  added: Record<Kind, number>
  updated: Record<Kind, number>
}

export interface ReconcileResult {
  /** Enregistrements à écrire (nouveaux ou modifiés), avec les identifiants définitifs */
  put: GedcomRecords
  /** identifiant importé → identifiant définitif dans l'arbre */
  personIds: Map<ID, ID>
  stats: ReconcileStats
}

/** Événements qu'une personne/union n'a normalement qu'une fois : rapprochés par type */
const SINGLE = new Set(['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'MARR', 'ENGA', 'MARC', 'DIV'])

const zero = (): Record<Kind, number> => ({ persons: 0, families: 0, events: 0, places: 0, sources: 0, citations: 0 })

/** Vrai si un des champs diffère (comparaison superficielle) */
function changed<T extends object>(a: T, b: T, keys: (keyof T)[]): boolean {
  return keys.some((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null))
}

/**
 * Rapproche un import GEDCOM d'un arbre existant :
 * - ce qui est reconnu (même identifiant d'origine, même couple, même type d'événement…) est mis à jour ;
 * - ce qui est nouveau est ajouté ;
 * - rien de ce qui existe déjà n'est supprimé (les ajouts faits dans Linoroots sont conservés).
 */
export function reconcile(existing: TreeSnapshot, incoming: GedcomRecords): ReconcileResult {
  const now = Date.now()
  const stats: ReconcileStats = { added: zero(), updated: zero() }
  const put: GedcomRecords = { persons: [], families: [], events: [], places: [], sources: [], citations: [] }

  // ---------------------------------------------------------------- Lieux (par nom)
  const placeIds = new Map<ID, ID>()
  const placeByName = new Map(existing.places.map((p) => [p.name, p]))
  for (const p of incoming.places) {
    const old = placeByName.get(p.name)
    if (old) {
      placeIds.set(p.id, old.id)
      if (old.lat === undefined && p.lat !== undefined) {
        put.places.push({ ...old, lat: p.lat, lng: p.lng })
        stats.updated.places++
      }
    } else {
      placeIds.set(p.id, p.id)
      placeByName.set(p.name, p)
      put.places.push(p)
      stats.added.places++
    }
  }
  const mapPlace = (id?: ID) => (id ? placeIds.get(id) ?? id : undefined)

  // ---------------------------------------------------------------- Personnes (par identifiant d'origine)
  const personIds = new Map<ID, ID>()
  const personByExt = new Map<string, Person>()
  for (const p of existing.persons) if (p.externalId) personByExt.set(p.externalId, p)
  for (const p of incoming.persons) {
    const old = p.externalId ? personByExt.get(p.externalId) : undefined
    if (!old) {
      personIds.set(p.id, p.id)
      put.persons.push(p)
      stats.added.persons++
      continue
    }
    personIds.set(p.id, old.id)
    const merged: Person = {
      ...old,
      givenNames: p.givenNames || old.givenNames,
      surname: p.surname || old.surname,
      sex: p.sex !== 'U' ? p.sex : old.sex,
      marriedName: p.marriedName ?? old.marriedName,
      nickname: p.nickname ?? old.nickname,
      deceased: old.deceased || p.deceased,
      notes: p.notes ?? old.notes,
    }
    if (changed(old, merged, ['givenNames', 'surname', 'sex', 'marriedName', 'nickname', 'deceased', 'notes'])) {
      put.persons.push({ ...merged, updatedAt: now })
      stats.updated.persons++
    }
  }
  const mapPerson = (id?: ID) => (id ? personIds.get(id) ?? id : undefined)

  // ---------------------------------------------------------------- Unions (identifiant, sinon même couple)
  const familyIds = new Map<ID, ID>()
  const famByExt = new Map<string, Family>()
  const famByCouple = new Map<string, Family>()
  const coupleKey = (a?: ID, b?: ID) => (a && b ? [a, b].sort().join('|') : undefined)
  const working = new Map<ID, Family>()
  for (const f of existing.families) {
    working.set(f.id, f)
    if (f.externalId) famByExt.set(f.externalId, f)
    const k = coupleKey(f.partner1Id, f.partner2Id)
    if (k) famByCouple.set(k, f)
  }
  for (const f0 of incoming.families) {
    const f: Family = {
      ...f0,
      partner1Id: mapPerson(f0.partner1Id),
      partner2Id: mapPerson(f0.partner2Id),
      childIds: f0.childIds.map((c) => mapPerson(c)!),
    }
    const k = coupleKey(f.partner1Id, f.partner2Id)
    // secours : union incomplète (un seul parent connu) reconnue par ses parents et au moins un enfant commun
    const loose = () => [...working.values()].find((x) =>
      [x.partner1Id, x.partner2Id].filter(Boolean).sort().join('|') === [f.partner1Id, f.partner2Id].filter(Boolean).sort().join('|') &&
      x.childIds.some((c) => f.childIds.includes(c)))
    const oldRef = (f.externalId && famByExt.get(f.externalId)) || (k && famByCouple.get(k)) || (!k ? loose() : undefined) || undefined
    const old = oldRef ? working.get(oldRef.id)! : undefined
    if (!old) {
      familyIds.set(f.id, f.id)
      put.families.push(f)
      stats.added.families++
      continue
    }
    familyIds.set(f.id, old.id)
    const merged: Family = {
      ...old,
      partner1Id: old.partner1Id ?? f.partner1Id,
      partner2Id: old.partner2Id ?? f.partner2Id,
      childIds: [...new Set([...old.childIds, ...f.childIds])],
      relType: f.relType === 'married' ? 'married' : old.relType,
      externalId: old.externalId ?? f.externalId,
    }
    if (changed(old, merged, ['partner1Id', 'partner2Id', 'childIds', 'relType', 'externalId'])) {
      merged.updatedAt = now
      working.set(old.id, merged)
      const i = put.families.findIndex((x) => x.id === old.id)
      if (i >= 0) put.families[i] = merged
      else {
        put.families.push(merged)
        stats.updated.families++
      }
    }
  }
  const mapOwner = (e: LifeEvent) => (e.ownerType === 'person' ? mapPerson(e.ownerId)! : familyIds.get(e.ownerId) ?? e.ownerId)

  // ---------------------------------------------------------------- Sources (identifiant, sinon titre)
  const sourceIds = new Map<ID, ID>()
  const srcByExt = new Map<string, Source>()
  const srcByTitle = new Map<string, Source>()
  for (const s of existing.sources) {
    if (s.externalId) srcByExt.set(s.externalId, s)
    srcByTitle.set(normalizeText(s.title), s)
  }
  for (const s of incoming.sources) {
    // le titre ne sert que si l'une des deux sources n'a pas d'identifiant d'origine
    // (deux sources MyHeritage distinctes peuvent porter le même titre)
    const byTitle = srcByTitle.get(normalizeText(s.title))
    const old = (s.externalId && srcByExt.get(s.externalId)) ||
      (byTitle && (!s.externalId || !byTitle.externalId) ? byTitle : undefined)
    if (!old) {
      sourceIds.set(s.id, s.id)
      srcByTitle.set(normalizeText(s.title), s)
      put.sources.push(s)
      stats.added.sources++
      continue
    }
    sourceIds.set(s.id, old.id)
    const merged: Source = {
      ...old,
      title: s.title || old.title,
      author: s.author ?? old.author,
      publication: s.publication ?? old.publication,
      repository: s.repository ?? old.repository,
      url: s.url ?? old.url,
      notes: s.notes ?? old.notes,
      externalId: old.externalId ?? s.externalId,
    }
    if (changed(old, merged, ['title', 'author', 'publication', 'repository', 'url', 'notes', 'externalId'])) {
      put.sources.push({ ...merged, updatedAt: now })
      stats.updated.sources++
    }
  }

  // ---------------------------------------------------------------- Événements
  const eventIds = new Map<ID, ID>()
  const byOwner = new Map<ID, LifeEvent[]>()
  for (const e of existing.events) byOwner.set(e.ownerId, [...(byOwner.get(e.ownerId) ?? []), e])
  const consumed = new Set<ID>()
  const norm = (s?: string) => normalizeText(s ?? '')
  for (const e0 of incoming.events) {
    const e: LifeEvent = { ...e0, ownerId: mapOwner(e0), placeId: mapPlace(e0.placeId) }
    const candidates = (byOwner.get(e.ownerId) ?? []).filter((x) => !consumed.has(x.id) && x.type === e.type)
    const old = SINGLE.has(e.type)
      ? candidates[0]
      : candidates.find((x) =>
        norm(x.customType) === norm(e.customType) &&
        ((x.date && x.date === e.date) || (!x.date && !e.date && norm(x.description) === norm(e.description)) ||
          (!!x.description && norm(x.description) === norm(e.description))))
    if (!old) {
      eventIds.set(e0.id, e.id)
      put.events.push(e)
      stats.added.events++
      continue
    }
    consumed.add(old.id)
    eventIds.set(e0.id, old.id)
    const merged: LifeEvent = {
      ...old,
      date: e.date ?? old.date,
      placeId: e.placeId ?? old.placeId,
      description: e.description ?? old.description,
      customType: e.customType ?? old.customType,
      notes: e.notes ?? old.notes,
    }
    if (changed(old, merged, ['date', 'placeId', 'description', 'customType', 'notes'])) {
      put.events.push({ ...merged, updatedAt: now })
      stats.updated.events++
    }
  }

  // ---------------------------------------------------------------- Citations (sans doublon)
  const citeKey = (c: Pick<Citation, 'sourceId' | 'targetId' | 'page'>) => `${c.sourceId}|${c.targetId}|${norm(c.page)}`
  const seen = new Set(existing.citations.map(citeKey))
  for (const c0 of incoming.citations) {
    const targetId = c0.targetType === 'person' ? mapPerson(c0.targetId)!
      : c0.targetType === 'family' ? familyIds.get(c0.targetId) ?? c0.targetId
        : eventIds.get(c0.targetId) ?? c0.targetId
    const c: Citation = { ...c0, sourceId: sourceIds.get(c0.sourceId) ?? c0.sourceId, targetId }
    const k = citeKey(c)
    if (seen.has(k)) continue
    seen.add(k)
    put.citations.push(c)
    stats.added.citations++
  }

  return { put, personIds, stats }
}

