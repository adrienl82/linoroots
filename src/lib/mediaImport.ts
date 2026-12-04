import { db } from '../db/db'
import type { ID, Media, MediaTag } from '../db/types'
import { newId } from './id'
import { cropRegion, makeThumbnail } from './image'
import type { GedcomMediaRef } from './gedcom/import'
import { writeToStorageDir } from './storageDir'

export interface MediaImportProgress {
  done: number
  total: number
  failed: number
  current?: string
}

export interface MediaImportResult {
  downloaded: number
  reused: number
  failed: number
  tagged: number
  written: number
  errors: string[]
}

interface PhotoJob {
  key: string
  ref: GedcomMediaRef
  /** personne → zone du visage (pixels) */
  people: Map<ID, GedcomMediaRef['position']>
}

const isWeb = (f: string) => /^https?:\/\//i.test(f)

/**
 * Regroupe les références : une photo d'origine par clé ; les recadrages MyHeritage (_CUTOUT)
 * ne sont pas téléchargés quand la photo d'origine est présente (le visage est recadré localement
 * à partir de _POSITION). Renvoie aussi la photo principale de chaque personne.
 */
export function planMediaJobs(refs: GedcomMediaRef[]): { jobs: PhotoJob[]; primary: Map<ID, string>; skippedLocal: number } {
  const web = refs.filter((r) => isWeb(r.file))
  const originals = new Set(web.filter((r) => !r.cutout).map((r) => r.key))
  const jobs = new Map<string, PhotoJob>()
  const primary = new Map<ID, string>()
  for (const r of web) {
    const useParent = r.cutout && r.parentKey && originals.has(r.parentKey)
    const key = useParent ? r.parentKey! : r.key
    if (r.primary) for (const p of r.personIds) if (!primary.has(p)) primary.set(p, key)
    if (useParent) continue
    const job = jobs.get(key) ?? { key, ref: r, people: new Map() }
    for (const p of r.personIds) if (!job.people.get(p)) job.people.set(p, r.position)
    jobs.set(key, job)
  }
  return { jobs: [...jobs.values()], primary, skippedLocal: refs.length - web.length }
}

function extensionOf(ref: GedcomMediaRef, mime: string): string {
  const f = ref.form?.toLowerCase().replace(/^\./, '')
  if (f && /^[a-z0-9]{2,5}$/.test(f)) return f
  const m = ref.file.split('?')[0].match(/\.([a-z0-9]{2,5})$/i)
  if (m) return m[1].toLowerCase()
  return mime.split('/')[1]?.replace('jpeg', 'jpg') ?? 'bin'
}

function fileNameFor(ref: GedcomMediaRef, key: string, mime: string): string {
  const id = key.replace(/^MH:/, '').replace(/[^A-Za-z0-9_-]+/g, '').slice(0, 40)
  const title = ref.title?.trim()
  return `${id || 'media'}${title ? ' - ' + title : ''}.${extensionOf(ref, mime)}`
}

/** Convertit _POSITION (pixels x1 y1 x2 y2) en fractions 0–1 */
function toRegion(pos: GedcomMediaRef['position'], w?: number, h?: number): MediaTag['region'] {
  if (!pos || !w || !h) return undefined
  const [x1, y1, x2, y2] = pos
  const x = Math.max(0, Math.min(x1, x2) / w), y = Math.max(0, Math.min(y1, y2) / h)
  const rw = Math.min(1 - x, Math.abs(x2 - x1) / w), rh = Math.min(1 - y, Math.abs(y2 - y1) / h)
  if (rw <= 0.01 || rh <= 0.01) return undefined
  // une zone couvrant toute la photo n'apporte rien
  if (rw > 0.98 && rh > 0.98) return undefined
  return { x, y, w: rw, h: rh }
}

/** Copie dans le dossier de stockage les médias de l'arbre qui n'y sont pas encore ; renvoie le nombre copié */
export async function copyTreeMediaToDir(treeId: ID, treeName: string, dir: FileSystemDirectoryHandle): Promise<number> {
  const ids = await db.media.where('treeId').equals(treeId).primaryKeys()
  let n = 0
  for (const id of ids) {
    const m = await db.media.get(id)
    if (!m || m.localPath) continue
    const localPath = await writeToStorageDir(dir, treeName, m.fileName, m.blob)
    await db.media.update(id, { localPath })
    n++
  }
  return n
}

