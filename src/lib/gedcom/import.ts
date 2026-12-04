import type {
  Citation, EventType, Family, ID, LifeEvent, Person, Place, Sex, Source,
} from '../../db/types'
import { FAMILY_EVENT_TYPES, PERSON_EVENT_TYPES } from '../../db/types'
import { newId } from '../id'
import { normalizeDateInput } from '../dates'
import { child, childValue, childrenOf, type GedNode, parseGedcom } from './parser'

export interface GedcomRecords {
  persons: Person[]
  families: Family[]
  events: LifeEvent[]
  places: Place[]
  sources: Source[]
  citations: Citation[]
}

export interface ImportReport {
  counts: Record<keyof GedcomRecords, number>
  warnings: string[]
  sourceSoftware?: string
  /** Identifiant stable du projet d'origine (ex. _PROJECT_GUID MyHeritage) */
  sourceKey?: string
  /** Version GEDCOM du fichier (5.5.1, 7.0…) */
  gedcomVersion?: string
  /** Nom de l’arbre d’origine, s’il est indiqué dans l’en-tête */
  treeName?: string
  /** Nombre de fichiers médias distincts référencés */
  mediaFiles: number
}

/** Référence à un média trouvée dans le GEDCOM (OBJE), rattachée à une personne ou une union */
export interface GedcomMediaRef {
  /** Clé stable du fichier : _PHOTO_RIN MyHeritage, sinon le chemin/URL */
  key: string
  file: string
  title?: string
  form?: string
  date?: string
  /** Identifiants (dans les enregistrements importés) des personnes concernées */
  personIds: ID[]
  /** Recadrage de visage MyHeritage (_CUTOUT) */
  cutout: boolean
  /** Photo d'origine d'un recadrage (_PARENTRIN) */
  parentKey?: string
  /** Photo principale de la personne (_PRIM / _PRIM_CUTOUT) */
  primary: boolean
  /** Zone du visage en pixels dans la photo d'origine : x1 y1 x2 y2 (_POSITION) */
  position?: [number, number, number, number]
}

/** Étiquettes GEDCOM d'événements/attributs non standard dans Linoroots → EVEN avec libellé */
const OTHER_PERSON_EVENTS: Record<string, string> = {
  ADOP: 'Adoption', BARM: 'Bar mitzvah', BASM: 'Bat mitzvah', BLES: 'Bénédiction', CONF: 'Confirmation',
  FCOM: 'Première communion', ORDN: 'Ordination', PROB: 'Homologation du testament', CHRA: 'Baptême adulte',
  DSCR: 'Description physique', NATI: 'Nationalité', PROP: 'Propriété', TITL: 'Titre', FACT: 'Fait',
  NCHI: "Nombre d'enfants", NMR: 'Nombre de mariages', CAST: 'Caste', IDNO: 'Identifiant',
}
const OTHER_FAMILY_EVENTS: Record<string, string> = {
  DIVF: 'Dépôt de divorce', MARB: 'Bans de mariage', MARL: 'Licence de mariage', MARS: 'Contrat de mariage',
  ANUL: 'Annulation', _SEPR: 'Séparation', RESI: 'Résidence', CENS: 'Recensement',
}

function parseCoord(v: string | undefined): number | undefined {
  if (!v) return undefined
  const m = v.trim().match(/^([NSEW])?\s*(-?\d+(?:[.,]\d+)?)/i)
  if (!m) return undefined
  let n = parseFloat(m[2].replace(',', '.'))
  if (m[1] && /[SW]/i.test(m[1])) n = -Math.abs(n)
  return Number.isFinite(n) ? n : undefined
}

