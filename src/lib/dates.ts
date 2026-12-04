import type { TFunction } from 'i18next'

/**
 * Dates généalogiques : stockage au format GEDCOM (ABT 1850, BET 1850 AND 1860…),
 * saisie libre en français ou anglais, affichage localisé.
 */

export interface DMY {
  y?: number
  m?: number // 1–12
  d?: number
}

export type DateMod =
  | 'exact' | 'about' | 'calculated' | 'estimated'
  | 'before' | 'after' | 'between' | 'from' | 'to' | 'fromto' | 'text'

export interface ParsedDate {
  mod: DateMod
  d1?: DMY
  d2?: DMY
  text?: string
}

const GED_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

const FR_MONTHS: Record<string, number> = {
  janvier: 1, janv: 1, jan: 1, fevrier: 2, fevr: 2, fev: 2, mars: 3, mar: 3, avril: 4, avr: 4,
  mai: 5, juin: 6, juillet: 7, juil: 7, aout: 8, septembre: 9, sept: 9, sep: 9,
  octobre: 10, oct: 10, novembre: 11, nov: 11, decembre: 12, dec: 12,
}
const EN_MONTHS: Record<string, number> = {
  january: 1, february: 2, feb: 2, march: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, october: 10, november: 11, december: 12,
}

function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '')
}

function monthFromWord(w: string): number | undefined {
  const k = stripAccents(w.toLowerCase()).replace(/\.$/, '')
  const ged = GED_MONTHS.indexOf(k.toUpperCase())
  if (ged >= 0) return ged + 1
  return FR_MONTHS[k] ?? EN_MONTHS[k]
}

/** Analyse une date simple (sans qualificatif) : « 12 mars 1890 », « 12/03/1890 », « MAR 1890 », « 1890 » */
function parseSimple(input: string): DMY | undefined {
  const s = input.trim().replace(/,/g, ' ').replace(/\s+/g, ' ')
  if (!s) return undefined
  // jj/mm/aaaa, jj-mm-aaaa, jj.mm.aaaa (ordre français)
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{3,4})$/)
  if (m) {
    const d = +m[1], mo = +m[2], y = +m[3]
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return { d, m: mo, y }
    return undefined
  }
  // aaaa-mm-jj (ISO)
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return { y: +m[1], m: +m[2], d: +m[3] }
  // mm/aaaa
  m = s.match(/^(\d{1,2})[/.-](\d{3,4})$/)
  if (m && +m[1] >= 1 && +m[1] <= 12) return { m: +m[1], y: +m[2] }
  // aaaa
  m = s.match(/^(\d{3,4})$/)
  if (m) return { y: +m[1] }
  // [jj] mois aaaa  (« 1er mars 1890 » accepté)
  m = s.match(/^(?:(\d{1,2})(?:er)?\s+)?([\p{L}.]+)\s+(\d{3,4})$/u)
  if (m) {
    const mo = monthFromWord(m[2])
    if (!mo) return undefined
    const d = m[1] ? +m[1] : undefined
    if (d !== undefined && (d < 1 || d > 31)) return undefined
    return { d, m: mo, y: +m[3] }
  }
  return undefined
}

const PREFIXES: { re: RegExp; mod: DateMod }[] = [
  // Alternatives les plus longues d'abord (« before » avant « bef »)
  { re: /^(about|abt\.?|vers|environ|env\.?|circa|ca\.|ca|c\.|~)\s*/i, mod: 'about' },
  { re: /^(calcul[ée]e?|calc\.?|cal)\s+/i, mod: 'calculated' },
  { re: /^(estim[ée]e?|est)\s+/i, mod: 'estimated' },
  { re: /^(before|bef\.?|avant|av\.?|<)\s*/i, mod: 'before' },
  { re: /^(after|aft\.?|apr[èe]s|ap\.?|>)\s*/i, mod: 'after' },
]

