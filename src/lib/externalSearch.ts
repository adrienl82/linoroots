import type { ID, Sex } from '../db/types'
import { dateYear } from './dates'
import { normalizeText, type TreeIndex } from './graph'
import { jaroWinkler } from './analysis/duplicates'

/** Ce qu'on cherche ailleurs : envoyé aux sites choisis, uniquement à la demande */
export interface SearchCriteria {
  given: string
  surname: string
  birthYear?: number
  deathYear?: number
  /** Ville (premier élément du lieu) */
  birthPlace?: string
  deathPlace?: string
  sex?: Sex
}

const city = (place: string) => place.split(',')[0].trim() || undefined

export function criteriaFor(idx: TreeIndex, personId: ID): SearchCriteria {
  const p = idx.person(personId)!
  return {
    given: p.givenNames.split(' ')[0] ?? '',
    surname: p.surname,
    birthYear: idx.birthYear(personId),
    deathYear: idx.deathYear(personId),
    birthPlace: city(idx.placeName(idx.birth(personId)?.placeId)),
    deathPlace: city(idx.placeName(idx.death(personId)?.placeId)),
    sex: p.sex,
  }
}

// ---------------------------------------------------------------- liens de recherche pré-remplis

export interface SearchSite {
  id: string
  name: string
  /** clé i18n : search.sites.<id> */
  url: (c: SearchCriteria) => string
}

const enc = encodeURIComponent
const range = (y: number | undefined, d = 2) => (y === undefined ? undefined : [y - d, y + d] as const)

/** Formats vérifiés le 27/11/2026 (sauf MyHeritage, protégé par CAPTCHA contre les robots) */
export const SEARCH_SITES: SearchSite[] = [
  {
    id: 'geneanet', name: 'Geneanet',
    url: (c) => {
      const p = new URLSearchParams({ go: '1', nom: c.surname, prenom: c.given, with_variantes_nom: '1' })
      const r = range(c.birthYear, 5)
      if (r) { p.set('periode_type', 'entre'); p.set('from', String(r[0])); p.set('to', String(r[1])) }
      if (c.birthPlace) p.set('place__0__', c.birthPlace)
      return `https://www.geneanet.org/fonds/individus/?${p}`
    },
  },
  {
    id: 'familysearch', name: 'FamilySearch',
    url: (c) => {
      const p = new URLSearchParams({ 'q.givenName': c.given, 'q.surname': c.surname })
      const r = range(c.birthYear)
      if (r) { p.set('q.birthLikeDate.from', String(r[0])); p.set('q.birthLikeDate.to', String(r[1])) }
      if (c.birthPlace) p.set('q.birthLikePlace', c.birthPlace)
      const d = range(c.deathYear)
      if (d) { p.set('q.deathLikeDate.from', String(d[0])); p.set('q.deathLikeDate.to', String(d[1])) }
      return `https://www.familysearch.org/search/record/results?${p}`
    },
  },
  {
    id: 'myheritage', name: 'MyHeritage',
    url: (c) => {
      const name = `Name+fn.${enc(c.given)}+ln.${enc(c.surname)}`
      const birth = c.birthYear ? `&qevents-event1=Event+et.birth+ey.${c.birthYear}${c.birthPlace ? '+ep.' + enc(c.birthPlace) : ''}` : ''
      return `https://www.myheritage.fr/research?formId=master&formMode=1&action=query&qname=${name}${birth}`
    },
  },
  {
    id: 'ancestry', name: 'Ancestry',
    url: (c) => {
      const p = new URLSearchParams({ name: `${c.given}_${c.surname}` })
      if (c.birthYear) p.set('birth', [c.birthYear, c.birthPlace].filter(Boolean).join('_'))
      if (c.deathYear) p.set('death', [c.deathYear, c.deathPlace].filter(Boolean).join('_'))
      return `https://www.ancestry.fr/search/?${p}`
    },
  },
  {
    id: 'filae', name: 'Filae',
    url: (c) => {
      const p = new URLSearchParams({ ln: c.surname, fn: c.given })
      const r = range(c.birthYear ?? c.deathYear, 5)
      if (r) { p.set('sy', String(r[0])); p.set('ey', String(r[1])) }
      return `https://www.filae.com/search?${p}`
    },
  },
  {
    id: 'matchid', name: 'matchID (décès INSEE)',
    url: (c) => `https://deces.matchid.io/search?q=${enc([c.given, c.surname, c.birthYear].filter(Boolean).join(' '))}`,
  },
  {
    id: 'geni', name: 'Geni',
    url: (c) => `https://www.geni.com/search?search_type=people&names=${enc(`${c.given} ${c.surname}`)}`,
  },
  {
    id: 'wikitree', name: 'WikiTree',
    url: (c) => `https://www.wikitree.com/index.php?title=Special:SearchPerson&wpFirst=${enc(c.given)}&wpLast=${enc(c.surname)}`,
  },
]

