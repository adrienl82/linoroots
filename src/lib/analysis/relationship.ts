import type { ID, Person, Sex } from '../../db/types'
import type { TreeIndex } from '../graph'

interface Reach {
  depth: number
  /** Personne précédente sur le chemin (un cran plus près du point de départ) */
  via?: ID
}

function ancestorsBfs(idx: TreeIndex, start: ID): Map<ID, Reach> {
  const out = new Map<ID, Reach>([[start, { depth: 0 }]])
  let frontier = [start]
  for (let depth = 1; frontier.length && depth < 200; depth++) {
    const next: ID[] = []
    for (const id of frontier) {
      for (const p of idx.allParents(id)) {
        if (!out.has(p.id)) {
          out.set(p.id, { depth, via: id })
          next.push(p.id)
        }
      }
    }
    frontier = next
  }
  return out
}

function pathUp(reach: Map<ID, Reach>, to: ID): ID[] {
  const path: ID[] = []
  let cur: ID | undefined = to
  while (cur) {
    path.push(cur)
    cur = reach.get(cur)?.via
  }
  return path.reverse() // départ → ancêtre
}

export interface BloodLink {
  a: number // générations de A jusqu'à l'ancêtre commun
  b: number // générations de B jusqu'à l'ancêtre commun
  half: boolean
  commonAncestors: ID[]
  path: ID[]
}

/** Lien de sang le plus proche entre A et B (ancêtre commun minimisant a + b) */
export function bloodLink(idx: TreeIndex, aId: ID, bId: ID): BloodLink | undefined {
  const ra = ancestorsBfs(idx, aId)
  const rb = ancestorsBfs(idx, bId)
  let best: { id: ID; a: number; b: number } | undefined
  const commons: { id: ID; a: number; b: number }[] = []
  for (const [id, x] of ra) {
    const y = rb.get(id)
    if (!y) continue
    commons.push({ id, a: x.depth, b: y.depth })
    if (!best || x.depth + y.depth < best.a + best.b) best = { id, a: x.depth, b: y.depth }
  }
  if (!best) return undefined
  const same = commons.filter((c) => c.a === best!.a && c.b === best!.b).map((c) => c.id)
  let half = false
  if (best.a > 0 && best.b > 0 && same.length === 1) {
    // demi-lien si les deux lignées descendent de l'ancêtre par des unions différentes
    const ca = best.id
    const childA = ra.get(ca)!.via!, childB = rb.get(ca)!.via!
    const famOf = (c: ID) => idx.parentFamilies(c).find((f) => f.partner1Id === ca || f.partner2Id === ca)?.id
    const fa = famOf(childA), fb = famOf(childB)
    half = !!fa && !!fb && fa !== fb
  }
  const up = pathUp(ra, best.id)
  const down = pathUp(rb, best.id).reverse().slice(1)
  return { a: best.a, b: best.b, half, commonAncestors: same, path: [...up, ...down] }
}

const g = (sex: Sex | undefined, m: string, f: string) => (sex === 'F' ? f : m)
const ord = (n: number) => (n === 1 ? '1er' : `${n}e`)

function cousinLabel(n: number, sex: Sex | undefined): string {
  if (n === 2) return g(sex, 'cousin germain', 'cousine germaine')
  if (n === 3) return g(sex, 'cousin issu de germain', 'cousine issue de germain')
  return g(sex, `cousin au ${ord(n - 1)} degré`, `cousine au ${ord(n - 1)} degré`)
}

