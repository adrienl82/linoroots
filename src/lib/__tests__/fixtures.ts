import { DEMO_GEDCOM } from '../demo'
import { gedcomToRecords } from '../gedcom/import'
import { TreeIndex } from '../graph'
import type { Person } from '../../db/types'

export function demoIndex() {
  const { records, report } = gedcomToRecords(DEMO_GEDCOM, 'tree1')
  const idx = new TreeIndex({
    tree: { id: 'tree1', name: 'Démo', createdAt: 0, updatedAt: 0 },
    persons: records.persons, families: records.families, events: records.events, places: records.places,
  })
  /** Trouve une personne par « Prénom Nom » */
  const P = (name: string): Person => {
    const p = records.persons.find((x) => `${x.givenNames} ${x.surname}` === name)
    if (!p) throw new Error(`introuvable : ${name}`)
    return p
  }
  return { idx, records, report, P }
}
