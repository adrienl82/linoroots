import { db, TREE_TABLES } from './db'
import type {
  Citation, EventType, Family, ID, LifeEvent, Media, MediaTag, Person, Place, Sex, Source, Tree,
} from './types'
import { cropRegion, makeThumbnail } from '../lib/image'
import { copyToStorageDirIfAllowed } from '../lib/storageDir'
import { communeByLabel } from '../lib/communes'
import { newId } from '../lib/id'

export { newId }
const now = () => Date.now()

const ALL_TABLES = () => [db.trees, ...TREE_TABLES.map((t) => db[t])]

export async function touchTree(treeId: ID) {
  await db.trees.update(treeId, { updatedAt: now() })
}

// ---------------------------------------------------------------- Arbres

export async function createTree(name: string, description?: string): Promise<Tree> {
  const tree: Tree = { id: newId(), name, description, createdAt: now(), updatedAt: now() }
  await db.trees.add(tree)
  return tree
}

export async function updateTree(id: ID, patch: Partial<Tree>) {
  await db.trees.update(id, { ...patch, updatedAt: now() })
}

export async function deleteTree(treeId: ID) {
  await db.transaction('rw', ALL_TABLES(), async () => {
    for (const t of TREE_TABLES) await db[t].where('treeId').equals(treeId).delete()
    await db.trees.delete(treeId)
  })
}

// ---------------------------------------------------------------- Personnes

export interface PersonInput {
  givenNames: string
  surname: string
  sex: Sex
  deceased?: boolean
  marriedName?: string
  nickname?: string
  notes?: string
  birthDate?: string
  birthPlace?: string
  deathDate?: string
  deathPlace?: string
}

export async function getOrCreatePlace(treeId: ID, name: string | undefined): Promise<ID | undefined> {
  const n = name?.trim()
  if (!n) return undefined
  const existing = await db.places.where('[treeId+name]').equals([treeId, n]).first()
  if (existing) return existing.id
  // commune de France choisie dans les suggestions : coordonnées connues, pas besoin de géocoder
  const commune = communeByLabel(n)
  const place: Place = { id: newId(), treeId, name: n, lat: commune?.lat, lng: commune?.lng }
  await db.places.add(place)
  return place.id
}

/** Crée/met à jour (ou supprime si vide) l'événement unique d'un type donné */
async function upsertSingleEvent(
  treeId: ID, ownerId: ID, type: EventType, date: string | undefined, placeName: string | undefined,
) {
  const existing = (await db.events.where('ownerId').equals(ownerId).toArray()).find((e) => e.type === type)
  const placeId = await getOrCreatePlace(treeId, placeName)
  if (!date && !placeId) {
    if (existing && !existing.description && !existing.notes) await db.events.delete(existing.id)
    else if (existing) await db.events.update(existing.id, { date: undefined, placeId: undefined, updatedAt: now() })
    return
  }
  if (existing) {
    await db.events.update(existing.id, { date, placeId, updatedAt: now() })
  } else {
    await db.events.add({
      id: newId(), treeId, ownerType: 'person', ownerId, type, date, placeId, createdAt: now(), updatedAt: now(),
    })
  }
}

const personTables = () => [db.persons, db.events, db.places, db.trees]

export async function createPerson(treeId: ID, input: PersonInput): Promise<Person> {
  const person: Person = {
    id: newId(), treeId,
    givenNames: input.givenNames.trim(),
    surname: input.surname.trim(),
    sex: input.sex,
    deceased: input.deceased ?? !!(input.deathDate || input.deathPlace),
    marriedName: input.marriedName?.trim() || undefined,
    nickname: input.nickname?.trim() || undefined,
    notes: input.notes,
    createdAt: now(), updatedAt: now(),
  }
  await db.transaction('rw', personTables(), async () => {
    await db.persons.add(person)
    await upsertSingleEvent(treeId, person.id, 'BIRT', input.birthDate, input.birthPlace)
    await upsertSingleEvent(treeId, person.id, 'DEAT', input.deathDate, input.deathPlace)
    const tree = await db.trees.get(treeId)
    if (tree && !tree.homePersonId) await db.trees.update(treeId, { homePersonId: person.id })
    await touchTree(treeId)
  })
  return person
}

