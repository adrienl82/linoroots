import type { ID } from '../../db/types'
import { dateRange, parseStoredDate } from '../dates'
import type { TreeIndex } from '../graph'

export type Severity = 'error' | 'warning' | 'info'

export interface Issue {
  /** Clé i18n : issues.<code> */
  code: string
  severity: Severity
  personIds: ID[]
  params?: Record<string, string | number>
}

const YEAR = 372 // unité de dateRange : jours approximatifs (12 × 31)

/** Contrôles de cohérence inspirés du « Consistency Checker » de MyHeritage */
export function checkConsistency(idx: TreeIndex, now = new Date()): Issue[] {
  const issues: Issue[] = []
  const currentYear = now.getFullYear()
  const add = (code: string, severity: Severity, personIds: ID[], params?: Issue['params']) =>
    issues.push({ code, severity, personIds, params })

  // écart minimal/maximal possible entre deux dates (en années)
  const gap = (from?: string, to?: string): { min: number; max: number } | undefined => {
    const a = dateRange(from), b = dateRange(to)
    if (!a || !b) return undefined
    return { min: (b[0] - a[1]) / YEAR, max: (b[1] - a[0]) / YEAR }
  }

  for (const p of idx.persons.values()) {
    const birth = idx.birth(p.id)?.date
    const death = idx.death(p.id)?.date
    const deathEv = idx.firstEvent(p.id, ['DEAT'])
    const burial = idx.firstEvent(p.id, ['BURI', 'CREM'])

    if (!p.givenNames && !p.surname) add('noName', 'warning', [p.id])

    for (const e of idx.events(p.id)) {
      if (e.date && parseStoredDate(e.date)?.mod === 'text') {
        add('unparsedDate', 'info', [p.id], { date: e.date.replace(/^\(|\)$/g, '') })
      }
    }

    const life = gap(birth, death)
    if (life && life.max < 0) add('deathBeforeBirth', 'error', [p.id])
    else if (life && life.min > 120) add('tooOld', 'warning', [p.id], { years: Math.round(life.min) })

    if (deathEv?.date && burial?.date) {
      const g = gap(deathEv.date, burial.date)
      if (g && g.max < 0) add('burialBeforeDeath', 'error', [p.id])
    }

    if (!p.deceased && !death) {
      const r = dateRange(birth)
      if (r && currentYear - r[1] / YEAR > 110) add('probablyDeceased', 'info', [p.id], { year: Math.round(r[1] / YEAR) })
    }

    // événements après le décès (hors inhumation et testament)
    if (death) {
      for (const e of idx.events(p.id)) {
        if (['DEAT', 'BURI', 'CREM', 'WILL', 'EVEN'].includes(e.type) || !e.date) continue
        const g = gap(death, e.date)
        if (g && g.min > 1) add('eventAfterDeath', 'warning', [p.id], { type: e.type })
      }
    }

    // parents
    for (const fam of idx.parentFamilies(p.id)) {
      for (const parentId of [fam.partner1Id, fam.partner2Id]) {
        const parent = idx.person(parentId)
        if (!parent) continue
        const pb = idx.birth(parent.id)?.date
        const g = gap(pb, birth)
        if (g) {
          if (g.max < 0) add('parentBornAfterChild', 'error', [parent.id, p.id])
          else if (g.max < 13) add('parentTooYoung', 'warning', [parent.id, p.id], { years: Math.round(Math.max(0, g.max)) })
          else if (parent.sex === 'F' && g.min > 55) add('motherTooOld', 'warning', [parent.id, p.id], { years: Math.round(g.min) })
          else if (parent.sex !== 'F' && g.min > 80) add('fatherTooOld', 'warning', [parent.id, p.id], { years: Math.round(g.min) })
        }
        const pd = idx.death(parent.id)?.date
        const gd = gap(pd, birth)
        if (gd) {
          if (parent.sex === 'F' && gd.min > 0) add('bornAfterMotherDeath', 'error', [parent.id, p.id])
          else if (parent.sex !== 'F' && gd.min > 1) add('bornAfterFatherDeath', 'error', [parent.id, p.id])
        }
      }
    }
  }

  // unions
  for (const f of idx.families.values()) {
    const marr = idx.firstEvent(f.id, ['MARR'])?.date
    const partners = [f.partner1Id, f.partner2Id].filter((x): x is ID => !!x)
    for (const pid of partners) {
      const pb = idx.birth(pid)?.date
      const pd = idx.death(pid)?.date
      const g = gap(pb, marr)
      if (g && g.max < 0) add('marriageBeforeBirth', 'error', [pid])
      else if (g && g.max < 14) add('marriedTooYoung', 'warning', [pid], { years: Math.round(Math.max(0, g.max)) })
      const gd = gap(pd, marr)
      if (gd && gd.min > 0) add('marriageAfterDeath', 'error', [pid])
    }
    if (partners.length === 2 && partners[0] === partners[1]) add('selfMarriage', 'error', [partners[0]])
    // jumeaux/naissances trop rapprochées dans une même fratrie
    const kids = idx.childrenOfFamily(f)
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const g = gap(idx.birth(kids[i].id)?.date, idx.birth(kids[j].id)?.date)
        if (!g) continue
        // intervalle de l'écart absolu entre les deux naissances
        const lo = g.min >= 0 ? g.min : g.max <= 0 ? -g.max : 0
        const hi = Math.max(Math.abs(g.min), Math.abs(g.max))
        // plus de 2 jours (pas des jumeaux) mais moins de ~8 mois : impossible
        if (lo > 2 / YEAR && hi < 0.66) add('siblingsTooClose', 'warning', [kids[i].id, kids[j].id])
      }
    }
  }

  // boucles généalogiques (une personne est son propre ancêtre)
  for (const id of findAncestryLoops(idx)) add('ancestryLoop', 'error', [id])

  const rank: Record<Severity, number> = { error: 0, warning: 1, info: 2 }
  return issues.sort((a, b) => rank[a.severity] - rank[b.severity])
}

/** DFS itératif sur les liens enfant → parent ; renvoie une personne par boucle détectée */
export function findAncestryLoops(idx: TreeIndex): ID[] {
  const state = new Map<ID, 1 | 2>() // 1 = en cours, 2 = terminé
  const loops: ID[] = []
  for (const start of idx.persons.keys()) {
    if (state.has(start)) continue
    const stack: { id: ID; parents: ID[]; i: number }[] = []
    const push = (id: ID) => {
      state.set(id, 1)
      stack.push({ id, parents: idx.allParents(id).map((p) => p.id), i: 0 })
    }
    push(start)
    while (stack.length) {
      const top = stack[stack.length - 1]
      if (top.i >= top.parents.length) {
        state.set(top.id, 2)
        stack.pop()
        continue
      }
      const next = top.parents[top.i++]
      const s = state.get(next)
      if (s === 1) loops.push(next)
      else if (!s) push(next)
    }
  }
  return loops
}
