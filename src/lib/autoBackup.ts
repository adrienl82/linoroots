import { db, getSetting, setSetting } from '../db/db'
import type { ID } from '../db/types'
import { buildBackup } from './io'
import { ensureWritable, getStorageDir, pruneFolder, writeFileAt } from './storageDir'

/**
 * Sauvegarde automatique : une copie complète (JSON, photos comprises) de chaque arbre modifié,
 * dans <dossier>/<arbre>/sauvegardes/<arbre> AAAA-MM-JJ.json. Un fichier par jour, les 7 derniers gardés (une sauvegarde contient les photos).
 */
const KEY = 'autoBackup'
const KEEP = 7

export interface AutoBackupSettings {
  enabled: boolean
  lastRun: Record<ID, number>
}

export type AutoBackupStatus = 'disabled' | 'noDir' | 'noPermission' | 'ok' | 'error'

export async function getAutoBackupSettings(): Promise<AutoBackupSettings> {
  return (await getSetting<AutoBackupSettings>(KEY)) ?? { enabled: false, lastRun: {} }
}

export async function setAutoBackupEnabled(enabled: boolean) {
  const s = await getAutoBackupSettings()
  await setSetting(KEY, { ...s, enabled })
}

let running = false
const listeners = new Set<(s: AutoBackupStatus) => void>()
let lastStatus: AutoBackupStatus = 'disabled'
export const onAutoBackupStatus = (fn: (s: AutoBackupStatus) => void) => {
  listeners.add(fn)
  fn(lastStatus)
  return () => listeners.delete(fn)
}
const report = (s: AutoBackupStatus) => {
  lastStatus = s
  for (const l of listeners) l(s)
}

/**
 * Lance une sauvegarde des arbres modifiés. `prompt` : autorise la demande d'accès au dossier
 * (seulement depuis un clic). `force` : sauvegarde même sans modification.
 */
export async function runAutoBackup(opts: { prompt?: boolean; force?: boolean } = {}): Promise<{ status: AutoBackupStatus; written: string[] }> {
  if (running) return { status: lastStatus, written: [] }
  running = true
  try {
    const s = await getAutoBackupSettings()
    if (!s.enabled && !opts.force) { report('disabled'); return { status: 'disabled', written: [] } }
    const dir = await getStorageDir()
    if (!dir) { report('noDir'); return { status: 'noDir', written: [] } }
    if (!(await ensureWritable(dir, !!opts.prompt))) { report('noPermission'); return { status: 'noPermission', written: [] } }
    const written: string[] = []
    const day = new Date().toISOString().slice(0, 10)
    for (const tree of await db.trees.toArray()) {
      if (!opts.force && (s.lastRun[tree.id] ?? 0) >= tree.updatedAt) continue
      const blob = await buildBackup(tree.id)
      const folders = [tree.name, 'sauvegardes']
      written.push(await writeFileAt(dir, folders, `${tree.name} ${day}.json`, blob))
      await pruneFolder(dir, folders, KEEP).catch(() => undefined)
      s.lastRun[tree.id] = Date.now()
    }
    await setSetting(KEY, { ...s, lastRun: s.lastRun })
    report('ok')
    return { status: 'ok', written }
  } catch (e) {
    console.error('Sauvegarde automatique', e)
    report('error')
    return { status: 'error', written: [] }
  } finally {
    running = false
  }
}

/** Démarre les sauvegardes périodiques (toutes les 10 min) et à la mise en arrière-plan de l'onglet */
export function startAutoBackup(): () => void {
  const tick = () => { void runAutoBackup() }
  const first = window.setTimeout(tick, 30_000)
  const timer = window.setInterval(tick, 10 * 60_000)
  const onHide = () => { if (document.visibilityState === 'hidden') tick() }
  document.addEventListener('visibilitychange', onHide)
  return () => {
    window.clearTimeout(first)
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', onHide)
  }
}