export async function updatePerson(person: Person, input: PersonInput) {
  await db.transaction('rw', personTables(), async () => {
    await db.persons.update(person.id, {
      givenNames: input.givenNames.trim(),
      surname: input.surname.trim(),
      sex: input.sex,
      deceased: input.deceased ?? person.deceased,
      marriedName: input.marriedName?.trim() || undefined,
      nickname: input.nickname?.trim() || undefined,
      notes: input.notes,
      updatedAt: now(),
    })
    await upsertSingleEvent(person.treeId, person.id, 'BIRT', input.birthDate, input.birthPlace)
    await upsertSingleEvent(person.treeId, person.id, 'DEAT', input.deathDate, input.deathPlace)
    await touchTree(person.treeId)
  })
}

export async function patchPerson(id: ID, patch: Partial<Person>) {
  await db.persons.update(id, { ...patch, updatedAt: now() })
}

export async function deletePerson(person: Person) {
  await db.transaction('rw', [db.persons, db.families, db.events, db.citations, db.mediaTags, db.trees], async () => {
    const fams = await familiesOf(person.id)
    for (const f of fams) {
      const patch: Partial<Family> = {
        partner1Id: f.partner1Id === person.id ? undefined : f.partner1Id,
        partner2Id: f.partner2Id === person.id ? undefined : f.partner2Id,
        childIds: f.childIds.filter((c) => c !== person.id),
      }
      if (isEmptyFamily(patch.partner1Id, patch.partner2Id, patch.childIds!)) {
        await deleteFamilyRecords(f.id)
      } else {
        await db.families.update(f.id, { ...patch, updatedAt: now() })
      }
    }
    const evs = await db.events.where('ownerId').equals(person.id).toArray()
    await db.citations.where('targetId').anyOf([person.id, ...evs.map((e) => e.id)]).delete()
    await db.events.where('ownerId').equals(person.id).delete()
    await db.mediaTags.where('personId').equals(person.id).delete()
    await db.persons.delete(person.id)
    const tree = await db.trees.get(person.treeId)
    if (tree?.homePersonId === person.id) {
      const other = await db.persons.where('treeId').equals(person.treeId).first()
      await db.trees.update(person.treeId, { homePersonId: other?.id })
    }
    await touchTree(person.treeId)
  })
}

/** Une famille ne porte plus aucun lien : un seul membre au plus */
function isEmptyFamily(p1: ID | undefined, p2: ID | undefined, childIds: ID[]): boolean {
  const partners = (p1 ? 1 : 0) + (p2 ? 1 : 0)
  return partners + childIds.length <= 1
}

async function deleteFamilyRecords(familyId: ID) {
  const evs = await db.events.where('ownerId').equals(familyId).toArray()
  await db.citations.where('targetId').anyOf([familyId, ...evs.map((e) => e.id)]).delete()
  await db.events.where('ownerId').equals(familyId).delete()
  await db.families.delete(familyId)
}

async function familiesOf(personId: ID): Promise<Family[]> {
  const [a, b, c] = await Promise.all([
    db.families.where('partner1Id').equals(personId).toArray(),
    db.families.where('partner2Id').equals(personId).toArray(),
    db.families.where('childIds').equals(personId).toArray(),
  ])
  const m = new Map<ID, Family>()
  for (const f of [...a, ...b, ...c]) m.set(f.id, f)
  return [...m.values()]
}

// ---------------------------------------------------------------- Liens familiaux

function newFamily(treeId: ID, p: Partial<Family>): Family {
  return {
    id: newId(), treeId, childIds: [], relType: 'married', createdAt: now(), updatedAt: now(), ...p,
  }
}

/** Place la personne dans le bon emplacement (partner1 = homme par convention) */
function partnerSlots(a: Person | undefined, b: Person | undefined): Pick<Family, 'partner1Id' | 'partner2Id'> {
  if (a?.sex === 'F' && b?.sex !== 'F') return { partner1Id: b?.id, partner2Id: a.id }
  return { partner1Id: a?.id, partner2Id: b?.id }
}

export type RelativeKind = 'father' | 'mother' | 'parent' | 'spouse' | 'child' | 'sibling'

/** Pour un enfant : créer une nouvelle union (autre parent inconnu) plutôt que réutiliser une existante */
export const NEW_UNION = '__new_union__'

/**
 * Ajoute un proche à une personne existante (logique « + Ajouter » de l'arbre).
 * `familyId` permet de choisir l'union pour un enfant.
 */
export async function addRelative(
  anchor: Person, kind: RelativeKind, input: PersonInput, familyId?: ID,
): Promise<Person> {
  const created = await createPerson(anchor.treeId, input)
  await linkRelative(anchor, kind, created, familyId)
  return created
}

