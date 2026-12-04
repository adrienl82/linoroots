import type { ID, Place } from '../../db/types'
import { normalizeText } from '../graph'
import { jaroWinkler } from './duplicates'

/** Forme comparable d'un nom de lieu : sans accents, ponctuation ni mots de liaison */
export function placeKey(name: string): string {
  return normalizeText(name)
    .replace(/\b(de|du|des|d|la|le|les|l|en|sur|sous|st|saint|ste|sainte)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface PlaceGroup {
  places: Place[]
  /** proposition : le nom le plus utilisé, puis le plus complet */
  suggestedId: ID
}

/**
 * Regroupe les lieux probablement identiques (« Cimetière d'Arras », « cimetière d'Arras »,
 * « Cimetiere d Arras »…). `usage` = nombre d'événements par lieu.
 */
export function findSimilarPlaces(places: Place[], usage: Map<ID, number>, threshold = 0.93): PlaceGroup[] {
  const keys = places.map((p) => placeKey(p.name))
  const parent = places.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < places.length; i++) {
    for (let j = i + 1; j < places.length; j++) {
      const a = keys[i], b = keys[j]
      if (!a || !b) continue
      // la première partie (avant la virgule) doit concorder : « Paris » ≠ « Paris, Texas » seulement si le reste diffère
      const same = a === b || (jaroWinkler(a, b) >= threshold && Math.abs(a.length - b.length) <= 4)
      if (same) parent[find(i)] = find(j)
    }
  }
  const groups = new Map<number, Place[]>()
  places.forEach((p, i) => {
    const r = find(i)
    groups.set(r, [...(groups.get(r) ?? []), p])
  })
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => {
      const best = [...g].sort((a, b) =>
        (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) ||
        Number(b.lat !== undefined) - Number(a.lat !== undefined) ||
        b.name.length - a.name.length)[0]
      return { places: g, suggestedId: best.id }
    })
    .sort((a, b) => a.places[0].name.localeCompare(b.places[0].name))
}
