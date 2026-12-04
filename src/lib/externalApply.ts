import { db } from '../db/db'
import { saveCitation, saveEvent, saveSource } from '../db/repo'
import type { EventType, ID } from '../db/types'
import type { ExternalRecord } from './externalSearch'
import type { TreeIndex } from './graph'

const SOURCES: Record<ExternalRecord['provider'], { title: string; repository: string; url: string }> = {
  matchid: { title: 'Fichier des personnes décédées (INSEE), via matchID', repository: 'INSEE', url: 'https://deces.matchid.io' },
  wikitree: { title: 'WikiTree, arbre généalogique collaboratif', repository: 'WikiTree', url: 'https://www.wikitree.com' },
}

/** Ajoute le résultat comme citation sur la personne (source créée une seule fois par site) */
export async function citeRecord(treeId: ID, personId: ID, r: ExternalRecord, page: string): Promise<'added' | 'exists'> {
  const def = SOURCES[r.provider]
  const existing = await db.sources.where('treeId').equals(treeId).filter((s) => s.title === def.title).first()
  const sourceId = existing?.id ?? (await saveSource(treeId, { title: def.title, repository: def.repository, url: def.url }))
  const cites = await db.citations.where('targetId').equals(personId).toArray()
  if (cites.some((c) => c.sourceId === sourceId && c.notes?.includes(r.url))) return 'exists'
  await saveCitation({ treeId, sourceId, targetType: 'person', targetId: personId, page, quality: r.provider === 'matchid' ? 2 : 1, notes: r.url })
  return 'added'
}

export interface ProposedChange {
  type: EventType
  field: 'date' | 'place'
  value: string
}

/** Ce que le résultat apporterait à la fiche, sans rien écraser (seulement les dates et lieux manquants) */
export function proposeChanges(idx: TreeIndex, personId: ID, r: ExternalRecord): ProposedChange[] {
  const out: ProposedChange[] = []
  const check = (type: 'BIRT' | 'DEAT', data: ExternalRecord['birth']) => {
    const ev = idx.firstEvent(personId, [type])
    if (data.date && !ev?.date) out.push({ type, field: 'date', value: data.date })
    if (data.place && !ev?.placeId) out.push({ type, field: 'place', value: data.place })
  }
  check('BIRT', r.birth)
  check('DEAT', r.death)
  return out
}

export async function applyChanges(idx: TreeIndex, personId: ID, changes: ProposedChange[]) {
  const treeId = idx.data.tree.id
  for (const type of ['BIRT', 'DEAT'] as const) {
    const mine = changes.filter((c) => c.type === type)
    if (!mine.length) continue
    const ev = idx.firstEvent(personId, [type])
    await saveEvent(treeId, 'person', personId, {
      type,
      date: mine.find((c) => c.field === 'date')?.value ?? ev?.date,
      placeName: mine.find((c) => c.field === 'place')?.value ?? idx.placeName(ev?.placeId),
      description: ev?.description,
      notes: ev?.notes,
    }, ev?.id)
  }
}