/** Relie deux personnes existantes */
export async function linkRelative(anchor: Person, kind: RelativeKind, other: Person, familyId?: ID) {
  const treeId = anchor.treeId
  await db.transaction('rw', [db.families, db.persons, db.trees], async () => {
    switch (kind) {
      case 'father': case 'mother': case 'parent': {
        const fam = (await db.families.where('childIds').equals(anchor.id).toArray())[0]
        if (fam && (!fam.partner1Id || !fam.partner2Id)) {
          const existingId = fam.partner1Id ?? fam.partner2Id
          const existing = existingId ? await db.persons.get(existingId) : undefined
          const slots = existing ? partnerSlots(existing, other) : partnerSlots(other, undefined)
          await db.families.update(fam.id, { ...slots, updatedAt: now() })
          break
        }
        // pas de famille d'origine (ou déjà deux parents) : on crée une nouvelle famille
        await db.families.add(newFamily(treeId, { ...partnerSlots(other, undefined), childIds: [anchor.id] }))
        break
      }
      case 'spouse': {
        // réutilise une union où la personne est seule (enfants sans second parent)
        const fams = [
          ...(await db.families.where('partner1Id').equals(anchor.id).toArray()),
          ...(await db.families.where('partner2Id').equals(anchor.id).toArray()),
        ]
        const single = fams.find((f) => !f.partner1Id || !f.partner2Id)
        if (single) await db.families.update(single.id, { ...partnerSlots(anchor, other), updatedAt: now() })
        else await db.families.add(newFamily(treeId, partnerSlots(anchor, other)))
        break
      }
      case 'child': {
        let fam = familyId && familyId !== NEW_UNION ? await db.families.get(familyId) : undefined
        if (!fam && familyId !== NEW_UNION) {
          const fams = [
            ...(await db.families.where('partner1Id').equals(anchor.id).toArray()),
            ...(await db.families.where('partner2Id').equals(anchor.id).toArray()),
          ]
          fam = fams.length === 1 ? fams[0] : fams.find((f) => !f.partner1Id || !f.partner2Id)
        }
        if (fam) {
          if (!fam.childIds.includes(other.id)) {
            await db.families.update(fam.id, { childIds: [...fam.childIds, other.id], updatedAt: now() })
          }
        } else {
          await db.families.add(newFamily(treeId, { ...partnerSlots(anchor, undefined), childIds: [other.id] }))
        }
        break
      }
      case 'sibling': {
        const fam = (await db.families.where('childIds').equals(anchor.id).toArray())[0]
        if (fam) await db.families.update(fam.id, { childIds: [...fam.childIds, other.id], updatedAt: now() })
        else await db.families.add(newFamily(treeId, { childIds: [anchor.id, other.id], relType: 'unknown' }))
        break
      }
    }
    await touchTree(treeId)
  })
}

export async function updateFamily(id: ID, patch: Partial<Family>) {
  const f = await db.families.get(id)
  await db.families.update(id, { ...patch, updatedAt: now() })
  if (f) await touchTree(f.treeId)
}

export async function removeChildFromFamily(familyId: ID, childId: ID) {
  const f = await db.families.get(familyId)
  if (!f) return
  await updateFamily(familyId, { childIds: f.childIds.filter((c) => c !== childId) })
}

/** Détache un conjoint d'une union (la famille est supprimée si elle devient vide) */
export async function removePartnerFromFamily(familyId: ID, personId: ID) {
  await db.transaction('rw', [db.families, db.events, db.citations, db.trees], async () => {
    const f = await db.families.get(familyId)
    if (!f) return
    const p1 = f.partner1Id === personId ? undefined : f.partner1Id
    const p2 = f.partner2Id === personId ? undefined : f.partner2Id
    if (isEmptyFamily(p1, p2, f.childIds)) await deleteFamilyRecords(f.id)
    else await db.families.update(f.id, { partner1Id: p1, partner2Id: p2, updatedAt: now() })
    await touchTree(f.treeId)
  })
}

export async function reorderChildren(familyId: ID, childIds: ID[]) {
  await updateFamily(familyId, { childIds })
}

// ---------------------------------------------------------------- Événements

export interface EventInput {
  type: EventType
  customType?: string
  date?: string
  placeName?: string
  description?: string
  notes?: string
}

export async function saveEvent(
  treeId: ID, ownerType: LifeEvent['ownerType'], ownerId: ID, input: EventInput, existingId?: ID,
): Promise<ID> {
  const placeId = await getOrCreatePlace(treeId, input.placeName)
  const fields = {
    type: input.type,
    customType: input.type === 'EVEN' ? input.customType?.trim() || undefined : undefined,
    date: input.date || undefined,
    placeId,
    description: input.description?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    updatedAt: now(),
  }
  let id = existingId
  if (existingId) await db.events.update(existingId, fields)
  else {
    id = newId()
    await db.events.add({ id, treeId, ownerType, ownerId, createdAt: now(), ...fields })
  }
  if (ownerType === 'person' && (input.type === 'DEAT' || input.type === 'BURI' || input.type === 'CREM')) {
    await db.persons.update(ownerId, { deceased: true })
  }
  await touchTree(treeId)
  return id!
}

