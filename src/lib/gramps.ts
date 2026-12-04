import type { Citation, EventType, Family, ID, LifeEvent, Person, Place, Sex, Source } from '../db/types'
import type { GedcomMediaRef, GedcomRecords, ImportReport } from './gedcom/import'
import { newId } from './id'

/**
 * Import des fichiers Gramps (.gramps = XML compressé en gzip, format « Gramps XML »).
 * Le résultat a la même forme qu'un import GEDCOM, pour réutiliser le rapprochement et l'import.
 */

/** Décompresse un fichier gzip (les .gramps le sont ; un XML brut est renvoyé tel quel) */
export async function gunzipIfNeeded(bytes: ArrayBuffer): Promise<string> {
  const u8 = new Uint8Array(bytes)
  if (u8[0] === 0x1f && u8[1] === 0x8b) {
    const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))
    return new Response(stream).text()
  }
  return new TextDecoder('utf-8').decode(u8)
}

export function isGrampsXml(text: string): boolean {
  return /<database[^>]*gramps-project\.org/i.test(text.slice(0, 2000))
}

const EVENT_TYPES: Record<string, EventType> = {
  Birth: 'BIRT', Death: 'DEAT', Burial: 'BURI', Cremation: 'CREM', Baptism: 'BAPM', Christening: 'CHR',
  Marriage: 'MARR', Divorce: 'DIV', Engagement: 'ENGA', 'Marriage Contract': 'MARC',
  Occupation: 'OCCU', Residence: 'RESI', Education: 'EDUC', Graduation: 'GRAD', 'Military Service': 'MILI',
  Emigration: 'EMIG', Immigration: 'IMMI', Naturalization: 'NATU', Census: 'CENS', Religion: 'RELI',
  Retirement: 'RETI', Will: 'WILL',
}
const FAMILY_TYPES = new Set<EventType>(['MARR', 'DIV', 'ENGA', 'MARC'])
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** « 1850-03-12 », « 1850-03-00 », « 1850 » → « 12 MAR 1850 », « MAR 1850 », « 1850 » */
function gDate(v: string | null | undefined): string | undefined {
  const m = v?.match(/^(-?\d{1,4})(?:-(\d{2}))?(?:-(\d{2}))?/)
  if (!m || m[1] === '0') return undefined
  const mo = m[2] ? +m[2] : 0, d = m[3] ? +m[3] : 0
  if (!mo) return String(+m[1])
  return d ? `${d} ${MONTHS[mo - 1]} ${+m[1]}` : `${MONTHS[mo - 1]} ${+m[1]}`
}

/** Date Gramps (dateval / daterange / datespan / datestr) → date GEDCOM */
function dateOf(ev: Element): string | undefined {
  const dv = ev.querySelector(':scope > dateval')
  if (dv) {
    const d = gDate(dv.getAttribute('val'))
    if (!d) return undefined
    const type = dv.getAttribute('type'), quality = dv.getAttribute('quality')
    if (type === 'before') return `BEF ${d}`
    if (type === 'after') return `AFT ${d}`
    if (type === 'about') return `ABT ${d}`
    if (quality === 'estimated') return `EST ${d}`
    if (quality === 'calculated') return `CAL ${d}`
    return d
  }
  const range = ev.querySelector(':scope > daterange')
  if (range) {
    const a = gDate(range.getAttribute('start')), b = gDate(range.getAttribute('stop'))
    if (a && b) return `BET ${a} AND ${b}`
  }
  const span = ev.querySelector(':scope > datespan')
  if (span) {
    const a = gDate(span.getAttribute('start')), b = gDate(span.getAttribute('stop'))
    if (a && b) return `FROM ${a} TO ${b}`
  }
  const str = ev.querySelector(':scope > datestr')?.getAttribute('val')
  return str ? `(${str})` : undefined
}

const text = (el: Element | null | undefined, sel: string) => el?.querySelector(sel)?.textContent?.trim() || undefined
const children = (el: Element, tag: string) => [...el.children].filter((c) => c.localName === tag)
const hlinks = (el: Element, tag: string) => children(el, tag).map((c) => c.getAttribute('hlink')).filter((x): x is string => !!x)