async function pool<T>(items: T[], size: number, fn: (t: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) await fn(items[i++])
  }))
}

/**
 * Télécharge les photos référencées par un GEDCOM (liens web), les identifie sur les personnes
 * (avec la zone du visage) et définit la photo de profil. Idempotent : une photo déjà importée
 * (même identifiant d'origine) n'est pas retéléchargée.
 */
export async function importGedcomMedia(
  treeId: ID,
  refs: GedcomMediaRef[],
  opts: { treeName: string; dir?: FileSystemDirectoryHandle; onProgress?: (p: MediaImportProgress) => void; signal?: AbortSignal },
): Promise<MediaImportResult> {
  const { jobs, primary } = planMediaJobs(refs)
  const res: MediaImportResult = { downloaded: 0, reused: 0, failed: 0, tagged: 0, written: 0, errors: [] }
  const mediaIdByKey = new Map<string, ID>()
  let done = 0
  const progress = (current?: string) => opts.onProgress?.({ done, total: jobs.length, failed: res.failed, current })
  progress()

  await pool(jobs, 4, async (job) => {
    if (opts.signal?.aborted) return
    const label = job.ref.title ?? job.key
    progress(label)
    try {
      let media = await db.media.where('[treeId+externalId]').equals([treeId, job.key]).first()
      if (media) {
        res.reused++
      } else {
        const r = await fetch(job.ref.file, { signal: opts.signal })
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const blob = await r.blob()
        const mime = blob.type || 'image/jpeg'
        const isImage = mime.startsWith('image/')
        const th = isImage ? await makeThumbnail(blob).catch(() => undefined) : undefined
        media = {
          id: newId(), treeId, blob, thumb: th?.thumb, mimeType: mime,
          fileName: fileNameFor(job.ref, job.key, mime),
          title: job.ref.title, date: job.ref.date,
          width: th?.width, height: th?.height,
          externalId: job.key, sourceUrl: job.ref.file,
          createdAt: Date.now(),
        } satisfies Media
        await db.media.add(media)
        res.downloaded++
      }
      mediaIdByKey.set(job.key, media.id)

      if (opts.dir && !media.localPath) {
        try {
          const path = await writeToStorageDir(opts.dir, opts.treeName, media.fileName, media.blob)
          await db.media.update(media.id, { localPath: path })
          res.written++
        } catch (e) {
          res.errors.push(`${media.fileName} : copie impossible (${(e as Error).message})`)
        }
      }

      // identification des personnes, avec visage recadré
      const tags = await db.mediaTags.where('mediaId').equals(media.id).toArray()
      for (const [personId, pos] of job.people) {
        if (!(await db.persons.get(personId))) continue
        const region = toRegion(pos, media.width, media.height)
        const existing = tags.find((t) => t.personId === personId)
        if (existing && (existing.region || !region)) continue
        const faceThumb = region ? await cropRegion(media.blob, region).catch(() => undefined) : undefined
        if (existing) await db.mediaTags.update(existing.id, { region, faceThumb })
        else {
          await db.mediaTags.add({ id: newId(), treeId, mediaId: media.id, personId, region, faceThumb })
          res.tagged++
        }
      }
    } catch (e) {
      res.failed++
      if (res.errors.length < 30) res.errors.push(`${label} : ${(e as Error).message}`)
    } finally {
      done++
      progress()
    }
  })

  // photo de profil : la photo principale MyHeritage, si la personne n'en a pas déjà une
  for (const [personId, key] of primary) {
    const mediaId = mediaIdByKey.get(key)
    if (!mediaId) continue
    const p = await db.persons.get(personId)
    if (p && !p.photoId) await db.persons.update(personId, { photoId: mediaId })
  }
  await db.trees.update(treeId, { updatedAt: Date.now() })
  return res
}