/** Libellé de B vu depuis A, à partir des distances à l'ancêtre commun */
export function bloodLabelFr(a: number, b: number, sex: Sex | undefined, half = false): string {
  const demi = half ? 'demi-' : ''
  if (a === 0 && b === 0) return 'la même personne'
  if (b === 0) {
    if (a === 1) return g(sex, 'père', 'mère')
    if (a === 2) return g(sex, 'grand-père', 'grand-mère')
    if (a <= 4) return 'arrière-'.repeat(a - 2) + g(sex, 'grand-père', 'grand-mère')
    return g(sex, `ancêtre direct (${a} générations)`, `ancêtre directe (${a} générations)`)
  }
  if (a === 0) {
    if (b === 1) return g(sex, 'fils', 'fille')
    if (b === 2) return g(sex, 'petit-fils', 'petite-fille')
    if (b <= 4) return 'arrière-'.repeat(b - 2) + g(sex, 'petit-fils', 'petite-fille')
    return g(sex, `descendant direct (${b} générations)`, `descendante directe (${b} générations)`)
  }
  if (a === 1 && b === 1) return demi + g(sex, 'frère', 'sœur')
  if (a === 1) {
    if (b === 2) return demi + g(sex, 'neveu', 'nièce')
    if (b === 3) return demi + g(sex, 'petit-neveu', 'petite-nièce')
    if (b === 4) return demi + g(sex, 'arrière-petit-neveu', 'arrière-petite-nièce')
    return `${demi}${g(sex, 'descendant', 'descendante')} d'un frère ou d'une sœur (${b - 1} générations)`
  }
  if (b === 1) {
    if (a === 2) return demi + g(sex, 'oncle', 'tante')
    if (a === 3) return demi + g(sex, 'grand-oncle', 'grand-tante')
    if (a === 4) return demi + g(sex, 'arrière-grand-oncle', 'arrière-grand-tante')
    return `${demi}${g(sex, 'frère', 'sœur')} d'un ancêtre (${a - 1} générations)`
  }
  if (a === b) return demi + cousinLabel(a, sex)
  if (a === 3 && b === 2) return demi + g(sex, 'oncle à la mode de Bretagne', 'tante à la mode de Bretagne')
  if (a === 2 && b === 3) return demi + g(sex, 'neveu à la mode de Bretagne', 'nièce à la mode de Bretagne')
  const n = Math.min(a, b), diff = Math.abs(a - b)
  const dir = b < a ? 'au-dessus' : 'en dessous'
  return `${demi}${cousinLabel(n, sex)}, ${diff} génération${diff > 1 ? 's' : ''} ${dir}`
}

export interface RelationshipResult {
  label: string
  kind: 'self' | 'blood' | 'spouse' | 'inlaw' | 'none'
  /** Degré civil (somme des générations), pour les liens de sang */
  degree?: number
  path: ID[]
  commonAncestors?: ID[]
}

function spouseIds(idx: TreeIndex, id: ID): ID[] {
  return idx.spouses(id).map((s) => s.spouse?.id).filter((x): x is ID => !!x)
}

// ---------------------------------------------------------------- vocabulaire par langue

interface Lexicon {
  same: string
  none: string
  blood: (a: number, b: number, sex: Sex | undefined, half: boolean) => string
  spouse: (sex: Sex | undefined, married: boolean) => string
  /** B est un parent par le sang du conjoint de A */
  spouseRelative: (l: BloodLink, sexB: Sex | undefined, spouseSex: Sex | undefined) => string
  /** B est le conjoint d'un parent par le sang de A */
  relativeSpouse: (l: BloodLink, sexB: Sex | undefined, relSex: Sex | undefined) => string
}

const FR: Lexicon = {
  same: 'la même personne',
  none: 'aucun lien trouvé dans l’arbre',
  blood: bloodLabelFr,
  spouse: (sex, married) => (married ? g(sex, 'époux', 'épouse') : g(sex, 'conjoint', 'conjointe')),
  spouseRelative: (l, sexB, sSex) => {
    if (l.a === 1 && l.b === 0) return g(sexB, 'beau-père', 'belle-mère')
    if (l.a === 1 && l.b === 1) return l.half ? g(sexB, 'demi-beau-frère', 'demi-belle-sœur') : g(sexB, 'beau-frère', 'belle-sœur')
    if (l.a === 0 && l.b === 1) return g(sexB, 'beau-fils (enfant du conjoint)', 'belle-fille (enfant du conjoint)')
    return `${bloodLabelFr(l.a, l.b, sexB, l.half)} ${g(sSex, 'du conjoint', 'de la conjointe')}`
  },
  relativeSpouse: (l, sexB, tSex) => {
    if (l.a === 0 && l.b === 1) return g(sexB, 'gendre', 'belle-fille')
    if (l.a === 1 && l.b === 1) return g(sexB, 'beau-frère', 'belle-sœur')
    if (l.a === 1 && l.b === 0) return g(sexB, 'beau-père (conjoint du parent)', 'belle-mère (conjointe du parent)')
    if (l.a === 2 && l.b === 1) return g(sexB, 'oncle par alliance', 'tante par alliance')
    return `${g(sexB, 'conjoint', 'conjointe')} ${g(tSex, 'du', 'de la')} ${bloodLabelFr(l.a, l.b, tSex, l.half)}`
  },
}

const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth']
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)

