import type { Family, ID } from '../db/types'
import type { TreeIndex } from './graph'

export const CARD_W = 200
export const CARD_H = 76
export const H_GAP = 28
export const SPOUSE_GAP = 18
export const V_GAP = 64
const ROW = CARD_H + V_GAP

export interface LayoutNode {
  key: string
  personId?: ID
  /** coin supérieur gauche */
  x: number
  y: number
  generation: number
  role: 'focus' | 'ancestor' | 'descendant' | 'spouse' | 'sibling' | 'collateral' | 'ghost'
  /** Pour une case fantôme : à qui ajouter un parent, et lequel */
  ghost?: { childId: ID; kind: 'father' | 'mother' }
}

export interface LayoutEdge {
  key: string
  d: string
  dashed?: boolean
}

export interface TreeLayout {
  nodes: LayoutNode[]
  edges: LayoutEdge[]
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
}

export interface LayoutOptions {
  ancestors: number // générations au-dessus
  descendants: number // générations en dessous
  siblings: boolean
  /** Frères et sœurs des parents (oncles, tantes) et leurs descendants (cousins) */
  collaterals?: boolean
  /** générations (depuis la personne centrale) pour lesquelles on propose « + Ajouter un parent » */
  ghostDepth?: number
}

/** Ligne orthogonale d'une origine (parents) vers une rangée d'enfants */
/** Rayon des virages des liens */
export const EDGE_RADIUS = 12

/**
 * Lien orthogonal à angles arrondis d'une origine (parents) vers chaque enfant :
 * descente jusqu'à mi-hauteur, virage, horizontale, virage, descente vers l'enfant.
 * Les tronçons communs se superposent, ce qui donne l'aspect d'un « peigne ».
 */
function familyPath(origin: { x: number; y: number } | undefined, childCenters: number[], childTop: number): string {
  if (!childCenters.length) return ''
  const mid = childTop - V_GAP / 2
  // sans parents connus (fratrie seule) : la barre part de son milieu, sans tronc vertical
  const ox = origin?.x ?? (Math.min(...childCenters) + Math.max(...childCenters)) / 2
  const oy = origin?.y ?? mid
  let d = ''
  for (const cx of childCenters) {
    const dx = cx - ox
    if (Math.abs(dx) < 0.5) {
      d += `M${ox},${oy}V${childTop}`
      continue
    }
    const dir = Math.sign(dx)
    const r = Math.min(EDGE_RADIUS, Math.abs(dx) / 2, childTop - mid)
    const r1 = Math.min(r, mid - oy) // virage du haut (absent si le tronc est nul)
    d += `M${ox},${oy}`
    if (r1 > 0) d += `V${mid - r1}Q${ox},${mid} ${ox + dir * r1},${mid}`
    d += `H${cx - dir * r}Q${cx},${mid} ${cx},${mid + r}V${childTop}`
  }
  return d
}

