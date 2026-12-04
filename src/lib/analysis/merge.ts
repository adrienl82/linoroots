import { db } from '../../db/db'
import type { Family, ID, LifeEvent, Person } from '../../db/types'

const SINGLE_EVENTS = new Set(['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM'])

/**
 * Fusionne `removeId` dans `keepId` : relations, événements, sources et photos sont transférés,
 * les champs vides de la personne conservée sont complétés.
 */
export async function mergePersons(keepId: ID, removeId: ID): Promise<void> {
  if (keepId === removeId) return
  await db.transaction('rw', [db.persons, db.families, db.events, db.citations, db.mediaTags, db.trees], async () => {
    const keep = await db.persons.get(keepId)
    const remove = await db.persons.get(removeId)
    if (!keep || !remove) throw new Error('Personne introuvable')
    const now = Date.now()

    // 1. champs de la fiche
    const patch: Partial<Person> = { updatedAt: now }
    if (!keep.givenNames && remove.givenNames) patch.givenNames = remove.givenNames
    if (!keep.surname && remove.surname) patch.surname = remove.surname
    if (keep.sex === 'U' && remove.sex !== 'U') patch.sex = remove.sex
    if (!keep.marriedName && remove.marriedName) patch.marriedName = remove.marriedName
    if (!keep.nickname && remove.nickname) patch.nickname = remove.nickname
    if (!keep.photoId && remove.photoId) patch.photoId = remove.photoId
    if (remove.deceased) patch.deceased = true
    if (remove.notes) patch.notes = keep.notes ? `${keep.notes}\n\n${remove.notes}` : remove.notes
    await db.persons.update(keepId, patch)

    // 2. familles
    const fams = new Map<ID, Family>()
    for (const f of [
      ...(await db.families.where('partner1Id').equals(removeId).toArray()),
      ...(await db.families.where('partner2Id').equals(removeId).toArray()),
      ...(await db.families.where('childIds').equals(removeId).toArray()),
    ]) fams.set(f.id, f)
    for (const f of fams.values()) {
      const p1 = f.partner1Id === removeId ? keepId : f.partner1Id
      let p2 = f.partner2Id === removeId ? keepId : f.partner2Id
      if (p1 && p1 === p2) p2 = undefined
      const childIds = [...new Set(f.childIds.map((c) => (c === removeId ? keepId : c)))]
      await db.families.update(f.id, { partner1Id: p1, partner2Id: p2, childIds, updatedAt: now })
    }
    await dedupeFamilies(keepId)

    // 3. événements
    const keepEvents = await db.events.where('ownerId').equals(keepId).toArray()
    const removeEvents = await db.events.where('ownerId').equals(removeId).toArray()
    for (const e of removeEvents) {
      const twin = SINGLE_EVENTS.has(e.type) ? keepEvents.find((k) => k.type === e.type) : undefined
      if (twin) {
        await mergeEventInto(twin, e)
      } else {
        await db.events.update(e.id, { ownerId: keepId, updatedAt: now })
      }
    }

    // 4. citations & photos
    await db.citations.where('targetId').equals(removeId).modify({ targetId: keepId })
    const keepTags = await db.mediaTags.where('personId').equals(keepId).toArray()
    for (const t of await db.mediaTags.where('personId').equals(removeId).toArray()) {
      if (keepTags.some((k) => k.mediaId === t.mediaId)) await db.mediaTags.delete(t.id)
      else await db.mediaTags.update(t.id, { personId: keepId })
    }

    const tree = await db.trees.get(keep.treeId)
    if (tree?.homePersonId === removeId) await db.trees.update(tree.id, { homePersonId: keepId })
    await db.persons.delete(removeId)
    await db.trees.update(keep.treeId, { updatedAt: now })
  })
}

async function mergeEventInto(target: LifeEvent, src: LifeEvent) {
  await db.events.update(target.id, {
    date: target.date ?? src.date,
    placeId: target.placeId ?? src.placeId,
    description: target.description ?? src.description,
    notes: [target.notes, src.notes].filter(Boolean).join('\n\n') || undefined,
    updatedAt: Date.now(),
  })
  await db.citations.where('targetId').equals(src.id).modify({ targetId: target.id })
  await db.events.delete(src.id)
}

/** Après fusion, deux familles peuvent réunir le même couple : on les combine */
async function dedupeFamilies(personId: ID) {
  const fams = [
    ...(await db.families.where('partner1Id').equals(personId).toArray()),
    ...(await db.families.where('partner2Id').equals(personId).toArray()),
  ]
  const byCouple = new Map<string, Family>()
  for (const f of fams) {
    if (!f.partner1Id || !f.partner2Id) continue
    const key = [f.partner1Id, f.partner2Id].sort().join('|')
    const first = byCouple.get(key)
    if (!first) {
      byCouple.set(key, f)
      continue
    }
    const childIds = [...new Set([...first.childIds, ...f.childIds])]
    await db.families.update(first.id, { childIds })
    first.childIds = childIds
    const firstEvents = await db.events.where('ownerId').equals(first.id).toArray()
    for (const e of await db.events.where('ownerId').equals(f.id).toArray()) {
      const twin = firstEvents.find((x) => x.type === e.type && e.type !== 'EVEN')
      if (twin) await mergeEventInto(twin, e)
      else await db.events.update(e.id, { ownerId: first.id })
    }
    await db.citations.where('targetId').equals(f.id).modify({ targetId: first.id })
    await db.families.delete(f.id)
  }
  // une personne enfant deux fois de la même paire de parents
  const asChild = await db.families.where('childIds').equals(personId).toArray()
  const parentKeys = new Map<string, Family>()
  for (const f of asChild) {
    const key = [f.partner1Id ?? '', f.partner2Id ?? ''].sort().join('|')
    const first = parentKeys.get(key)
    if (!first) {
      parentKeys.set(key, f)
      continue
    }
    await db.families.update(f.id, { childIds: f.childIds.filter((c) => c !== personId) })
  }
}