/** Libellé anglais : B vu depuis A */
export function bloodLabelEn(a: number, b: number, sex: Sex | undefined, half = false): string {
  const h = half ? 'half-' : ''
  const great = (n: number) => 'great-'.repeat(Math.max(0, n))
  if (a === 0 && b === 0) return 'the same person'
  if (b === 0) return a === 1 ? g(sex, 'father', 'mother') : `${great(a - 2)}${g(sex, 'grandfather', 'grandmother')}`
  if (a === 0) return b === 1 ? g(sex, 'son', 'daughter') : `${great(b - 2)}${g(sex, 'grandson', 'granddaughter')}`
  if (a === 1 && b === 1) return h + g(sex, 'brother', 'sister')
  if (a === 1) return `${h}${great(b - 2)}${g(sex, 'nephew', 'niece')}`
  if (b === 1) return `${h}${great(a - 2)}${g(sex, 'uncle', 'aunt')}`
  const n = Math.min(a, b) - 1, removed = Math.abs(a - b)
  return `${h}${ORDINALS[n] ?? `${n}th`} cousin${removed ? ` ${times(removed)} removed` : ''}`
}

const EN: Lexicon = {
  same: 'the same person',
  none: 'no relationship found in the tree',
  blood: bloodLabelEn,
  spouse: (sex, married) => (married ? g(sex, 'husband', 'wife') : 'partner'),
  spouseRelative: (l, sexB) => {
    if (l.a === 1 && l.b === 0) return g(sexB, 'father-in-law', 'mother-in-law')
    if (l.a === 1 && l.b === 1) return g(sexB, 'brother-in-law', 'sister-in-law')
    if (l.a === 0 && l.b === 1) return g(sexB, 'stepson', 'stepdaughter')
    return `spouse’s ${bloodLabelEn(l.a, l.b, sexB, l.half)}`
  },
  relativeSpouse: (l, sexB, tSex) => {
    if (l.a === 0 && l.b === 1) return g(sexB, 'son-in-law', 'daughter-in-law')
    if (l.a === 1 && l.b === 1) return g(sexB, 'brother-in-law', 'sister-in-law')
    if (l.a === 1 && l.b === 0) return g(sexB, 'stepfather', 'stepmother')
    if (l.a === 2 && l.b === 1) return g(sexB, 'uncle by marriage', 'aunt by marriage')
    return `spouse of the ${bloodLabelEn(l.a, l.b, tSex, l.half)}`
  },
}

/** Relation de B par rapport à A (« B est le/la … de A ») */
export function findRelationship(idx: TreeIndex, aId: ID, bId: ID, lang: string = 'fr'): RelationshipResult {
  const lex = lang.startsWith('en') ? EN : FR
  const B = idx.person(bId)
  const sexB = B?.sex
  if (aId === bId) return { label: lex.same, kind: 'self', path: [aId] }

  const blood = bloodLink(idx, aId, bId)
  if (blood) {
    return {
      label: lex.blood(blood.a, blood.b, sexB, blood.half),
      kind: 'blood', degree: blood.a + blood.b, path: blood.path, commonAncestors: blood.commonAncestors,
    }
  }

  if (spouseIds(idx, aId).includes(bId)) {
    const fam = idx.spouses(aId).find((s) => s.spouse?.id === bId)?.family
    return { label: lex.spouse(sexB, fam?.relType === 'married'), kind: 'spouse', path: [aId, bId] }
  }

  // B est un parent par le sang du conjoint de A
  let bestInlaw: { r: RelationshipResult; score: number } | undefined
  const consider = (r: RelationshipResult, score: number) => {
    if (!bestInlaw || score < bestInlaw.score) bestInlaw = { r, score }
  }
  for (const sId of spouseIds(idx, aId)) {
    const l = bloodLink(idx, sId, bId)
    if (!l) continue
    const label = lex.spouseRelative(l, sexB, idx.person(sId)?.sex)
    consider({ label, kind: 'inlaw', degree: l.a + l.b, path: [aId, ...l.path] }, l.a + l.b)
  }
  // B est le conjoint d'un parent par le sang de A
  for (const tId of spouseIds(idx, bId)) {
    const l = bloodLink(idx, aId, tId)
    if (!l) continue
    const label = lex.relativeSpouse(l, sexB, idx.person(tId)?.sex)
    consider({ label, kind: 'inlaw', degree: l.a + l.b, path: [...l.path, bId] }, l.a + l.b + 0.5)
  }
  if (bestInlaw) return bestInlaw.r

  return { label: lex.none, kind: 'none', path: [] }
}

export function describe(p: Person | undefined): string {
  return p ? `${p.givenNames} ${p.surname}`.trim() : '?'
}
