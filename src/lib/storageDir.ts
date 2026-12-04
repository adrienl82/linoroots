import { getSetting, setSetting } from '../db/db'

/*
 * Copie des fichiers dans un dossier choisi par l'utilisateur (ex. C:\Users\<moi>\linoroots),
 * via l'API File System Access (Chrome, Edge). Le navigateur ne peut pas écrire ailleurs
 * sans que l'utilisateur ait choisi le dossier une première fois.
 */

type PermissionMode = { mode: 'read' | 'readwrite' }
interface DirHandle extends FileSystemDirectoryHandle {
  queryPermission(d: PermissionMode): Promise<PermissionState>
  requestPermission(d: PermissionMode): Promise<PermissionState>
}
declare global {
  interface Window {
    showDirectoryPicker?: (o?: { id?: string; mode?: 'read' | 'readwrite'; startIn?: string }) => Promise<FileSystemDirectoryHandle>
  }
}

const KEY = 'storageDir'

export const storageDirSupported = () => typeof window !== 'undefined' && !!window.showDirectoryPicker

export async function getStorageDir(): Promise<FileSystemDirectoryHandle | undefined> {
  return getSetting<FileSystemDirectoryHandle>(KEY)
}

/** Ouvre le sélecteur de dossier (doit être appelé depuis un clic) */
export async function pickStorageDir(): Promise<FileSystemDirectoryHandle | undefined> {
  if (!window.showDirectoryPicker) return undefined
  try {
    const h = await window.showDirectoryPicker({ id: 'linoroots', mode: 'readwrite', startIn: 'documents' })
    await setSetting(KEY, h)
    return h
  } catch {
    return undefined // annulé
  }
}

export async function forgetStorageDir() {
  await setSetting(KEY, undefined)
}

/** Vérifie (et demande si `prompt`) le droit d'écriture ; la demande exige un geste utilisateur */
export async function ensureWritable(h: FileSystemDirectoryHandle, prompt: boolean): Promise<boolean> {
  const d = h as DirHandle
  if (!d.queryPermission) return true
  if ((await d.queryPermission({ mode: 'readwrite' })) === 'granted') return true
  if (!prompt) return false
  return (await d.requestPermission({ mode: 'readwrite' })) === 'granted'
}

export function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120) || 'sans-nom'
}

/** Écrit un fichier dans <dossier>/<arbre>/photos/<nom> ; renvoie le chemin relatif */
export async function writeToStorageDir(root: FileSystemDirectoryHandle, treeName: string, fileName: string, blob: Blob): Promise<string> {
  const treeDir = await root.getDirectoryHandle(safeName(treeName), { create: true })
  const photos = await treeDir.getDirectoryHandle('photos', { create: true })
  const fh = await photos.getFileHandle(safeName(fileName), { create: true })
  const w = await fh.createWritable()
  await w.write(blob)
  await w.close()
  return `${safeName(treeName)}/photos/${safeName(fileName)}`
}

/** Copie si un dossier est configuré et déjà autorisé (sans rien demander) ; ignore les erreurs */
export async function copyToStorageDirIfAllowed(treeName: string, fileName: string, blob: Blob): Promise<string | undefined> {
  try {
    const dir = await getStorageDir()
    if (!dir || !(await ensureWritable(dir, false))) return undefined
    return await writeToStorageDir(dir, treeName, fileName, blob)
  } catch {
    return undefined
  }
}

/** Écrit un fichier dans un sous-dossier du dossier de stockage (créé si besoin) ; renvoie le chemin relatif */
export async function writeFileAt(root: FileSystemDirectoryHandle, folders: string[], fileName: string, blob: Blob): Promise<string> {
  let dir = root
  for (const f of folders) dir = await dir.getDirectoryHandle(safeName(f), { create: true })
  const fh = await dir.getFileHandle(safeName(fileName), { create: true })
  const w = await fh.createWritable()
  await w.write(blob)
  await w.close()
  return [...folders.map(safeName), safeName(fileName)].join('/')
}

/** Garde les `keep` fichiers les plus récents (ordre alphabétique = ordre des dates) d'un sous-dossier */
export async function pruneFolder(root: FileSystemDirectoryHandle, folders: string[], keep: number, suffix = '.json') {
  let dir = root
  for (const f of folders) dir = await dir.getDirectoryHandle(safeName(f), { create: true })
  const names: string[] = []
  for await (const [name, h] of dir.entries()) if (h.kind === 'file' && name.endsWith(suffix)) names.push(name)
  names.sort()
  for (const n of names.slice(0, Math.max(0, names.length - keep))) await dir.removeEntry(n)
}
