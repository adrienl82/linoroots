import type { LayoutOptions } from './layout'

/** Vues de l'arbre : famille (sablier), éventail d'ascendance, descendance complète */
export const TREE_VIEWS = ['family', 'fan', 'descendants'] as const
export type TreeView = (typeof TREE_VIEWS)[number]

/** Options de disposition selon la vue (l'éventail a son propre dessin) */
export function layoutOptions(view: TreeView, o: { ancestors: number; descendants: number; siblings: boolean; collaterals: boolean }): LayoutOptions {
  if (view === 'descendants') return { ancestors: 0, descendants: o.descendants, siblings: false, ghostDepth: 0 }
  return { ancestors: o.ancestors, descendants: o.descendants, siblings: o.siblings, collaterals: o.collaterals }
}
