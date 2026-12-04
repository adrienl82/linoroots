import { yearsBetween } from '../dates'
import type { TreeIndex } from '../graph'

export interface TreeStats {
  persons: number
  families: number
  events: number
  places: number
  males: number
  females: number
  unknownSex: number
  living: number
  earliestBirth?: number
  latestBirth?: number
  averageLifespan?: number
  longestLived?: { id: string; years: number }
  topSurnames: { name: string; count: number }[]
  topGivenNames: { name: string; count: number }[]
  topPlaces: { name: string; count: number }[]
  birthsByDecade: { decade: number; count: number }[]
  maxGenerations: number
}

function top(map: Map<string, number>, n: number) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }))
}

export function computeStats(idx: TreeIndex): TreeStats {
  const surnames = new Map<string, number>()
  const given = new Map<string, number>()
  const places = new Map<string, number>()
  const decades = new Map<number, number>()
  let males = 0, females = 0, unknownSex = 0, living = 0
  let earliest: number | undefined, latest: number | undefined
  let lifeSum = 0, lifeCount = 0
  let longest: { id: string; years: number } | undefined

  for (const p of idx.persons.values()) {
    if (p.sex === 'M') males++
    else if (p.sex === 'F') females++
    else unknownSex++
    if (!p.deceased) living++
    if (p.surname) surnames.set(p.surname, (surnames.get(p.surname) ?? 0) + 1)
    const first = p.givenNames.split(' ')[0]
    if (first) given.set(first, (given.get(first) ?? 0) + 1)
    const by = idx.birthYear(p.id)
    if (by !== undefined) {
      earliest = earliest === undefined ? by : Math.min(earliest, by)
      latest = latest === undefined ? by : Math.max(latest, by)
      const dec = Math.floor(by / 10) * 10
      decades.set(dec, (decades.get(dec) ?? 0) + 1)
    }
    const age = yearsBetween(idx.birth(p.id)?.date, idx.death(p.id)?.date)
    if (age !== undefined && age >= 0 && age < 125) {
      lifeSum += age
      lifeCount++
      if (!longest || age > longest.years) longest = { id: p.id, years: age }
    }
  }
  for (const e of idx.data.events) {
    const n = idx.placeName(e.placeId)
    if (n) places.set(n, (places.get(n) ?? 0) + 1)
  }

  // profondeur maximale (générations) : plus longue chaîne d'ascendance
  const memo = new Map<string, number>()
  const depth = (id: string, guard: Set<string>): number => {
    if (memo.has(id)) return memo.get(id)!
    if (guard.has(id)) return 0
    guard.add(id)
    let d = 1
    for (const p of idx.allParents(id)) d = Math.max(d, 1 + depth(p.id, guard))
    guard.delete(id)
    memo.set(id, d)
    return d
  }
  let maxGenerations = 0
  for (const id of idx.persons.keys()) maxGenerations = Math.max(maxGenerations, depth(id, new Set()))

  return {
    persons: idx.persons.size,
    families: idx.families.size,
    events: idx.data.events.length,
    places: idx.places.size,
    males, females, unknownSex, living,
    earliestBirth: earliest, latestBirth: latest,
    averageLifespan: lifeCount ? Math.round(lifeSum / lifeCount) : undefined,
    longestLived: longest,
    topSurnames: top(surnames, 10),
    topGivenNames: top(given, 10),
    topPlaces: top(places, 10),
    birthsByDecade: [...decades.entries()].sort((a, b) => a[0] - b[0]).map(([decade, count]) => ({ decade, count })),
    maxGenerations,
  }
}
