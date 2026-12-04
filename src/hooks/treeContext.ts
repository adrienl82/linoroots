import { createContext, useContext } from 'react'
import type { TreeIndex } from '../lib/graph'

export const TreeContext = createContext<TreeIndex | null>(null)

/** Index de l'arbre courant (disponible sous /tree/:treeId) */
export function useTree(): TreeIndex {
  const idx = useContext(TreeContext)
  if (!idx) throw new Error('useTree hors de TreeContext')
  return idx
}
