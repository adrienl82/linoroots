import Dexie, { type EntityTable } from 'dexie'
import type { Citation, Family, LifeEvent, Media, MediaTag, Person, Place, Source, Tree } from './types'

export type LinorootsDB = Dexie & {
  trees: EntityTable<Tree, 'id'>
  persons: EntityTable<Person, 'id'>
  families: EntityTable<Family, 'id'>
  events: EntityTable<LifeEvent, 'id'>
  places: EntityTable<Place, 'id'>
  sources: EntityTable<Source, 'id'>
  citations: EntityTable<Citation, 'id'>
  media: EntityTable<Media, 'id'>
  mediaTags: EntityTable<MediaTag, 'id'>
  settings: EntityTable<Setting, 'key'>
}

export const db = new Dexie('linoroots') as LinorootsDB

db.version(1).stores({
  trees: 'id, name, updatedAt',
  persons: 'id, treeId, [treeId+surname]',
  families: 'id, treeId, partner1Id, partner2Id, *childIds',
  events: 'id, treeId, ownerId, placeId',
  places: 'id, treeId, [treeId+name]',
  sources: 'id, treeId',
  citations: 'id, treeId, sourceId, targetId',
  media: 'id, treeId',
  mediaTags: 'id, treeId, mediaId, personId',
})

// v2 : identifiants d'origine indexés (réimport sans doublon), réglages (dossier de stockage)
db.version(2).stores({
  trees: 'id, name, updatedAt, sourceKey',
  persons: 'id, treeId, [treeId+surname], [treeId+externalId]',
  families: 'id, treeId, partner1Id, partner2Id, *childIds, [treeId+externalId]',
  sources: 'id, treeId, [treeId+externalId]',
  media: 'id, treeId, [treeId+externalId]',
  settings: 'key',
})

// v3 : versions améliorées des photos
db.version(3).stores({
  media: 'id, treeId, [treeId+externalId], parentMediaId',
})

export interface Setting {
  key: string
  value: unknown
}

export async function getSetting<T>(key: string): Promise<T | undefined> {
  return (await db.settings.get(key))?.value as T | undefined
}

export async function setSetting(key: string, value: unknown) {
  await db.settings.put({ key, value })
}

/** Toutes les tables qui portent un treeId (pour suppression / sauvegarde) */
export const TREE_TABLES = [
  'persons', 'families', 'events', 'places', 'sources', 'citations', 'media', 'mediaTags',
] as const
export type TreeTable = (typeof TREE_TABLES)[number]

/** Demande au navigateur de ne pas purger les données (local-first) */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false
  if (await navigator.storage.persisted()) return true
  return navigator.storage.persist()
}
