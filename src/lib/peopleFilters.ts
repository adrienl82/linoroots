import type { Person } from '../db/types'
import { computeSosa, sosaSide } from './analysis/sosa'
import { normalizeText, type TreeIndex } from './graph'

export interface AdvancedFilters {
  bornFrom: string
  bornTo: string
  /** texte cherché dans les lieux des événements de la personne */
  place: string
  status: '' | 'living' | 'deceased'
  /** branche relative à la personne de départ */
  branch: '' | 'ancestors' | 'paternal' | 'maternal' | 'descendants'
  noParents: boolean
  withPhoto: boolean
}

export const EMPTY_FILTERS: AdvancedFilters = {
  bornFrom: '', bornTo: '', place: '', status: '', branch: '', noParents: false, withPhoto: false,
}

export function applyAdvancedFilters(idx: TreeIndex, list: Person[], f: AdvancedFilters): Person[] {
  const from = /^\d{3,4}$/.test(f.bornFrom.trim()) ? +f.bornFrom : undefined
  const to = /^\d{3,4}$/.test(f.bornTo.trim()) ? +f.bornTo : undefined
  const place = normalizeText(f.place)
  const root = idx.data.tree.homePersonId
  let branchIds: Set<string> | undefined
  if (f.branch && root && idx.persons.has(root)) {
    if (f.branch === 'descendants') branchIds = idx.descendants(root)
    else {
      branchIds = new Set()
      for (const [id, nums] of computeSosa(idx, root).numbers) {
        if (nums.some((n) => n > 1 && (f.branch === 'ancestors' || sosaSide(n) === f.branch))) branchIds.add(id)
      }
    }
  }
  return list.filter((p) => {
    if (from !== undefined || to !== undefined) {
      const y = idx.birthYear(p.id)
      if (y === undefined || (from !== undefined && y < from) || (to !== undefined && y > to)) return false
    }
    if (place && !idx.events(p.id).some((e) => normalizeText(idx.placeName(e.placeId)).includes(place))) return false
    if (f.status === 'living' && p.deceased) return false
    if (f.status === 'deceased' && !p.deceased) return false
    if (branchIds && !branchIds.has(p.id)) return false
    if (f.noParents && idx.allParents(p.id).length > 0) return false
    if (f.withPhoto && !p.photoId) return false
    return true
  })
}