export async function deleteEvent(ev: LifeEvent) {
  await db.transaction('rw', [db.events, db.citations, db.trees], async () => {
    await db.citations.where('targetId').equals(ev.id).delete()
    await db.events.delete(ev.id)
    await touchTree(ev.treeId)
  })
}

// ---------------------------------------------------------------- Lieux

export async function updatePlace(id: ID, patch: Partial<Place>) {
  await db.places.update(id, patch)
}

// ---------------------------------------------------------------- Sources & citations

export async function saveSource(treeId: ID, input: Omit<Source, 'id' | 'treeId' | 'createdAt' | 'updatedAt'>, id?: ID): Promise<ID> {
  if (id) {
    await db.sources.update(id, { ...input, updatedAt: now() })
    return id
  }
  const s: Source = { ...input, id: newId(), treeId, createdAt: now(), updatedAt: now() }
  await db.sources.add(s)
  return s.id
}

export async function deleteSource(id: ID) {
  await db.transaction('rw', [db.sources, db.citations], async () => {
    await db.citations.where('sourceId').equals(id).delete()
    await db.sources.delete(id)
  })
}

export async function saveCitation(c: Omit<Citation, 'id'>, id?: ID): Promise<ID> {
  if (id) {
    await db.citations.update(id, c)
    return id
  }
  const nid = newId()
  await db.citations.add({ ...c, id: nid })
  return nid
}

export async function deleteCitation(id: ID) {
  await db.citations.delete(id)
}

// ---------------------------------------------------------------- Médias

export async function addMediaFiles(treeId: ID, files: File[], tagPersonId?: ID): Promise<ID[]> {
  const ids: ID[] = []
  for (const file of files) {
    const isImage = file.type.startsWith('image/')
    const thumbInfo = isImage ? await makeThumbnail(file).catch(() => undefined) : undefined
    const m: Media = {
      id: newId(), treeId, blob: file, thumb: thumbInfo?.thumb,
      mimeType: file.type || 'application/octet-stream',
      fileName: file.name, title: file.name.replace(/\.[^.]+$/, ''),
      width: thumbInfo?.width, height: thumbInfo?.height,
      createdAt: now(),
    }
    await db.media.add(m)
    ids.push(m.id)
    if (tagPersonId) await tagPerson(treeId, m.id, tagPersonId)
    // copie dans le dossier de stockage s'il est configuré et autorisé
    const tree = await db.trees.get(treeId)
    const localPath = tree ? await copyToStorageDirIfAllowed(tree.name, `${m.id.slice(0, 8)} - ${file.name}`, file) : undefined
    if (localPath) await db.media.update(m.id, { localPath })
  }
  await touchTree(treeId)
  return ids
}

export async function updateMedia(id: ID, patch: Partial<Media>) {
  await db.media.update(id, patch)
}

/** Supprime un média et ses versions améliorées ; une photo de profil supprimée revient à l'originale */
export async function deleteMedia(id: ID) {
  await db.transaction('rw', [db.media, db.mediaTags, db.persons], async () => {
    const m = await db.media.get(id)
    const versions = await db.media.where('parentMediaId').equals(id).primaryKeys()
    const ids = [id, ...versions]
    await db.mediaTags.where('mediaId').anyOf(ids).delete()
    const users = await db.persons.filter((p) => !!p.photoId && ids.includes(p.photoId)).toArray()
    for (const p of users) {
      // version supprimée utilisée en profil : on revient à la photo d'origine
      const fallback = p.photoId === id && m?.parentMediaId ? m.parentMediaId : undefined
      await db.persons.update(p.id, { photoId: fallback })
    }
    await db.media.bulkDelete(ids)
  })
}

/**
 * Enregistre une version améliorée d'une photo : liée à l'originale, avec les mêmes
 * personnes identifiées (visages recadrés depuis la nouvelle image).
 */
