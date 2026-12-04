import type { ID } from '../../db/types'
import { dateYear, parseStoredDate } from '../dates'
import type { TreeIndex } from '../graph'
import { computeSosa } from './sosa'

/** Ce qui manque sur une fiche (clés i18n : leads.kinds.<kind>) */
export type LeadKind =
  | 'noFather' | 'noMother' | 'noBirthDate' | 'noBirthPlace' | 'approxBirth'
  | 'noDeath' | 'noMarriage' | 'noSource'

export interface Lead {
  personId: ID
  sosa?: number
  kinds: LeadKind[]
  /** plus petit = plus prioritaire */
  priority: number
}

/**
 * Pistes de recherche : fiches incomplètes, les ancêtres directs d'abord (par numéro Sosa),
 * puis les autres personnes.
 */
export function computeLeads(idx: TreeIndex, citedIds: Set<ID>, now = new Date()): Lead[] {
  const root = idx.data.tree.homePersonId
  const sosa = root && idx.persons.has(root) ? computeSosa(idx, root).numbers : new Map<ID, number[]>()
  const year = now.getFullYear()
  const leads: Lead[] = []
  for (const p of idx.persons.values()) {
    const kinds: LeadKind[] = []
    const n = sosa.get(p.id)?.[0]
    const { father, mother } = idx.parents(p.id)
    const birth = idx.birth(p.id)
    const by = dateYear(birth?.date)
    // les parents manquants ne comptent que pour les ancêtres directs
    if (n !== undefined) {
      if (!father) kinds.push('noFather')
      if (!mother) kinds.push('noMother')
    }
    if (!birth?.date) kinds.push('noBirthDate')
    else if (parseStoredDate(birth.date)?.mod !== 'exact') kinds.push('approxBirth')
    if (!birth?.placeId) kinds.push('noBirthPlace')
    const dead = p.deceased || (by !== undefined && year - by > 105)
    if (dead && !idx.death(p.id)?.date) kinds.push('noDeath')
    // un ancêtre (sauf la personne de départ) est forcément parent : son union devrait avoir un mariage
    if (n !== undefined && n > 1) {
      const unions = idx.spouses(p.id)
      if (unions.length && !unions.some((u) => idx.firstEvent(u.family.id, ['MARR']))) kinds.push('noMarriage')
    }
    const events = idx.events(p.id).map((e) => e.id)
    if (!citedIds.has(p.id) && !events.some((e) => citedIds.has(e))) kinds.push('noSource')
    if (!kinds.length) continue
    leads.push({
      personId: p.id, sosa: n, kinds,
      priority: n !== undefined ? n : 1e12 + (by !== undefined ? -by : 0),
    })
  }
  return leads.sort((a, b) => a.priority - b.priority || b.kinds.length - a.kinds.length)
}
