import type { ID } from '../../db/types'
import type { TreeIndex } from '../graph'

/**
 * Numérotation Sosa-Stradonitz : la personne de départ (de cujus) = 1,
 * le père de n = 2n, la mère de n = 2n + 1. Un ancêtre présent par plusieurs
 * lignées (implexe) reçoit plusieurs numéros.
 */
export interface SosaResult {
  rootId: ID
  /** numéros de chaque ancêtre, du plus petit au plus grand */
  numbers: Map<ID, number[]>
  /** par génération (1 = de cujus) : ancêtres attendus, trouvés (numéros distincts), personnes distinctes */
  generations: { generation: number; expected: number; found: number; distinct: number }[]
  /** ancêtres présents plusieurs fois */
  implexes: { personId: ID; numbers: number[] }[]
}

/** Au-delà, les numéros dépassent la précision des nombres JavaScript */
export const MAX_SOSA_GENERATIONS = 52

export function generationOf(sosa: number): number {
  return Math.floor(Math.log2(sosa)) + 1
}

const cache = new WeakMap<TreeIndex, Map<ID, SosaResult>>()

export function computeSosa(idx: TreeIndex, rootId: ID): SosaResult {
  let byRoot = cache.get(idx)
  if (!byRoot) cache.set(idx, (byRoot = new Map()))
  const hit = byRoot.get(rootId)
  if (hit) return hit

  const numbers = new Map<ID, number[]>()
  const found = new Map<number, number>() // génération → numéros trouvés
  const distinct = new Map<number, Set<ID>>()
  let frontier: { id: ID; n: number }[] = [{ id: rootId, n: 1 }]
  for (let gen = 1; frontier.length && gen <= MAX_SOSA_GENERATIONS; gen++) {
    const next: { id: ID; n: number }[] = []
    for (const { id, n } of frontier) {
      const list = numbers.get(id)
      if (list) list.push(n)
      else numbers.set(id, [n])
      found.set(gen, (found.get(gen) ?? 0) + 1)
      const set = distinct.get(gen) ?? new Set<ID>()
      set.add(id)
      distinct.set(gen, set)
      const { father, mother } = idx.parents(id)
      if (father) next.push({ id: father.id, n: 2 * n })
      if (mother) next.push({ id: mother.id, n: 2 * n + 1 })
    }
    frontier = next
  }
  for (const l of numbers.values()) l.sort((a, b) => a - b)
  const generations = [...found.keys()].sort((a, b) => a - b).map((g) => ({
    generation: g, expected: 2 ** (g - 1), found: found.get(g)!, distinct: distinct.get(g)!.size,
  }))
  const implexes = [...numbers.entries()]
    .filter(([, l]) => l.length > 1)
    .map(([personId, l]) => ({ personId, numbers: l }))
    .sort((a, b) => a.numbers[0] - b.numbers[0])
  const res = { rootId, numbers, generations, implexes }
  byRoot.set(rootId, res)
  return res
}

/** Branche d'un numéro Sosa : côté paternel (2, 4, 5, 8…) ou maternel (3, 6, 7, 12…) */
export function sosaSide(n: number): 'paternal' | 'maternal' | 'self' {
  if (n === 1) return 'self'
  let x = n
  while (x > 3) x = Math.floor(x / 2)
  return x === 2 ? 'paternal' : 'maternal'
}
