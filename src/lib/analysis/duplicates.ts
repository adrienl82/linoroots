import type { ID, Person } from '../../db/types'
import { normalizeText, type TreeIndex } from '../graph'

/** Similarité de Jaro-Winkler (0–1) */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a ? 1 : 0
  if (!a || !b) return 0
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1)
  const am = new Array<boolean>(a.length).fill(false)
  const bm = new Array<boolean>(b.length).fill(false)
  let matches = 0
  for (let i = 0; i < a.length; i++) {
    const lo = Math.max(0, i - range), hi = Math.min(i + range + 1, b.length)
    for (let j = lo; j < hi; j++) {
      if (bm[j] || a[i] !== b[j]) continue
      am[i] = bm[j] = true
      matches++
      break
    }
  }
  if (!matches) return 0
  let t = 0, k = 0
  for (let i = 0; i < a.length; i++) {
    if (!am[i]) continue
    while (!bm[k]) k++
    if (a[i] !== b[k]) t++
    k++
  }
  const jaro = (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3
  let prefix = 0
  while (prefix < 4 && a[prefix] === b[prefix]) prefix++
  return jaro + prefix * 0.1 * (1 - jaro)
}

/** Similarité de prénoms : tolère « Jean » vs « Jean Marie » */
function givenSimilarity(a: string, b: string): number {
  const ta = a.split(' ').filter(Boolean), tb = b.split(' ').filter(Boolean)
  if (!ta.length || !tb.length) return 0.5
  const full = jaroWinkler(a, b)
  const first = jaroWinkler(ta[0], tb[0])
  const shared = ta.some((x) => tb.includes(x)) ? 0.9 : 0
  return Math.max(full, first * 0.95, shared)
}

export interface DuplicateCandidate {
  a: ID
  b: ID
  score: number
  reasons: string[]
}

/** Recherche de doublons probables (équivalent des « Smart Matches » internes à l'arbre) */
export function findDuplicates(idx: TreeIndex, threshold = 0.78): DuplicateCandidate[] {
  const persons = [...idx.persons.values()]
  const norm = new Map<ID, { g: string; s: string; m: string }>()
  for (const p of persons) {
    norm.set(p.id, { g: normalizeText(p.givenNames), s: normalizeText(p.surname), m: normalizeText(p.marriedName ?? '') })
  }
  // regroupement par 2 premières lettres du nom (nom de naissance ou d'épouse)
  const blocks = new Map<string, Person[]>()
  for (const p of persons) {
    const n = norm.get(p.id)!
    const keys = new Set([n.s.slice(0, 2), n.m.slice(0, 2)].filter(Boolean))
    if (!keys.size) keys.add('_' + n.g.slice(0, 2))
    for (const k of keys) {
      const l = blocks.get(k) ?? []
      l.push(p)
      blocks.set(k, l)
    }
  }
  const seen = new Set<string>()
  const out: DuplicateCandidate[] = []
  for (const list of blocks.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const A = list[i], B = list[j]
        const key = A.id < B.id ? A.id + B.id : B.id + A.id
        if (seen.has(key)) continue
        seen.add(key)
        const c = scorePair(idx, A, B, norm.get(A.id)!, norm.get(B.id)!)
        if (c && c.score >= threshold) out.push(c)
      }
    }
  }
  return out.sort((x, y) => y.score - x.score)
}

function scorePair(
  idx: TreeIndex, A: Person, B: Person,
  na: { g: string; s: string; m: string }, nb: { g: string; s: string; m: string },
): DuplicateCandidate | undefined {
  if (A.sex !== 'U' && B.sex !== 'U' && A.sex !== B.sex) return undefined
  // liens directs incompatibles avec un doublon
  const parentsA = idx.allParents(A.id).map((p) => p.id)
  const parentsB = idx.allParents(B.id).map((p) => p.id)
  if (parentsA.includes(B.id) || parentsB.includes(A.id)) return undefined
  if (idx.spouses(A.id).some((s) => s.spouse?.id === B.id)) return undefined

  const reasons: string[] = []
  const gs = givenSimilarity(na.g, nb.g)
  const ss = Math.max(
    jaroWinkler(na.s, nb.s),
    na.m ? jaroWinkler(na.m, nb.s) : 0,
    nb.m ? jaroWinkler(na.s, nb.m) : 0,
  )
  let score = gs * 0.45 + ss * 0.35
  if (gs > 0.9 && ss > 0.9) reasons.push('sameName')
  else if (gs > 0.8 && ss > 0.8) reasons.push('similarName')

  const ya = idx.birthYear(A.id), yb = idx.birthYear(B.id)
  if (ya !== undefined && yb !== undefined) {
    const d = Math.abs(ya - yb)
    if (d === 0) { score += 0.2; reasons.push('sameBirthYear') }
    else if (d <= 2) { score += 0.12; reasons.push('closeBirthYear') }
    else if (d <= 5) score += 0
    else score -= 0.35
  } else score += 0.05

  const da = idx.deathYear(A.id), dbY = idx.deathYear(B.id)
  if (da !== undefined && dbY !== undefined) {
    if (da === dbY) { score += 0.08; reasons.push('sameDeathYear') }
    else if (Math.abs(da - dbY) > 3) score -= 0.25
  }

  const pa = idx.placeName(idx.birth(A.id)?.placeId), pb = idx.placeName(idx.birth(B.id)?.placeId)
  if (pa && pb && normalizeText(pa).split(' ')[0] === normalizeText(pb).split(' ')[0]) {
    score += 0.05
    reasons.push('sameBirthPlace')
  }

  if (parentsA.some((x) => parentsB.includes(x))) {
    // même parent : soit doublon, soit frère/sœur de même prénom (décès en bas âge fréquent)
    score += 0.1
    reasons.push('sharedParent')
  }
  const spA = idx.spouses(A.id).map((s) => normalizeText(s.spouse?.givenNames ?? '') + normalizeText(s.spouse?.surname ?? ''))
  const spB = idx.spouses(B.id).map((s) => normalizeText(s.spouse?.givenNames ?? '') + normalizeText(s.spouse?.surname ?? ''))
  if (spA.some((x) => x && spB.includes(x))) {
    score += 0.12
    reasons.push('sameSpouseName')
  }
  return { a: A.id, b: B.id, score: Math.min(1, score), reasons }
}