function splitName(nameNode: GedNode): { given: string; surname: string } {
  const givn = childValue(nameNode, 'GIVN')
  const surn = childValue(nameNode, 'SURN')
  const v = nameNode.value
  const m = v.match(/^([^/]*)\/([^/]*)\/?(.*)$/)
  const given = givn ?? (m ? (m[1] + ' ' + m[3]).trim() : v.trim())
  const surname = surn ?? (m ? m[2].trim() : '')
  return { given: given.replace(/\s+/g, ' '), surname: surname.replace(/\s+/g, ' ') }
}

/** Convertit les enregistrements GEDCOM en objets Linoroots (sans accès base) */
export function gedcomToRecords(text: string, treeId: ID): { records: GedcomRecords; media: GedcomMediaRef[]; report: ImportReport } {
  const { records: nodes, errors } = parseGedcom(text)
  const warnings = [...errors.slice(0, 50)]
  if (errors.length > 50) warnings.push(`… et ${errors.length - 50} autres lignes illisibles`)
  const now = Date.now()
  const out: GedcomRecords = { persons: [], families: [], events: [], places: [], sources: [], citations: [] }
  const media: GedcomMediaRef[] = []

  const byXref = new Map<string, GedNode>()
  for (const n of nodes) if (n.xref) byXref.set(n.xref, n)

  const head = nodes.find((n) => n.tag === 'HEAD')
  const sourceSoftware = head ? childValue(head, 'SOUR') : undefined
  const gedc = head ? child(head, 'GEDC') : undefined
  const gedcomVersion = gedc ? childValue(gedc, 'VERS') : undefined
  const sourceKey = head ? childValue(head, '_PROJECT_GUID') : undefined
  // MyHeritage : « Exported by MyHeritage.com from L Family Tree in L Web Site on … »
  const treeName = (head && childValue(head, 'FILE')?.match(/\bfrom (.+?) in .+ on /)?.[1]?.trim()) || undefined

  /** OBJE en ligne ou pointeur vers un enregistrement OBJE */
  const addMedia = (obje: GedNode, personIds: ID[]) => {
    const rec = /^@[^@]+@$/.test(obje.value.trim()) ? byXref.get(obje.value.trim()) : obje
    if (!rec) return
    const fileNode = child(rec, 'FILE')
    const file = fileNode?.value.trim()
    if (!file) return
    const pos = childValue(rec, '_POSITION')?.split(/\s+/).map(Number)
    media.push({
      key: childValue(rec, '_PHOTO_RIN') ?? (rec !== obje ? rec.xref! : file),
      file,
      title: childValue(rec, 'TITL') ?? (fileNode ? childValue(fileNode, 'TITL') : undefined),
      form: childValue(rec, 'FORM') ?? (fileNode ? childValue(fileNode, 'FORM') : undefined),
      date: childValue(rec, '_DATE') ?? childValue(rec, 'DATE'),
      personIds,
      cutout: childValue(rec, '_CUTOUT') === 'Y',
      parentKey: childValue(rec, '_PARENTRIN'),
      primary: childValue(rec, '_PRIM') === 'Y' || childValue(rec, '_PRIM_CUTOUT') === 'Y',
      position: pos?.length === 4 && pos.every(Number.isFinite) ? (pos as [number, number, number, number]) : undefined,
    })
  }
  const charset = head ? childValue(head, 'CHAR') : undefined
  if (charset && /ANSEL/i.test(charset)) {
    warnings.push('Fichier encodé en ANSEL : certains caractères accentués peuvent être mal convertis.')
  }

  const noteText = (n: GedNode): string => {
    const v = n.value.trim()
    if (/^@[^@]+@$/.test(v)) return byXref.get(v)?.value ?? ''
    return n.value
  }
  const notesOf = (n: GedNode): string | undefined => {
    // GEDCOM 7 : notes partagées (SNOTE) en plus des notes classiques
    const t = [...childrenOf(n, 'NOTE'), ...childrenOf(n, 'SNOTE')].map(noteText).filter(Boolean).join('\n\n')
    return t || undefined
  }

  // --- Lieux (dédoublonnés par nom)
  const placeByName = new Map<string, Place>()
  const placeOf = (evNode: GedNode): ID | undefined => {
    const plac = child(evNode, 'PLAC')
    const name = plac?.value.trim()
    if (!plac || !name) return undefined
    let p = placeByName.get(name)
    if (!p) {
      p = { id: newId(), treeId, name }
      placeByName.set(name, p)
      out.places.push(p)
    }
    const map = child(plac, 'MAP')
    if (map && p.lat === undefined) {
      p.lat = parseCoord(childValue(map, 'LATI'))
      p.lng = parseCoord(childValue(map, 'LONG'))
    }
    return p.id
  }

  // --- Sources
  const sourceIdByXref = new Map<string, ID>()
  for (const n of nodes) {
    if (n.tag !== 'SOUR' || !n.xref) continue
    const repoRef = childValue(n, 'REPO')
    const repoNode = repoRef ? byXref.get(repoRef) : undefined
    const s: Source = {
      id: newId(), treeId,
      title: childValue(n, 'TITL') ?? childValue(n, 'ABBR') ?? n.xref,
      author: childValue(n, 'AUTH'),
      publication: childValue(n, 'PUBL'),
      repository: repoNode ? childValue(repoNode, 'NAME') : repoRef,
      url: childValue(n, 'WWW') ?? childValue(n, '_LINK') ?? childValue(n, 'URL'),
      notes: [childValue(n, 'TEXT'), notesOf(n)].filter(Boolean).join('\n\n') || undefined,
      externalId: n.xref,
      createdAt: now, updatedAt: now,
    }
    sourceIdByXref.set(n.xref, s.id)
    out.sources.push(s)
  }

  const citationsOf = (n: GedNode, targetType: Citation['targetType'], targetId: ID) => {
    for (const s of childrenOf(n, 'SOUR')) {
      const ref = s.value.trim()
      let sourceId = sourceIdByXref.get(ref)
      if (!sourceId) {
        if (!ref || /^@[^@]+@$/.test(ref)) continue
        // source « en ligne » sans enregistrement : on la crée
        const src: Source = { id: newId(), treeId, title: ref.slice(0, 200), createdAt: now, updatedAt: now }
        out.sources.push(src)
        sourceId = src.id
      }
      const quay = childValue(s, 'QUAY')
      const data = child(s, 'DATA')
      out.citations.push({
        id: newId(), treeId, sourceId, targetType, targetId,
        page: childValue(s, 'PAGE'),
        quality: quay && /^[0-3]$/.test(quay) ? (+quay as 0 | 1 | 2 | 3) : undefined,
        notes: [data ? childValue(data, 'TEXT') : undefined, notesOf(s)].filter(Boolean).join('\n\n') || undefined,
      })
    }
  }

  const makeEvent = (
    evNode: GedNode, ownerType: LifeEvent['ownerType'], ownerId: ID, type: EventType, customType?: string,
  ): LifeEvent => {
    const rawDate = childValue(evNode, 'DATE')
    const value = evNode.value.trim()
    const typeLabel = childValue(evNode, 'TYPE')
    let description: string | undefined
    if (type === 'EVEN') {
      customType = typeLabel ?? customType
      description = value && value !== 'Y' ? value : undefined
    } else {
      description = [value && value !== 'Y' ? value : undefined, typeLabel, childValue(evNode, 'CAUS')]
        .filter(Boolean).join(' — ') || undefined
    }
    const ev: LifeEvent = {
      id: newId(), treeId, ownerType, ownerId, type, customType,
      date: rawDate ? normalizeDateInput(rawDate) : undefined,
      placeId: placeOf(evNode),
      description,
      notes: notesOf(evNode),
      createdAt: now, updatedAt: now,
    }
    citationsOf(evNode, 'event', ev.id)
    out.events.push(ev)
    return ev
  }

  // --- Individus
  const personIdByXref = new Map<string, ID>()
  for (const n of nodes) {
    if (n.tag !== 'INDI' || !n.xref) continue
    const names = childrenOf(n, 'NAME')
    const primary = names[0]
    const { given, surname } = primary ? splitName(primary) : { given: '', surname: '' }
    const marriedNode = names.slice(1).find((nm) => /married/i.test(childValue(nm, 'TYPE') ?? ''))
    const marriedName = (primary && childValue(primary, '_MARNM')) ?? (marriedNode ? splitName(marriedNode).surname : undefined)
    const sexV = (childValue(n, 'SEX') ?? 'U').toUpperCase()
    const sex: Sex = sexV === 'M' || sexV === 'F' ? sexV : 'U'
    const p: Person = {
      id: newId(), treeId,
      givenNames: given, surname, sex,
      marriedName: marriedName || undefined,
      nickname: primary ? childValue(primary, 'NICK') : undefined,
      deceased: false,
      notes: notesOf(n),
      externalId: childValue(n, '_UID') ?? childValue(n, 'UID') ?? n.xref,
      createdAt: now, updatedAt: now,
    }
    personIdByXref.set(n.xref, p.id)
    out.persons.push(p)

    for (const c of n.children) {
      if ((PERSON_EVENT_TYPES as readonly string[]).includes(c.tag)) {
        makeEvent(c, 'person', p.id, c.tag as EventType)
        if (c.tag === 'DEAT' || c.tag === 'BURI' || c.tag === 'CREM') p.deceased = true
      } else if (OTHER_PERSON_EVENTS[c.tag]) {
        makeEvent(c, 'person', p.id, 'EVEN', OTHER_PERSON_EVENTS[c.tag])
      } else if (c.tag === 'OBJE') {
        addMedia(c, [p.id])
      }
    }
    citationsOf(n, 'person', p.id)
  }

  // --- Familles
  for (const n of nodes) {
    if (n.tag !== 'FAM' || !n.xref) continue
    const ref = (tag: string) => {
      const v = childValue(n, tag)
      return v ? personIdByXref.get(v) : undefined
    }
    const partner1Id = ref('HUSB'), partner2Id = ref('WIFE')
    const childIds = childrenOf(n, 'CHIL')
      .map((c) => personIdByXref.get(c.value.trim()))
      .filter((x): x is ID => !!x)
    const f: Family = {
      id: newId(), treeId, partner1Id, partner2Id, childIds: [...new Set(childIds)],
      relType: child(n, 'MARR') ? 'married' : 'unknown',
      externalId: childValue(n, '_UID') ?? childValue(n, 'UID') ?? n.xref,
      createdAt: now, updatedAt: now,
    }
    out.families.push(f)
    for (const c of n.children) {
      if ((FAMILY_EVENT_TYPES as readonly string[]).includes(c.tag)) makeEvent(c, 'family', f.id, c.tag as EventType)
      else if (OTHER_FAMILY_EVENTS[c.tag]) makeEvent(c, 'family', f.id, 'EVEN', OTHER_FAMILY_EVENTS[c.tag])
      else if (c.tag === 'OBJE') addMedia(c, [partner1Id, partner2Id].filter((x): x is ID => !!x))
    }
    citationsOf(n, 'family', f.id)
  }

  const localFiles = new Set(media.filter((m) => !/^https?:\/\//i.test(m.file)).map((m) => m.key))
  if (localFiles.size) {
    warnings.push(`${localFiles.size} média(s) pointent vers des fichiers de l'ordinateur d'origine (pas des liens web) : ajoutez-les depuis la galerie.`)
  }

  const counts = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])) as ImportReport['counts']
  const mediaFiles = new Set(media.filter((m) => !m.cutout).map((m) => m.key)).size
  return { records: out, media, report: { counts, warnings, sourceSoftware, sourceKey, treeName, mediaFiles, gedcomVersion } }
}
