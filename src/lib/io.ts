import type { Table } from 'dexie'
import { db, TREE_TABLES } from '../db/db'
import type { ID, Tree } from '../db/types'
import { createTree } from '../db/repo'
import { newId } from './id'
import { decodeGedcom } from './gedcom/parser'
import { gedcomToRecords, type GedcomMediaRef, type ImportReport } from './gedcom/import'
import { reconcile, type ReconcileStats } from './gedcom/reconcile'
import { grampsToRecords, gunzipIfNeeded, isGrampsXml } from './gramps'
import { exportGedcom, type ExportOptions } from './gedcom/export'

const IMPORT_TABLES = () => [db.trees, db.persons, db.families, db.events, db.places, db.sources, db.citations]

export interface GedcomAnalysis {
  fileName: string
  /** Lit le fichier pour un arbre donné (GEDCOM ou Gramps) */
  parse: (treeId: ID) => ReturnType<typeof gedcomToRecords>
  encoding: string
  report: ImportReport
  media: GedcomMediaRef[]
  /** Arbre déjà importé depuis le même projet (réimport probable) */
  matchingTreeId?: ID
}

const PROBE_TREE = '__probe__'

/** Lit et analyse un GEDCOM sans rien écrire ; repère un arbre existant issu du même projet */
export async function analyzeGedcomFile(file: File): Promise<GedcomAnalysis> {
  const bytes = await file.arrayBuffer()
  const u8 = new Uint8Array(bytes.slice(0, 2))
  let parse: GedcomAnalysis['parse']
  let encoding: string
  // Gramps : XML compressé (gzip) ou XML brut
  const maybeGramps = /.gramps$/i.test(file.name) || (u8[0] === 0x1f && u8[1] === 0x8b)
  const xml = maybeGramps || /.xml$/i.test(file.name) ? await gunzipIfNeeded(bytes) : undefined
  if (xml && isGrampsXml(xml)) {
    parse = (treeId) => grampsToRecords(xml, treeId)
    encoding = 'Gramps XML'
  } else {
    const decoded = decodeGedcom(bytes)
    parse = (treeId) => gedcomToRecords(decoded.text, treeId)
    encoding = decoded.encoding
  }
  const { report, media } = parse(PROBE_TREE)
  let matchingTreeId: ID | undefined
  if (report.sourceKey) matchingTreeId = (await db.trees.where('sourceKey').equals(report.sourceKey).first())?.id
  return { fileName: file.name, parse, encoding, report, media, matchingTreeId }
}

export interface ApplyResult {
  treeId: ID
  report: ImportReport & { encoding: string }
  stats: ReconcileStats
  /** Références médias, avec les identifiants de personnes définitifs */
  media: GedcomMediaRef[]
}

/**
 * Applique un GEDCOM à un arbre : nouvel arbre, ou mise à jour d'un arbre existant
 * (les personnes déjà présentes sont reconnues et mises à jour, pas dupliquées).
 */
export async function applyGedcom(a: GedcomAnalysis, target: { treeId?: ID; newTreeName?: string }): Promise<ApplyResult> {
  const treeId = target.treeId ?? (await createTree(target.newTreeName || a.fileName.replace(/\.ged(com)?$/i, ''))).id
  const { records, media, report } = a.parse(treeId)
  let result!: ReturnType<typeof reconcile>
  await db.transaction('rw', IMPORT_TABLES(), async () => {
    const existing = {
      persons: await db.persons.where('treeId').equals(treeId).toArray(),
      families: await db.families.where('treeId').equals(treeId).toArray(),
      events: await db.events.where('treeId').equals(treeId).toArray(),
      places: await db.places.where('treeId').equals(treeId).toArray(),
      sources: await db.sources.where('treeId').equals(treeId).toArray(),
      citations: await db.citations.where('treeId').equals(treeId).toArray(),
    }
    result = reconcile(existing, records)
    const { put } = result
    await db.places.bulkPut(put.places)
    await db.persons.bulkPut(put.persons)
    await db.families.bulkPut(put.families)
    await db.sources.bulkPut(put.sources)
    await db.events.bulkPut(put.events)
    await db.citations.bulkPut(put.citations)
    const tree = await db.trees.get(treeId)
    const firstId = records.persons[0] ? result.personIds.get(records.persons[0].id) : undefined
    await db.trees.update(treeId, {
      homePersonId: tree?.homePersonId ?? firstId,
      sourceKey: tree?.sourceKey ?? report.sourceKey,
      updatedAt: Date.now(),
    })
  })
  const remapped = media.map((m) => ({ ...m, personIds: m.personIds.map((p) => result.personIds.get(p) ?? p) }))
  return { treeId, report: { ...report, encoding: a.encoding }, stats: result.stats, media: remapped }
}

/** Import en une étape (sans les médias) : utilisé par l'arbre de démonstration */
export async function importGedcomFile(file: File, target: { treeId?: ID; newTreeName?: string }): Promise<ApplyResult> {
  return applyGedcom(await analyzeGedcomFile(file), target)
}