/** Analyse une saisie libre (français, anglais ou GEDCOM). Renvoie undefined si vide. */
export function parseDateInput(input: string): ParsedDate | undefined {
  const raw = input.trim()
  if (!raw) return undefined
  const s = raw.replace(/\s+/g, ' ')

  // Phrase GEDCOM « (texte) » ou « INT date (texte) »
  const phrase = s.match(/^\((.*)\)$/)
  if (phrase) return { mod: 'text', text: phrase[1] }
  const interp = s.match(/^INT\s+(.+?)\s*\((.*)\)$/i)
  if (interp) {
    const d1 = parseSimple(interp[1])
    if (d1) return { mod: 'exact', d1 }
  }

  let m = s.match(/^(?:bet|between|entre)\s+(.+?)\s+(?:and|et)\s+(.+)$/i)
  if (m) {
    const d1 = parseSimple(m[1]), d2 = parseSimple(m[2])
    if (d1 && d2) return { mod: 'between', d1, d2 }
  }
  m = s.match(/^(?:from|de|du)\s+(.+?)\s+(?:to|[àa]|au)\s+(.+)$/i)
  if (m) {
    const d1 = parseSimple(m[1]), d2 = parseSimple(m[2])
    if (d1 && d2) return { mod: 'fromto', d1, d2 }
  }
  m = s.match(/^(?:from|depuis)\s+(.+)$/i)
  if (m) {
    const d1 = parseSimple(m[1])
    if (d1) return { mod: 'from', d1 }
  }
  m = s.match(/^(?:to|jusqu'?(?:en|au|à)?)\s+(.+)$/i)
  if (m) {
    const d1 = parseSimple(m[1])
    if (d1) return { mod: 'to', d1 }
  }
  for (const p of PREFIXES) {
    const pm = s.match(p.re)
    if (pm) {
      const d1 = parseSimple(s.slice(pm[0].length))
      if (d1) return { mod: p.mod, d1 }
    }
  }
  const d1 = parseSimple(s)
  if (d1) return { mod: 'exact', d1 }
  return { mod: 'text', text: raw }
}

function dmyToGedcom(d: DMY): string {
  const parts: string[] = []
  if (d.d && d.m) parts.push(String(d.d))
  if (d.m) parts.push(GED_MONTHS[d.m - 1])
  if (d.y !== undefined) parts.push(String(d.y))
  return parts.join(' ')
}

/** Sérialise au format GEDCOM 5.5.1 */
export function toGedcomDate(p: ParsedDate): string {
  const a = p.d1 ? dmyToGedcom(p.d1) : ''
  const b = p.d2 ? dmyToGedcom(p.d2) : ''
  switch (p.mod) {
    case 'exact': return a
    case 'about': return `ABT ${a}`
    case 'calculated': return `CAL ${a}`
    case 'estimated': return `EST ${a}`
    case 'before': return `BEF ${a}`
    case 'after': return `AFT ${a}`
    case 'between': return `BET ${a} AND ${b}`
    case 'from': return `FROM ${a}`
    case 'to': return `TO ${a}`
    case 'fromto': return `FROM ${a} TO ${b}`
    case 'text': return `(${p.text ?? ''})`
  }
}

/** Normalise une saisie libre vers le format GEDCOM stocké */
export function normalizeDateInput(input: string): string | undefined {
  const p = parseDateInput(input)
  return p ? toGedcomDate(p) : undefined
}

const parseCache = new Map<string, ParsedDate | undefined>()
/** Analyse une date stockée (GEDCOM), avec cache */
export function parseStoredDate(stored: string | undefined): ParsedDate | undefined {
  if (!stored) return undefined
  if (parseCache.has(stored)) return parseCache.get(stored)
  const p = parseDateInput(stored)
  if (parseCache.size > 5000) parseCache.clear()
  parseCache.set(stored, p)
  return p
}

/** Année représentative (approximative) d'une date */
export function dateYear(stored: string | undefined): number | undefined {
  const p = parseStoredDate(stored)
  if (!p || p.mod === 'text') return undefined
  if (p.mod === 'between' && p.d1?.y !== undefined && p.d2?.y !== undefined) {
    return Math.round((p.d1.y + p.d2.y) / 2)
  }
  return p.d1?.y
}

/** Valeur triable (aaaammjj), undefined si pas d'année */
export function dateSortKey(stored: string | undefined): number | undefined {
  const p = parseStoredDate(stored)
  if (!p || p.mod === 'text' || p.d1?.y === undefined) return undefined
  const d = p.d1
  let k = d.y! * 10000 + (d.m ?? 0) * 100 + (d.d ?? 0)
  if (p.mod === 'before') k -= 0.5
  if (p.mod === 'after') k += 0.5
  return k
}

/** Bornes [min, max] en jours approximatifs, pour les contrôles de cohérence */
export function dateRange(stored: string | undefined): [number, number] | undefined {
  const p = parseStoredDate(stored)
  if (!p || p.mod === 'text' || p.d1?.y === undefined) return undefined
  const lo = (d: DMY) => d.y! * 372 + ((d.m ?? 1) - 1) * 31 + ((d.d ?? 1) - 1)
  const hi = (d: DMY) => d.y! * 372 + ((d.m ?? 12) - 1) * 31 + ((d.d ?? 31) - 1)
  const d1 = p.d1
  switch (p.mod) {
    case 'exact': return [lo(d1), hi(d1)]
    case 'about': case 'estimated': case 'calculated':
      return [lo(d1) - 5 * 372, hi(d1) + 5 * 372]
    case 'before': return [-Infinity, hi(d1)]
    case 'after': return [lo(d1), Infinity]
    case 'between': case 'fromto':
      return [lo(d1), p.d2?.y !== undefined ? hi(p.d2) : hi(d1)]
    case 'from': return [lo(d1), Infinity]
    case 'to': return [-Infinity, hi(d1)]
  }
  return undefined
}

export type Translate = TFunction

function formatDMY(d: DMY, lang: string, month: 'long' | 'short' = 'long'): string {
  if (d.y === undefined) return ''
  if (d.m && d.d) {
    return new Intl.DateTimeFormat(lang, { day: 'numeric', month, year: 'numeric', timeZone: 'UTC' })
      .format(new Date(Date.UTC(2000, d.m - 1, d.d)))
      .replace('2000', String(d.y))
  }
  if (d.m) {
    return new Intl.DateTimeFormat(lang, { month, timeZone: 'UTC' })
      .format(new Date(Date.UTC(2000, d.m - 1, 1))) + ' ' + d.y
  }
  return String(d.y)
}

/** Affichage localisé d'une date stockée ; `short` abrège les mois (« 11 janv. 1923 ») */
export function formatDate(stored: string | undefined, t: Translate, lang = 'fr', opts: { short?: boolean } = {}): string {
  const p = parseStoredDate(stored)
  if (!p) return ''
  if (p.mod === 'text') return p.text ?? ''
  const month = opts.short ? 'short' : 'long'
  const a = p.d1 ? formatDMY(p.d1, lang, month) : ''
  const b = p.d2 ? formatDMY(p.d2, lang, month) : ''
  if (p.mod === 'exact') return a
  return t(`date.${p.mod}`, { a, b })
}

/** Forme courte (année avec qualificatif) pour les cartes de l'arbre */
export function formatYear(stored: string | undefined, t: Translate): string {
  const p = parseStoredDate(stored)
  if (!p || p.mod === 'text') return ''
  const y = dateYear(stored)
  if (y === undefined) return ''
  switch (p.mod) {
    case 'about': case 'estimated': case 'calculated': case 'between': return t('date.shortAbout', { y })
    case 'before': case 'to': return t('date.shortBefore', { y })
    case 'after': case 'from': return t('date.shortAfter', { y })
    default: return String(y)
  }
}

/** Âge approximatif en années entre deux dates */
export function yearsBetween(a: string | undefined, b: string | undefined): number | undefined {
  const pa = parseStoredDate(a), pb = parseStoredDate(b)
  if (!pa?.d1?.y || !pb?.d1?.y || pa.mod === 'text' || pb.mod === 'text') return undefined
  let years = pb.d1.y - pa.d1.y
  if (pa.d1.m && pb.d1.m && pa.mod === 'exact' && pb.mod === 'exact') {
    if (pb.d1.m < pa.d1.m || (pb.d1.m === pa.d1.m && (pb.d1.d ?? 1) < (pa.d1.d ?? 1))) years--
  }
  return years
}