export function computeLayout(idx: TreeIndex, focusId: ID, opts: LayoutOptions): TreeLayout {
  const nodes: LayoutNode[] = []
  const edges: LayoutEdge[] = []
  const ghostDepth = opts.ghostDepth ?? 2

  // ------------------------------------------------------------ Ascendants
  type Slot = { personId?: ID; ghost?: LayoutNode['ghost'] }

  const parentSlots = (id: ID, gen: number): { father: Slot; mother: Slot } | undefined => {
    const { father, mother } = idx.parents(id)
    if (!father && !mother) {
      return gen < ghostDepth
        ? { father: { ghost: { childId: id, kind: 'father' } }, mother: { ghost: { childId: id, kind: 'mother' } } }
        : undefined
    }
    return {
      father: father ? { personId: father.id } : gen < ghostDepth ? { ghost: { childId: id, kind: 'father' } } : {},
      mother: mother ? { personId: mother.id } : gen < ghostDepth ? { ghost: { childId: id, kind: 'mother' } } : {},
    }
  }
  const slotExists = (s: Slot) => !!(s.personId || s.ghost)

  /** Étendue (gauche, droite) d'un sous-arbre d'ascendants autour du centre de la personne */
  type Ext = { l: number; r: number }
  const HALF = CARD_W / 2
  const leafExt: Ext = { l: HALF, r: HALF }
  const upExtMemo = new Map<string, Ext>()
  const slotExt = (s: Slot, gen: number, guard: Set<ID>): Ext | undefined =>
    !slotExists(s) ? undefined : s.personId ? upExt(s.personId, gen, guard) : leafExt
  const upExt = (id: ID, gen: number, guard: Set<ID>): Ext => {
    const k = `${id}:${gen}`
    if (upExtMemo.has(k)) return upExtMemo.get(k)!
    let ext = leafExt
    if (gen < opts.ancestors && !guard.has(id)) {
      const ps = parentSlots(id, gen)
      if (ps) {
        guard.add(id)
        ext = combine(slotExt(ps.father, gen + 1, guard), slotExt(ps.mother, gen + 1, guard)).ext
        guard.delete(id)
      }
    }
    upExtMemo.set(k, ext)
    return ext
  }
  /** Écart entre les centres du père et de la mère, et étendue résultante pour l'enfant */
  const combine = (f: Ext | undefined, m: Ext | undefined): { dist: number; ext: Ext } => {
    if (f && m) {
      const dist = f.r + H_GAP + m.l
      return { dist, ext: { l: Math.max(HALF, dist / 2 + f.l), r: Math.max(HALF, dist / 2 + m.r) } }
    }
    const one = f ?? m
    return { dist: 0, ext: one ? { l: Math.max(HALF, one.l), r: Math.max(HALF, one.r) } : leafExt }
  }

  /** Place les ascendants de `id` (dont le centre est déjà fixé à cx, rangée gen) */
  const placeUp = (id: ID, gen: number, cx: number, keyPrefix: string, guard: Set<ID>) => {
    if (gen >= opts.ancestors || guard.has(id)) return
    const ps = parentSlots(id, gen)
    if (!ps) return
    guard.add(id)
    const childTop = -gen * ROW
    const rowY = -(gen + 1) * ROW
    const fe = slotExt(ps.father, gen + 1, guard)
    const me = slotExt(ps.mother, gen + 1, guard)
    const { dist } = combine(fe, me)
    // le milieu du couple est à l'aplomb de l'enfant
    let fcx: number | undefined, mcx: number | undefined
    if (fe && me) {
      fcx = cx - dist / 2
      mcx = cx + dist / 2
    } else if (fe) fcx = cx
    else if (me) mcx = cx

    const put = (slot: Slot, c: number, which: string) => {
      const key = `${keyPrefix}${which}`
      nodes.push({
        key, personId: slot.personId, x: c - CARD_W / 2, y: rowY, generation: -(gen + 1),
        role: slot.ghost ? 'ghost' : 'ancestor', ghost: slot.ghost,
      })
      if (slot.personId) placeUp(slot.personId, gen + 1, c, key, guard)
    }
    if (fcx !== undefined) put(ps.father, fcx, 'F')
    if (mcx !== undefined) put(ps.mother, mcx, 'M')

    const coupleY = rowY + CARD_H / 2
    const dashed = !!(ps.father.ghost || ps.mother.ghost)
    if (fcx !== undefined && mcx !== undefined) {
      edges.push({ key: `${keyPrefix}c`, d: `M${fcx + CARD_W / 2},${coupleY}H${mcx - CARD_W / 2}`, dashed })
      edges.push({ key: `${keyPrefix}p`, d: `M${cx},${coupleY}V${childTop}`, dashed })
    } else {
      edges.push({ key: `${keyPrefix}p`, d: `M${cx},${rowY + CARD_H}V${childTop}`, dashed })
    }
    guard.delete(id)
  }

  // ------------------------------------------------------------ Descendants
  const downWidthMemo = new Map<string, number>()
  const unitWidth = (id: ID) => {
    const n = idx.spouses(id).filter((s) => s.spouse).length
    return CARD_W * (1 + n) + SPOUSE_GAP * n
  }
  const familiesToShow = (id: ID): Family[] => idx.spouses(id).map((s) => s.family)

  const downWidth = (id: ID, gen: number, guard: Set<ID>): number => {
    const k = `${id}:${gen}`
    if (downWidthMemo.has(k)) return downWidthMemo.get(k)!
    const uw = unitWidth(id)
    let cw = 0
    if (gen < opts.descendants && !guard.has(id)) {
      guard.add(id)
      const kids = familiesToShow(id).flatMap((f) => idx.childrenOfFamily(f))
      kids.forEach((c, i) => { cw += downWidth(c.id, gen + 1, guard) + (i ? H_GAP : 0) })
      guard.delete(id)
    }
    const w = Math.max(uw, cw)
    downWidthMemo.set(k, w)
    return w
  }

  /** Place la personne (et ses conjoints) dans le bloc [left, left+w], puis ses descendants. Renvoie le centre de la personne. */
  const placeDown = (id: ID, gen: number, left: number, keyPrefix: string, guard: Set<ID>, role: LayoutNode['role']): number => {
    const w = downWidth(id, gen, guard)
    const uw = unitWidth(id)
    const y = gen * ROW
    const unitLeft = left + (w - uw) / 2
    nodes.push({ key: keyPrefix, personId: id, x: unitLeft, y, generation: gen, role })
    const pcx = unitLeft + CARD_W / 2
    const spouseLinks = idx.spouses(id)
    const spouseCenters = new Map<ID, number>()
    let sx = unitLeft + CARD_W + SPOUSE_GAP
    let prevRight = unitLeft + CARD_W
    spouseLinks.forEach((s, i) => {
      if (!s.spouse) return
      nodes.push({ key: `${keyPrefix}s${i}`, personId: s.spouse.id, x: sx, y, generation: gen, role: 'spouse' })
      edges.push({ key: `${keyPrefix}sc${i}`, d: `M${prevRight},${y + CARD_H / 2}H${sx}` })
      spouseCenters.set(s.family.id, sx + CARD_W / 2)
      prevRight = sx + CARD_W
      sx += CARD_W + SPOUSE_GAP
    })

    if (gen < opts.descendants && !guard.has(id)) {
      guard.add(id)
      const fams = familiesToShow(id)
      const kids = fams.flatMap((f) => idx.childrenOfFamily(f).map((c) => ({ c, f })))
      let cw = 0
      kids.forEach(({ c }, i) => { cw += downWidth(c.id, gen + 1, guard) + (i ? H_GAP : 0) })
      let cl = left + (w - cw) / 2
      const centersByFam = new Map<ID, number[]>()
      kids.forEach(({ c, f }, i) => {
        const cwi = downWidth(c.id, gen + 1, guard)
        const ccx = placeDown(c.id, gen + 1, cl, `${keyPrefix}k${i}`, guard, 'descendant')
        const l = centersByFam.get(f.id) ?? []
        l.push(ccx)
        centersByFam.set(f.id, l)
        cl += cwi + H_GAP
      })
      fams.forEach((f, fi) => {
        const centers = centersByFam.get(f.id)
        if (!centers?.length) return
        const scx = spouseCenters.get(f.id)
        const firstSpouse = spouseLinks.findIndex((s) => s.spouse) === spouseLinks.findIndex((s) => s.family.id === f.id)
        const origin = scx === undefined
          ? { x: pcx, y: y + CARD_H }
          : firstSpouse
            ? { x: (pcx + scx) / 2, y: y + CARD_H / 2 }
            : { x: scx, y: y + CARD_H }
        edges.push({ key: `${keyPrefix}f${fi}`, d: familyPath(origin, centers, (gen + 1) * ROW) })
      })
      guard.delete(id)
    }
    return pcx
  }

  // ------------------------------------------------------------ Assemblage
  const focusCx = placeDown(focusId, 0, 0, 'root', new Set(), 'focus')
  const parentFam = idx.parentFamily(focusId)

  // frères et sœurs, à gauche de la personne centrale
  const siblingCenters: number[] = []
  if (opts.siblings && parentFam) {
    const sibs = idx.childrenOfFamily(parentFam).filter((p) => p.id !== focusId)
    const focusNode = nodes.find((n) => n.key === 'root')!
    let x = focusNode.x - H_GAP - CARD_W
    for (let i = sibs.length - 1; i >= 0; i--) {
      nodes.push({ key: `sib${i}`, personId: sibs[i].id, x, y: 0, generation: 0, role: 'sibling' })
      siblingCenters.push(x + CARD_W / 2)
      x -= CARD_W + H_GAP
    }
  }

  /**
   * Remplace le trait « parents → enfant » (clé `edgeKey`) par un peigne vers toute la fratrie.
   * L'origine est reprise du trait existant (milieu du couple de parents).
   */
  const attachFratrie = (edgeKey: string, fam: Family | undefined, centers: number[], childTop: number, key: string) => {
    const hasParents = !!(fam?.partner1Id || fam?.partner2Id)
    const pIdx = edges.findIndex((e) => e.key === edgeKey)
    let origin: { x: number; y: number } | undefined
    if (pIdx >= 0 && hasParents) {
      const m = edges[pIdx].d.match(/^M([-\d.]+),([-\d.]+)/)
      if (m) origin = { x: +m[1], y: +m[2] }
      edges.splice(pIdx, 1)
    }
    edges.push({ key, d: familyPath(origin, centers, childTop) })
  }

  placeUp(focusId, 0, focusCx, 'up', new Set())
  if (siblingCenters.length) attachFratrie('upp', parentFam, [focusCx, ...siblingCenters], 0, 'sibs')

  // oncles et tantes (avec conjoints et descendants = cousins) : côté paternel à gauche, maternel à droite
  if (opts.collaterals && opts.ancestors >= 1) {
    const { father, mother } = idx.parents(focusId)
    const sides: [typeof father, 'F' | 'M', -1 | 1][] = [[father, 'F', -1], [mother, 'M', 1]]
    for (const [parent, k, dir] of sides) {
      const parentNode = nodes.find((n) => n.key === `up${k}`)
      const fam = parent ? idx.parentFamily(parent.id) : undefined
      if (!parent || !parentNode || !fam) continue
      const aunts = idx.childrenOfFamily(fam).filter((p) => p.id !== parent.id)
      if (!aunts.length) continue
      // on se place au-delà de tout ce qui occupe déjà les rangées des parents et en dessous
      const low = nodes.filter((n) => n.generation >= -1)
      let cursor = dir < 0
        ? Math.min(...low.map((n) => n.x)) - H_GAP * 2
        : Math.max(...low.map((n) => n.x + CARD_W)) + H_GAP * 2
      const centers: number[] = []
      const ordered = dir < 0 ? [...aunts].reverse() : aunts
      ordered.forEach((a, i) => {
        const w = downWidth(a.id, -1, new Set())
        const left = dir < 0 ? cursor - w : cursor
        centers.push(placeDown(a.id, -1, left, `col${k}${i}`, new Set(), 'collateral'))
        cursor = dir < 0 ? left - H_GAP : left + w + H_GAP
      })
      attachFratrie(`up${k}p`, fam, [parentNode.x + CARD_W / 2, ...centers], parentNode.y, `col${k}`)
    }
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const n of nodes) {
    minX = Math.min(minX, n.x)
    minY = Math.min(minY, n.y)
    maxX = Math.max(maxX, n.x + CARD_W)
    maxY = Math.max(maxY, n.y + CARD_H)
  }
  return { nodes, edges: edges.filter((e) => e.d), bounds: { minX, minY, maxX, maxY } }
}