// ---------------------------------------------------------------- résultats intégrés (via le relais local)

export interface ExternalRecord {
  provider: 'matchid' | 'wikitree'
  id: string
  given: string
  surname: string
  sex?: Sex
  birth: { date?: string; place?: string } // date au format GEDCOM
  death: { date?: string; place?: string }
  url: string
  /** Référence lisible pour la citation */
  reference?: string
}

export class ProxyUnavailableError extends Error {}

const GED_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** « 19200622 » ou « 1920-06-22 » (zéros = inconnu) → « 22 JUN 1920 » */
export function isoToGedcom(s: string | undefined): string | undefined {
  const m = s?.replace(/-/g, '').match(/^(\d{4})(\d{2})?(\d{2})?$/)
  if (!m || m[1] === '0000') return undefined
  const y = m[1], mo = m[2] && +m[2] ? +m[2] : 0, d = m[3] && +m[3] ? +m[3] : 0
  if (!mo) return y
  return d ? `${d} ${GED_MONTHS[mo - 1]} ${+y}` : `${GED_MONTHS[mo - 1]} ${+y}`
}

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  const type = res.headers.get('content-type') ?? ''
  // hébergement statique : le relais n'existe pas, on reçoit index.html ou une 404
  if (res.status === 404 || type.includes('text/html')) throw new ProxyUnavailableError('relais indisponible')
  if (res.status === 429) throw new Error('trop de requêtes, réessayez dans une minute')
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

interface MatchIdPerson {
  id: string
  sex?: 'M' | 'F'
  name: { first: string[]; last: string }
  birth: { date?: string; location?: { city?: string | string[]; departmentCode?: string; country?: string } }
  death: { date?: string; certificateId?: string; location?: { city?: string | string[]; departmentCode?: string; country?: string } }
  source?: string
}

const mPlace = (l?: MatchIdPerson['birth']['location']) => {
  if (!l) return undefined
  const c = Array.isArray(l.city) ? l.city[0] : l.city
  return [c, l.departmentCode && l.country === 'France' ? `(${l.departmentCode})` : l.country].filter(Boolean).join(' ') || undefined
}

/** Fichier des personnes décédées en France depuis 1970 (INSEE), via matchID */
export async function searchMatchId(c: SearchCriteria, signal?: AbortSignal): Promise<ExternalRecord[]> {
  const p = new URLSearchParams({ firstName: c.given, lastName: c.surname, size: '20' })
  const b = range(c.birthYear)
  if (b) p.set('birthDate', `${b[0]}-${b[1]}`)
  else {
    const d = range(c.deathYear)
    if (d) p.set('deathDate', `${d[0]}-${d[1]}`)
  }
  if (c.sex === 'M' || c.sex === 'F') p.set('sex', c.sex)
  const j = (await getJson(`./ext/matchid/search?${p}`, signal)) as { response?: { persons?: MatchIdPerson[] } }
  return (j.response?.persons ?? []).map((x) => ({
    provider: 'matchid' as const,
    id: x.id,
    given: x.name.first.join(' '),
    surname: x.name.last,
    sex: x.sex,
    birth: { date: isoToGedcom(x.birth.date), place: mPlace(x.birth.location) },
    death: { date: isoToGedcom(x.death.date), place: mPlace(x.death.location) },
    url: `https://deces.matchid.io/id/${x.id}`,
    reference: [x.death.certificateId && `acte n° ${x.death.certificateId}`, x.source && `fichier INSEE ${x.source}`].filter(Boolean).join(', '),
  }))
}