function coord(v: string | null): number | undefined {
  if (!v) return undefined
  const m = v.trim().match(/^([NSEW])?\s*(-?\d+(?:[.,]\d+)?)\s*([NSEW])?/i)
  if (!m) return undefined
  let n = parseFloat(m[2].replace(',', '.'))
  if (/[SW]/i.test(m[1] ?? m[3] ?? '')) n = -Math.abs(n)
  return Number.isFinite(n) ? n : undefined
}

export function grampsToRecords(xml: string, treeId: ID): { records: GedcomRecords; media: GedcomMediaRef[]; report: ImportReport } {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('Fichier Gramps illisible (XML invalide)')
  const now = Date.now()
  const out: GedcomRecords = { persons: [], families: [], events: [], places: [], sources: [], citations: [] }
  const media: GedcomMediaRef[] = []
  const warnings: string[] = []
  const byHandle = new Map<string, Element>()
  for (const el of doc.querySelectorAll('[handle]')) byHandle.set(el.getAttribute('handle')!, el)

  const noteText = (el: Element) => hlinks(el, 'noteref').map((h) => text(byHandle.get(h), 'text')).filter(Boolean).join('\n\n') || undefined

  // --- lieux (nom complet en remontant la hiérarchie : « Lyon, Rhône, France »)
  const placeIds = new Map<string, ID>()
  const placeName = (h: string, depth = 0): string => {
    const p = byHandle.get(h)
    if (!p || depth > 10) return ''
    const own = p.querySelector(':scope > pname')?.getAttribute('value') ?? text(p, ':scope > ptitle') ?? ''
    const parent = p.querySelector(':scope > placeref')?.getAttribute('hlink')
    return [own, parent ? placeName(parent, depth + 1) : ''].filter(Boolean).join(', ')
  }
  const placeId = (h: string | null | undefined): ID | undefined => {
    if (!h) return undefined
    if (placeIds.has(h)) return placeIds.get(h)
    const el = byHandle.get(h)
    const name = placeName(h)
    if (!el || !name) return undefined
    const c = el.querySelector(':scope > coord')
    const pl: Place = { id: newId(), treeId, name, lat: coord(c?.getAttribute('lat') ?? null), lng: coord(c?.getAttribute('long') ?? null) }
    out.places.push(pl)
    placeIds.set(h, pl.id)
    return pl.id
  }

  // --- sources et citations
  const sourceIds = new Map<string, ID>()
  for (const s of doc.querySelectorAll('sources > source')) {
    const repo = s.querySelector(':scope > reporef')?.getAttribute('hlink')
    const src: Source = {
      id: newId(), treeId,
      title: text(s, ':scope > stitle') ?? s.getAttribute('id') ?? 'Source',
      author: text(s, ':scope > sauthor'), publication: text(s, ':scope > spubinfo'),
      repository: repo ? text(byHandle.get(repo), 'rname') : undefined,
      notes: noteText(s), externalId: s.getAttribute('handle') ?? undefined,
      createdAt: now, updatedAt: now,
    }
    sourceIds.set(s.getAttribute('handle')!, src.id)
    out.sources.push(src)
  }
  const cite = (el: Element, targetType: Citation['targetType'], targetId: ID) => {
    for (const h of hlinks(el, 'citationref')) {
      const c = byHandle.get(h)
      const sid = c ? sourceIds.get(c.querySelector(':scope > sourceref')?.getAttribute('hlink') ?? '') : undefined
      if (!c || !sid) continue
      const conf = Number(text(c, ':scope > confidence'))
      out.citations.push({
        id: newId(), treeId, sourceId: sid, targetType, targetId,
        page: text(c, ':scope > page'),
        // Gramps : 0–4 (très faible → très élevé) ; GEDCOM QUAY : 0–3
        quality: Number.isFinite(conf) ? (Math.min(3, Math.max(0, Math.round((conf * 3) / 4))) as 0 | 1 | 2 | 3) : undefined,
        notes: noteText(c),
      })
    }
  }

  // --- événements (copiés pour chaque propriétaire qui les référence)
  const makeEvent = (h: string, ownerType: LifeEvent['ownerType'], ownerId: ID): LifeEvent | undefined => {
    const ev = byHandle.get(h)
    if (!ev) return undefined
    const typeText = text(ev, ':scope > type') ?? 'Event'
    const type = EVENT_TYPES[typeText] ?? 'EVEN'
    if (ownerType === 'person' && FAMILY_TYPES.has(type)) return undefined
    const e: LifeEvent = {
      id: newId(), treeId, ownerType, ownerId, type,
      customType: type === 'EVEN' ? typeText : undefined,
      date: dateOf(ev),
      placeId: placeId(ev.querySelector(':scope > place')?.getAttribute('hlink')),
      description: text(ev, ':scope > description'),
      notes: noteText(ev),
      createdAt: now, updatedAt: now,
    }
    out.events.push(e)
    cite(ev, 'event', e.id)
    return e
  }

  // --- personnes
  const personIds = new Map<string, ID>()
  for (const p of doc.querySelectorAll('people > person')) {
    const names = children(p, 'name')
    const primary = names.find((n) => n.getAttribute('alt') !== '1') ?? names[0]
    const married = names.find((n) => n !== primary && /married/i.test(n.getAttribute('type') ?? ''))
    const surname = (n?: Element) => n ? children(n, 'surname').map((s) => s.textContent?.trim()).filter(Boolean).join(' ') : ''
    const g = text(p, ':scope > gender')
    const sex: Sex = g === 'M' || g === 'F' ? g : 'U'
    const person: Person = {
      id: newId(), treeId,
      givenNames: text(primary, ':scope > first') ?? '',
      surname: surname(primary),
      marriedName: surname(married) || undefined,
      nickname: text(primary, ':scope > nick') ?? text(p, ':scope > nick'),
      sex, deceased: false,
      notes: noteText(p),
      externalId: p.getAttribute('handle') ?? undefined,
      createdAt: now, updatedAt: now,
    }
    personIds.set(p.getAttribute('handle')!, person.id)
    out.persons.push(person)
    for (const ref of children(p, 'eventref')) {
      if ((ref.getAttribute('role') ?? 'Primary') !== 'Primary') continue
      const e = makeEvent(ref.getAttribute('hlink')!, 'person', person.id)
      if (e && (e.type === 'DEAT' || e.type === 'BURI' || e.type === 'CREM')) person.deceased = true
    }
    cite(p, 'person', person.id)
    for (const ref of children(p, 'objref')) {
      const o = byHandle.get(ref.getAttribute('hlink') ?? '')
      const file = o?.querySelector(':scope > file')
      const src = file?.getAttribute('src')
      if (!o || !file || !src) continue
      const r = ref.querySelector(':scope > region')
      const box = r ? ['corner1_x', 'corner1_y', 'corner2_x', 'corner2_y'].map((k) => Number(r.getAttribute(k))) : undefined
      media.push({
        key: o.getAttribute('handle')!, file: src, title: file.getAttribute('description') ?? undefined,
        form: file.getAttribute('mime') ?? undefined, personIds: [person.id], cutout: false, primary: false,
        // régions Gramps en pourcentage : converties plus tard en fractions (positions sur 100)
        position: box && box.every(Number.isFinite) ? (box as [number, number, number, number]) : undefined,
      })
    }
  }

  // --- familles
  for (const f of doc.querySelectorAll('families > family')) {
    const ref = (tag: string) => personIds.get(f.querySelector(`:scope > ${tag}`)?.getAttribute('hlink') ?? '')
    const fam: Family = {
      id: newId(), treeId,
      partner1Id: ref('father'), partner2Id: ref('mother'),
      childIds: hlinks(f, 'childref').map((h) => personIds.get(h)).filter((x): x is ID => !!x),
      relType: f.querySelector(':scope > rel')?.getAttribute('type') === 'Married' ? 'married' : f.querySelector(':scope > rel')?.getAttribute('type') === 'Unmarried' ? 'partners' : 'unknown',
      externalId: f.getAttribute('handle') ?? undefined,
      createdAt: now, updatedAt: now,
    }
    out.families.push(fam)
    for (const h of hlinks(f, 'eventref')) makeEvent(h, 'family', fam.id)
    cite(f, 'family', fam.id)
  }

  if (media.length) warnings.push(`${new Set(media.map((m) => m.key)).size} média(s) Gramps pointent vers des fichiers de votre ordinateur : ajoutez-les depuis la galerie.`)
  const counts = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])) as ImportReport['counts']
  return {
    records: out, media: [],
    report: { counts, warnings, sourceSoftware: 'Gramps', mediaFiles: 0 },
  }
}