export async function saveMediaVersion(originalId: ID, blob: Blob, edit: string, opts: { geometryChanged: boolean }): Promise<ID> {
  const original = await db.media.get(originalId)
  if (!original) throw new Error('Photo introuvable')
  const rootId = original.parentMediaId ?? original.id
  const th = await makeThumbnail(blob)
  const base = original.fileName.replace(/\.[^.]+$/, '')
  const ext = blob.type === 'image/png' ? 'png' : 'jpg'
  const m: Media = {
    id: newId(), treeId: original.treeId, blob, thumb: th.thumb, mimeType: blob.type || 'image/jpeg',
    fileName: `${base} (améliorée ${new Date().toISOString().slice(0, 10)}).${ext}`,
    title: original.title, date: original.date, description: original.description,
    width: th.width, height: th.height, parentMediaId: rootId, edit, sameFraming: !opts.geometryChanged, createdAt: now(),
  }
  await db.media.add(m)
  // les zones de visage sont en fractions : valables tant que la version n'est ni recadrée ni tournée
  const keepRegions = !opts.geometryChanged
  for (const t of await db.mediaTags.where('mediaId').equals(rootId).toArray()) {
    const region = keepRegions ? t.region : undefined
    const faceThumb = region ? await cropRegion(blob, region).catch(() => undefined) : undefined
    await db.mediaTags.add({ id: newId(), treeId: t.treeId, mediaId: m.id, personId: t.personId, region, faceThumb })
  }
  const tree = await db.trees.get(m.treeId)
  const localPath = tree ? await copyToStorageDirIfAllowed(tree.name, m.fileName, blob) : undefined
  if (localPath) await db.media.update(m.id, { localPath })
  await touchTree(m.treeId)
  return m.id
}

export async function tagPerson(treeId: ID, mediaId: ID, personId: ID, region?: MediaTag['region']): Promise<ID> {
  // visage recadré pour l'avatar
  const media = region ? await db.media.get(mediaId) : undefined
  const faceThumb = media && region ? await cropRegion(media.blob, region).catch(() => undefined) : undefined
  const t: MediaTag = { id: newId(), treeId, mediaId, personId, region, faceThumb }
  await db.mediaTags.add(t)
  // la personne est aussi identifiée sur les versions améliorées de la photo
  for (const v of await db.media.where('parentMediaId').equals(mediaId).toArray()) {
    const r = v.sameFraming ? region : undefined
    const ft = r ? await cropRegion(v.blob, r).catch(() => undefined) : undefined
    await db.mediaTags.add({ id: newId(), treeId, mediaId: v.id, personId, region: r, faceThumb: ft })
  }
  // première photo identifiée = photo de profil si aucune
  const p = await db.persons.get(personId)
  if (p && !p.photoId) await db.persons.update(personId, { photoId: mediaId })
  return t.id
}

export async function untag(tagId: ID) {
  const t = await db.mediaTags.get(tagId)
  if (!t) return
  // retirer sur l'originale retire aussi sur ses versions
  const versions = await db.media.where('parentMediaId').equals(t.mediaId).primaryKeys()
  await db.mediaTags.where('mediaId').anyOf([t.mediaId, ...versions]).filter((x) => x.personId === t.personId).delete()
}

/**
 * Fusionne des lieux : les événements des lieux supprimés pointent vers `keepId`,
 * qui récupère des coordonnées s'il n'en a pas, et peut être renommé.
 */
export async function mergePlaces(keepId: ID, removeIds: ID[], newName?: string) {
  await db.transaction('rw', [db.places, db.events, db.trees], async () => {
    const keep = await db.places.get(keepId)
    if (!keep) return
    const others = (await db.places.bulkGet(removeIds)).filter((p): p is Place => !!p && p.id !== keepId)
    const withCoords = others.find((p) => p.lat !== undefined && p.lng !== undefined)
    await db.events.where('placeId').anyOf(others.map((p) => p.id)).modify({ placeId: keepId, updatedAt: now() })
    await db.places.update(keepId, {
      name: newName?.trim() || keep.name,
      lat: keep.lat ?? withCoords?.lat,
      lng: keep.lng ?? withCoords?.lng,
    })
    await db.places.bulkDelete(others.map((p) => p.id))
    await touchTree(keep.treeId)
  })
}

/** Supprime les lieux qui ne servent à aucun événement ; renvoie leur nombre */
export async function deleteUnusedPlaces(treeId: ID): Promise<number> {
  return db.transaction('rw', [db.places, db.events], async () => {
    const used = new Set((await db.events.where('treeId').equals(treeId).toArray()).map((e) => e.placeId).filter(Boolean))
    const unused = (await db.places.where('treeId').equals(treeId).toArray()).filter((p) => !used.has(p.id)).map((p) => p.id)
    await db.places.bulkDelete(unused)
    return unused.length
  })
}