export async function buildGedcom(treeId: ID, opts: ExportOptions = {}): Promise<string> {
  const tree = await db.trees.get(treeId)
  if (!tree) throw new Error('Arbre introuvable')
  const [persons, families, events, places, sources, citations, mediaTags] = await Promise.all([
    db.persons.where('treeId').equals(treeId).toArray(),
    db.families.where('treeId').equals(treeId).toArray(),
    db.events.where('treeId').equals(treeId).toArray(),
    db.places.where('treeId').equals(treeId).toArray(),
    db.sources.where('treeId').equals(treeId).toArray(),
    db.citations.where('treeId').equals(treeId).toArray(),
    db.mediaTags.where('treeId').equals(treeId).toArray(),
  ])
  const media: { id: ID; fileName: string; title?: string; mimeType: string }[] = []
  await db.media.where('treeId').equals(treeId).each((m) => {
    media.push({ id: m.id, fileName: m.fileName, title: m.title, mimeType: m.mimeType })
  })
  return exportGedcom({ tree, persons, families, events, places, sources, citations, media, mediaTags }, opts)
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'arbre'
}

// ---------------------------------------------------------------- Sauvegarde complète (JSON + médias)

const BACKUP_FORMAT = 'linoroots-backup'
const BACKUP_VERSION = 1

async function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(b)
  })
}

async function dataUrlToBlob(u: string): Promise<Blob> {
  return (await fetch(u)).blob()
}

/** Sauvegarde intégrale d'un arbre, médias compris, pour restauration sans perte */
export async function buildBackup(treeId: ID): Promise<Blob> {
  const tree = await db.trees.get(treeId)
  if (!tree) throw new Error('Arbre introuvable')
  const tables: Record<string, unknown[]> = {}
  for (const t of TREE_TABLES) {
    const rows = await db[t].where('treeId').equals(treeId).toArray()
    if (t === 'media') {
      tables[t] = await Promise.all(
        (rows as { blob: Blob; thumb?: Blob }[]).map(async (m) => ({
          ...m,
          blob: await blobToDataUrl(m.blob),
          thumb: m.thumb ? await blobToDataUrl(m.thumb) : undefined,
        })),
      )
    } else if (t === 'mediaTags') {
      tables[t] = await Promise.all(
        (rows as { faceThumb?: Blob }[]).map(async (m) => ({
          ...m,
          faceThumb: m.faceThumb ? await blobToDataUrl(m.faceThumb) : undefined,
        })),
      )
    } else tables[t] = rows
  }
  const json = JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), tree, tables })
  return new Blob([json], { type: 'application/json' })
}

/** Restaure une sauvegarde dans un nouvel arbre (identifiants régénérés, aucun écrasement) */
export async function restoreBackup(file: File): Promise<ID> {
  const data = JSON.parse(await file.text())
  if (data?.format !== BACKUP_FORMAT) throw new Error("Ce fichier n'est pas une sauvegarde Linoroots")
  const idMap = new Map<string, string>()
  const map = (id: string | undefined) => {
    if (!id) return id
    if (!idMap.has(id)) idMap.set(id, newId())
    return idMap.get(id)
  }
  const oldTree = data.tree as Tree
  const treeId = newId()
  // on garde le lien avec le projet d'origine (réimports GEDCOM reconnus), sauf si un autre arbre l'a déjà
  const keyTaken = oldTree.sourceKey ? !!(await db.trees.where('sourceKey').equals(oldTree.sourceKey).first()) : false
  const tree: Tree = { ...oldTree, id: treeId, homePersonId: map(oldTree.homePersonId), sourceKey: keyTaken ? undefined : oldTree.sourceKey, updatedAt: Date.now() }
  const t = data.tables as Record<string, Record<string, unknown>[]>
  const remapRow = (row: Record<string, unknown>, refs: string[]) => {
    const out: Record<string, unknown> = { ...row, id: map(row.id as string), treeId }
    for (const r of refs) if (out[r]) out[r] = map(out[r] as string)
    return out
  }
  const persons = (t.persons ?? []).map((r) => remapRow(r, ['photoId']))
  const families = (t.families ?? []).map((r) => ({
    ...remapRow(r, ['partner1Id', 'partner2Id']),
    childIds: ((r.childIds as string[]) ?? []).map((c) => map(c)),
  }))
  const events = (t.events ?? []).map((r) => remapRow(r, ['ownerId', 'placeId']))
  const places = (t.places ?? []).map((r) => remapRow(r, []))
  const sources = (t.sources ?? []).map((r) => remapRow(r, []))
  const citations = (t.citations ?? []).map((r) => remapRow(r, ['sourceId', 'targetId']))
  const mediaTags = await Promise.all(
    (t.mediaTags ?? []).map(async (r) => ({
      ...remapRow(r, ['mediaId', 'personId']),
      faceThumb: r.faceThumb ? await dataUrlToBlob(r.faceThumb as string) : undefined,
    })),
  )
  const media = await Promise.all(
    (t.media ?? []).map(async (r) => ({
      ...remapRow(r, ['parentMediaId']),
      blob: await dataUrlToBlob(r.blob as string),
      thumb: r.thumb ? await dataUrlToBlob(r.thumb as string) : undefined,
    })),
  )
  await db.transaction('rw', [db.trees, ...TREE_TABLES.map((x) => db[x])], async () => {
    await db.trees.add(tree)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const add = (table: (typeof TREE_TABLES)[number], rows: any[]) => (db[table] as unknown as Table<any, string>).bulkAdd(rows)
    await add('persons', persons)
    await add('families', families)
    await add('events', events)
    await add('places', places)
    await add('sources', sources)
    await add('citations', citations)
    await add('media', media)
    await add('mediaTags', mediaTags)
  })
  return treeId
}