interface WikiTreePerson {
  Name: string
  FirstName?: string
  RealName?: string
  LastNameAtBirth?: string
  Gender?: string
  BirthDate?: string
  DeathDate?: string
  BirthLocation?: string
  DeathLocation?: string
}

/** Arbre collaboratif WikiTree (profils publics) */
export async function searchWikiTree(c: SearchCriteria, signal?: AbortSignal): Promise<ExternalRecord[]> {
  const p = new URLSearchParams({
    action: 'searchPerson', appId: 'Linoroots', FirstName: c.given, LastName: c.surname, limit: '20',
    fields: 'Name,FirstName,RealName,LastNameAtBirth,Gender,BirthDate,DeathDate,BirthLocation,DeathLocation',
  })
  if (c.birthYear) p.set('BirthDate', String(c.birthYear))
  if (c.deathYear) p.set('DeathDate', String(c.deathYear))
  const j = (await getJson(`./ext/wikitree?${p}`, signal)) as { status?: unknown; matches?: WikiTreePerson[] }[]
  return (j[0]?.matches ?? []).filter((x) => x.Name).map((x) => ({
    provider: 'wikitree' as const,
    id: x.Name,
    given: x.FirstName ?? x.RealName ?? '',
    surname: x.LastNameAtBirth ?? '',
    sex: x.Gender === 'Male' ? 'M' : x.Gender === 'Female' ? 'F' : undefined,
    birth: { date: isoToGedcom(x.BirthDate), place: x.BirthLocation || undefined },
    death: { date: isoToGedcom(x.DeathDate), place: x.DeathLocation || undefined },
    url: `https://www.wikitree.com/wiki/${encodeURIComponent(x.Name)}`,
    reference: `WikiTree ${x.Name}`,
  }))
}

// ---------------------------------------------------------------- compatibilité avec la fiche

export interface Compatibility {
  score: number // 0–1
  level: 'high' | 'medium' | 'low'
  conflicts: string[] // clés i18n : search.conflicts.<code>
}

/** Évalue si un résultat correspond à la personne (noms, années, lieux, sexe) */
export function compatibility(c: SearchCriteria, r: ExternalRecord): Compatibility {
  const conflicts: string[] = []
  const n = (s: string) => normalizeText(s)
  const given = Math.max(jaroWinkler(n(c.given), n(r.given.split(' ')[0] ?? '')), n(r.given).split(' ').includes(n(c.given)) ? 1 : 0)
  const surname = jaroWinkler(n(c.surname), n(r.surname))
  let score = given * 0.3 + surname * 0.3
  const year = (a?: number, b?: string) => (a === undefined || !b ? undefined : Math.abs(a - (dateYear(b) ?? a)))
  const by = year(c.birthYear, r.birth.date)
  if (by !== undefined) {
    if (by === 0) score += 0.2
    else if (by <= 2) score += 0.12
    else { score -= 0.25; conflicts.push('birthYear') }
  } else score += 0.05
  const dy = year(c.deathYear, r.death.date)
  if (dy !== undefined) {
    if (dy === 0) score += 0.15
    else if (dy > 2) { score -= 0.25; conflicts.push('deathYear') }
  }
  const samePlace = (a?: string, b?: string) => !!a && !!b && n(b).includes(n(a))
  if (samePlace(c.birthPlace, r.birth.place)) score += 0.1
  if (samePlace(c.deathPlace, r.death.place)) score += 0.05
  if (c.sex && c.sex !== 'U' && r.sex && r.sex !== c.sex) { score -= 0.4; conflicts.push('sex') }
  score = Math.max(0, Math.min(1, score))
  return { score, level: score >= 0.8 ? 'high' : score >= 0.6 ? 'medium' : 'low', conflicts }
}
