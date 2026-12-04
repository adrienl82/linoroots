/**
 * Communes de France (données officielles geo.api.gouv.fr, embarquées dans l'application) :
 * suggestions pour les champs « lieu » et coordonnées pour la carte, sans rien envoyer en ligne.
 */
export interface Commune {
  name: string
  dept: string
  deptName: string
  region: string
  lat: number
  lng: number
  population: number
  /** 0 = commune, 1 = arrondissement municipal, 2 = ancienne commune (fusionnée) */
  kind: 0 | 1 | 2
  /** commune actuelle d'une ancienne commune */
  parent?: string
  /** forme normalisée pour la recherche */
  key: string
}

type Raw = { d: Record<string, [string, string]>; c: [string, string, number, number, number, 0 | 1 | 2, string?][] }

/** minuscules, sans accents ni ponctuation ; « St » = « Saint » */
export function communeKey(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[-'’.,()]/g, ' ')
    .replace(/\bste\b/g, 'sainte').replace(/\bst\b/g, 'saint')
    .replace(/\s+/g, ' ').trim()
}

let loading: Promise<Commune[]> | undefined
let loaded: Commune[] | undefined
let byLabel: Map<string, Commune> | undefined

export function loadCommunes(): Promise<Commune[]> {
  loading ??= fetch(new URL('./data/communes.json', document.baseURI).href)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.json() as Promise<Raw>
    })
    .then((raw) => {
      loaded = raw.c.map(([name, dept, lat, lng, population, kind, parent]) => ({
        name, dept, lat, lng, population, kind, parent: parent || undefined,
        deptName: raw.d[dept]?.[0] ?? dept, region: raw.d[dept]?.[1] ?? '',
        key: communeKey(name),
      }))
      return loaded
    })
    .catch((e) => {
      loading = undefined // nouvel essai au prochain appel
      throw e
    })
  return loading
}

/** Données déjà chargées (sinon undefined) : pour les traitements synchrones */
export const communesIfLoaded = () => loaded

/** Libellé enregistré dans l'arbre : « Arras, Pas-de-Calais, Hauts-de-France, France » */
export function communeLabel(c: Commune): string {
  return [c.name, c.deptName, c.region, 'France'].filter(Boolean).join(', ')
}

/** Retrouve une commune à partir d'un libellé enregistré (exact, insensible à la casse) */
export function communeByLabel(label: string): Commune | undefined {
  if (!loaded) return undefined
  byLabel ??= new Map(loaded.map((c) => [communeKey(communeLabel(c)), c]))
  return byLabel.get(communeKey(label))
}

/**
 * Suggestions pour une saisie : début du nom d'abord, puis début d'un mot du nom ;
 * un numéro de département en fin de saisie filtre (« Arras 62 »). Les plus peuplées d'abord.
 */
export function searchCommunes(list: Commune[], query: string, limit = 8): Commune[] {
  let q = communeKey(query)
  const dep = q.match(/\s(\d{2,3}|2a|2b)$/)?.[1]?.toUpperCase()
  if (dep) q = q.slice(0, -dep.length - 1).trim()
  if (q.length < 2) return []
  const starts: Commune[] = [], words: Commune[] = []
  for (const c of list) {
    if (dep && c.dept !== dep) continue
    if (c.key.startsWith(q)) {
      starts.push(c)
      if (starts.length >= limit) break
    } else if (words.length < limit && c.key.includes(' ' + q)) words.push(c)
  }
  return [...starts, ...words].slice(0, limit)
}

/**
 * Coordonnées d'un lieu déjà saisi (« Arras », « Arras, Pas-de-Calais, … », « Cimetière d'Arras »…) :
 * on cherche une commune dont le nom figure dans le libellé, en privilégiant le bon département.
 */
export function guessCommune(list: Commune[], placeName: string): Commune | undefined {
  const exact = communeByLabel(placeName)
  if (exact) return exact
  const parts = placeName.split(',').map((p) => communeKey(p)).filter(Boolean)
  if (!parts.length) return undefined
  const context = parts.slice(1).join(' ')
  // le premier élément, ou la fin d'un libellé du type « Cimetière d'Arras »
  const first = parts[0]
  const candidates = [first, first.replace(/^(cimetiere|eglise|paroisse|mairie|hopital|chateau|ferme|hameau) (de |du |des |d )?/, '')]
  for (const name of candidates) {
    const found = list.filter((c) => c.key === name)
    if (!found.length) continue
    // même département ou région que dans le libellé, sinon la plus peuplée (liste déjà triée)
    return found.find((c) => context && (context.includes(communeKey(c.deptName)) || context.includes(c.dept.toLowerCase()))) ?? found[0]
  }
  return undefined
}
