import type { Transaction } from 'dexie'
import { db } from './db'

/**
 * Historique des modifications (session en cours) : chaque transaction de la base
 * est enregistrée avec l'état d'avant, pour pouvoir l'annuler (Ctrl+Z).
 */
interface Op {
  table: string
  key: string
  /** état avant ; undefined = l'objet a été créé */
  before?: unknown
}

export interface HistoryGroup {
  at: number
  ops: Op[]
}

const TABLES = ['trees', 'persons', 'families', 'events', 'places', 'sources', 'citations', 'media', 'mediaTags'] as const
const MAX = 40

let undoStack: HistoryGroup[] = []
let replaying = false
const pendingByTrans = new WeakMap<Transaction, HistoryGroup>()
const listeners = new Set<() => void>()
const notify = () => { for (const l of listeners) l() }

function groupFor(trans: Transaction): HistoryGroup {
  let g = pendingByTrans.get(trans)
  if (!g) {
    g = { at: Date.now(), ops: [] }
    pendingByTrans.set(trans, g)
    const group = g
    trans.on('complete', () => {
      if (!group.ops.length) return
      undoStack.push(group)
      if (undoStack.length > MAX) undoStack = undoStack.slice(-MAX)
      notify()
    })
  }
  return g
}

for (const name of TABLES) {
  const table = db.table(name)
  table.hook('creating', function (primKey, obj, trans) {
    if (replaying) return
    // pour une clé générée plus tard, on se rabat sur l'id de l'objet
    groupFor(trans).ops.push({ table: name, key: (primKey ?? (obj as { id: string }).id) as string })
  })
  table.hook('updating', function (_mods, primKey, obj, trans) {
    if (replaying) return
    groupFor(trans).ops.push({ table: name, key: primKey as string, before: obj })
  })
  table.hook('deleting', function (primKey, obj, trans) {
    if (replaying) return
    groupFor(trans).ops.push({ table: name, key: primKey as string, before: obj })
  })
}

/** Résumé lisible : nombre d'éléments touchés par table */
export function describeGroup(g: HistoryGroup): Record<string, number> {
  const out: Record<string, number> = {}
  const seen = new Set<string>()
  for (const op of g.ops) {
    const k = `${op.table}:${op.key}`
    if (seen.has(k)) continue
    seen.add(k)
    out[op.table] = (out[op.table] ?? 0) + 1
  }
  return out
}

export function lastChange(): HistoryGroup | undefined {
  return undoStack[undoStack.length - 1]
}

export function subscribeHistory(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Annule la dernière modification ; renvoie false s'il n'y a rien à annuler */
export async function undoLast(): Promise<boolean> {
  const g = undoStack.pop()
  if (!g) return false
  const tables = [...new Set(g.ops.map((o) => o.table))].map((t) => db.table(t))
  replaying = true
  try {
    await db.transaction('rw', tables, async () => {
      // dans l'ordre inverse ; pour un même objet, c'est le premier état « avant » qui compte
      for (const op of [...g.ops].reverse()) {
        const table = db.table(op.table)
        if (op.before === undefined) await table.delete(op.key)
        else await table.put(op.before)
      }
    })
  } finally {
    replaying = false
    notify()
  }
  return true
}

/** Vide l'historique (ex. après une restauration de sauvegarde) */
export function clearHistory() {
  undoStack = []
  notify()
}
