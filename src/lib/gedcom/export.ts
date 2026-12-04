import type { Citation, Family, ID, LifeEvent, Media, MediaTag, Person, Place, Source, Tree } from '../../db/types'
import { parseStoredDate, toGedcomDate } from '../dates'

export interface ExportInput {
  tree: Tree
  persons: Person[]
  families: Family[]
  events: LifeEvent[]
  places: Place[]
  sources: Source[]
  citations: Citation[]
  media?: Pick<Media, 'id' | 'fileName' | 'title' | 'mimeType'>[]
  mediaTags?: MediaTag[]
}

export interface ExportOptions {
  /** Les personnes vivantes sont exportées sous le nom « Vivant », sans événements */
  privatizeLiving?: boolean
  /** version de Linoroots écrite dans l'en-tête */
  version?: string
  /** norme GEDCOM : 5.5.1 (par défaut, la plus compatible) ou 7.0 */
  gedcomVersion?: '5.5.1' | '7.0'
  now?: Date
}

const MAX_LINE = 240
/** GEDCOM 7 n'a plus de limite de longueur de ligne (ni de CONC) */
let lineLimit = MAX_LINE

/** Écrit une valeur sur une ou plusieurs lignes (CONT pour les retours, CONC pour les longues lignes) */
function pushValue(lines: string[], level: number, tag: string, value: string | undefined, xref?: string) {
  const prefix = `${level}${xref ? ' ' + xref : ''} ${tag}`
  if (value === undefined || value === '') {
    lines.push(prefix)
    return
  }
  const paragraphs = value.replace(/\r\n?/g, '\n').split('\n')
  paragraphs.forEach((para, i) => {
    const chunks: string[] = []
    let rest = para
    while (rest.length > lineLimit) {
      // ne pas couper sur un espace (perdu par certains logiciels)
      let cut = lineLimit
      while (cut > 1 && (rest[cut - 1] === ' ' || rest[cut] === ' ')) cut--
      chunks.push(rest.slice(0, cut))
      rest = rest.slice(cut)
    }
    chunks.push(rest)
    chunks.forEach((c, j) => {
      if (i === 0 && j === 0) lines.push(c ? `${prefix} ${c}` : prefix)
      else lines.push(`${level + 1} ${j === 0 ? 'CONT' : 'CONC'}${c ? ' ' + c : ''}`)
    })
  })
}

function coord(n: number, pos: string, neg: string): string {
  return (n < 0 ? neg : pos) + Math.abs(n).toFixed(6).replace(/0+$/, '').replace(/\.$/, '')
}

function gedDate(stored: string | undefined): string | undefined {
  const p = parseStoredDate(stored)
  return p ? toGedcomDate(p) : undefined
}

function formatHeaderDate(d: Date): string {
  const m = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][d.getMonth()]
  return `${d.getDate()} ${m} ${d.getFullYear()}`
}

export function exportGedcom(input: ExportInput, opts: ExportOptions = {}): string {
  const v7 = opts.gedcomVersion === '7.0'
  lineLimit = v7 ? Infinity : MAX_LINE
  const lines: string[] = []
  const now = opts.now ?? new Date()
  const pX = new Map<ID, string>(), fX = new Map<ID, string>(), sX = new Map<ID, string>(), mX = new Map<ID, string>()
  input.persons.forEach((p, i) => pX.set(p.id, `@I${i + 1}@`))
  input.families.forEach((f, i) => fX.set(f.id, `@F${i + 1}@`))
  input.sources.forEach((s, i) => sX.set(s.id, `@S${i + 1}@`))
  input.media?.forEach((m, i) => mX.set(m.id, `@O${i + 1}@`))

  const places = new Map(input.places.map((p) => [p.id, p]))
  const eventsBy = new Map<ID, LifeEvent[]>()
  for (const e of input.events) {
    const l = eventsBy.get(e.ownerId) ?? []
    l.push(e)
    eventsBy.set(e.ownerId, l)
  }
  const citesBy = new Map<ID, Citation[]>()
  for (const c of input.citations) {
    const l = citesBy.get(c.targetId) ?? []
    l.push(c)
    citesBy.set(c.targetId, l)
  }
  const famc = new Map<ID, string[]>(), fams = new Map<ID, string[]>()
  const add = (m: Map<ID, string[]>, k: ID, v: string) => m.set(k, [...(m.get(k) ?? []), v])
  for (const f of input.families) {
    const fx = fX.get(f.id)!
    for (const c of f.childIds) add(famc, c, fx)
    for (const pid of [f.partner1Id, f.partner2Id]) if (pid) add(fams, pid, fx)
  }
  const personById = new Map(input.persons.map((p) => [p.id, p]))
  const repoX = new Map<string, string>()
  for (const s of input.sources) {
    if (s.repository && !repoX.has(s.repository)) repoX.set(s.repository, `@R${repoX.size + 1}@`)
  }
  const tagsBy = new Map<ID, MediaTag[]>()
  for (const t of input.mediaTags ?? []) {
    const l = tagsBy.get(t.personId) ?? []
    l.push(t)
    tagsBy.set(t.personId, l)
  }

  const writeCitations = (targetId: ID, level: number) => {
    for (const c of citesBy.get(targetId) ?? []) {
      const sx = sX.get(c.sourceId)
      if (!sx) continue
      lines.push(`${level} SOUR ${sx}`)
      if (c.page) pushValue(lines, level + 1, 'PAGE', c.page)
      if (c.quality !== undefined) lines.push(`${level + 1} QUAY ${c.quality}`)
      if (c.notes) pushValue(lines, level + 1, 'NOTE', c.notes)
    }
  }

  const writeEvent = (e: LifeEvent) => {
    const value = e.type === 'OCCU' || e.type === 'EVEN' || e.type === 'RELI' ? e.description : undefined
    const hasDetails = e.date || e.placeId || e.notes || e.description
    const takesY = value === undefined && !hasDetails && e.type !== 'EVEN'
    pushValue(lines, 1, e.type, takesY ? 'Y' : value)
    if (e.type === 'EVEN' && e.customType) pushValue(lines, 2, 'TYPE', e.customType)
    else if (e.description && value === undefined) pushValue(lines, 2, 'TYPE', e.description)
    const d = gedDate(e.date)
    if (d) lines.push(`2 DATE ${d}`)
    const pl = e.placeId ? places.get(e.placeId) : undefined
    if (pl) {
      pushValue(lines, 2, 'PLAC', pl.name)
      if (pl.lat !== undefined && pl.lng !== undefined) {
        lines.push('3 MAP', `4 LATI ${coord(pl.lat, 'N', 'S')}`, `4 LONG ${coord(pl.lng, 'E', 'W')}`)
      }
    }
    if (e.notes) pushValue(lines, 2, 'NOTE', e.notes)
    writeCitations(e.id, 2)
  }

  // En-tête
  lines.push(
    '0 HEAD', '1 SOUR LINOROOTS', '2 NAME Linoroots', `2 VERS ${opts.version ?? '0.1.0'}`,
    `1 DATE ${formatHeaderDate(now)}`, '1 GEDC', ...(v7 ? ['2 VERS 7.0'] : ['2 VERS 5.5.1', '2 FORM LINEAGE-LINKED']),
    ...(v7 ? [] : ['1 CHAR UTF-8']), '1 LANG French', '1 SUBM @SUBM1@',
  )
  pushValue(lines, 1, 'NOTE', input.tree.description ? `${input.tree.name}\n${input.tree.description}` : input.tree.name)
  lines.push('0 @SUBM1@ SUBM', '1 NAME Linoroots')

  // Individus
  for (const p of input.persons) {
    const priv = opts.privatizeLiving && !p.deceased
    pushValue(lines, 0, 'INDI', undefined, pX.get(p.id))
    if (priv) {
      lines.push(`1 NAME Vivant /${p.surname}/`, `2 SURN ${p.surname}`, `1 SEX ${p.sex}`)
    } else {
      pushValue(lines, 1, 'NAME', `${p.givenNames} /${p.surname}/`.trim())
      if (p.givenNames) pushValue(lines, 2, 'GIVN', p.givenNames)
      if (p.surname) pushValue(lines, 2, 'SURN', p.surname)
      if (p.nickname) pushValue(lines, 2, 'NICK', p.nickname)
      if (p.marriedName) {
        pushValue(lines, 1, 'NAME', `${p.givenNames} /${p.marriedName}/`.trim())
        lines.push('2 TYPE married')
      }
      lines.push(`1 SEX ${p.sex}`)
      for (const e of eventsBy.get(p.id) ?? []) writeEvent(e)
      if (p.deceased && !(eventsBy.get(p.id) ?? []).some((e) => ['DEAT', 'BURI', 'CREM'].includes(e.type))) {
        lines.push('1 DEAT Y')
      }
      if (p.notes) pushValue(lines, 1, 'NOTE', p.notes)
      writeCitations(p.id, 1)
      for (const t of tagsBy.get(p.id) ?? []) {
        const mx = mX.get(t.mediaId)
        if (mx) lines.push(`1 OBJE ${mx}`)
      }
    }
    if (p.externalId && !/^@.*@$/.test(p.externalId)) pushValue(lines, 1, '_UID', p.externalId)
    for (const fx of famc.get(p.id) ?? []) lines.push(`1 FAMC ${fx}`)
    for (const fx of fams.get(p.id) ?? []) lines.push(`1 FAMS ${fx}`)
  }

  // Familles
  for (const f of input.families) {
    lines.push(`0 ${fX.get(f.id)} FAM`)
    if (f.partner1Id && pX.has(f.partner1Id)) lines.push(`1 HUSB ${pX.get(f.partner1Id)}`)
    if (f.partner2Id && pX.has(f.partner2Id)) lines.push(`1 WIFE ${pX.get(f.partner2Id)}`)
    for (const c of f.childIds) if (pX.has(c)) lines.push(`1 CHIL ${pX.get(c)}`)
    const partnersLiving = [f.partner1Id, f.partner2Id]
      .map((id) => (id ? personById.get(id) : undefined))
      .some((p) => p && !p.deceased)
    if (!(opts.privatizeLiving && partnersLiving)) {
      for (const e of eventsBy.get(f.id) ?? []) writeEvent(e)
      writeCitations(f.id, 1)
    }
  }

  // Sources
  for (const s of input.sources) {
    lines.push(`0 ${sX.get(s.id)} SOUR`)
    pushValue(lines, 1, 'TITL', s.title)
    if (s.author) pushValue(lines, 1, 'AUTH', s.author)
    if (s.publication) pushValue(lines, 1, 'PUBL', s.publication)
    if (s.repository) lines.push(`1 REPO ${repoX.get(s.repository)}`)
    if (s.url) pushValue(lines, 1, 'WWW', s.url)
    if (s.notes) pushValue(lines, 1, 'NOTE', s.notes)
  }
  for (const [name, rx] of repoX) {
    lines.push(`0 ${rx} REPO`)
    pushValue(lines, 1, 'NAME', name)
  }

  // Médias (références de fichiers uniquement)
  for (const m of input.media ?? []) {
    lines.push(`0 ${mX.get(m.id)} OBJE`)
    pushValue(lines, 1, 'FILE', m.fileName)
    const ext = m.fileName.split('.').pop()?.toLowerCase()
    // GEDCOM 7 attend un type MIME, la 5.5.1 une extension
    if (v7) lines.push(`2 FORM ${m.mimeType || 'application/octet-stream'}`)
    else if (ext) lines.push(`2 FORM ${ext}`)
    if (m.title) pushValue(lines, 2, 'TITL', m.title)
  }

  lines.push('0 TRLR')
  return lines.join('\r\n') + '\r\n'
}
