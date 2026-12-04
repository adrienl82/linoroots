// Génère public/data/communes.json à partir des données officielles (geo.api.gouv.fr, Licence Ouverte).
// Usage : node scripts/build-communes.mjs   (ou npm run data:communes)
//
// Format compact (chargé à la demande par l'application) :
//   { v, source, d: { "62": ["Pas-de-Calais", "Hauts-de-France"], … },
//     c: [[nom, codeDépartement, lat, lng, population, type, communeActuelle?], …] }
//   type : 0 = commune, 1 = arrondissement municipal, 2 = ancienne commune (déléguée ou associée)
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const API = 'https://geo.api.gouv.fr'
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'communes.json')
const get = async (path) => {
  const r = await fetch(API + path, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error(`${path} : HTTP ${r.status}`)
  return r.json()
}
const FIELDS = 'nom,code,codeDepartement,departement,region,centre,population'
const round = (n) => Math.round(n * 10000) / 10000

const [communes, arrondissements, anciennes] = await Promise.all([
  get(`/communes?type=commune-actuelle&fields=${FIELDS}&format=json`),
  get(`/communes?type=arrondissement-municipal&fields=${FIELDS}&format=json`),
  get('/communes_associees_deleguees?fields=nom,code,type,chefLieu,departement,centre&format=json'),
])

const depts = {}
const byCode = new Map()
const rows = []
for (const [list, kind] of [[communes, 0], [arrondissements, 1]]) {
  for (const c of list) {
    if (!c.centre) continue
    const dep = c.codeDepartement
    if (c.departement && c.region) depts[dep] = [c.departement.nom, c.region.nom]
    byCode.set(c.code, c.nom)
    const [lng, lat] = c.centre.coordinates
    rows.push([c.nom, dep, round(lat), round(lng), c.population ?? 0, kind])
  }
}
for (const c of anciennes) {
  if (!c.centre || !c.departement) continue
  const [lng, lat] = c.centre.coordinates
  // une ancienne commune peut porter le même nom que sa commune actuelle : inutile de la doubler
  const parent = byCode.get(c.chefLieu)
  if (parent === c.nom) continue
  rows.push([c.nom, c.departement.code, round(lat), round(lng), 0, 2, parent ?? ''])
}
// les plus peuplées d'abord : ordre naturel des suggestions
rows.sort((a, b) => b[4] - a[4] || a[0].localeCompare(b[0], 'fr'))

mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, JSON.stringify({ v: 1, source: 'geo.api.gouv.fr (Licence Ouverte Etalab), ' + new Date().toISOString().slice(0, 10), d: depts, c: rows }))
console.log(`${rows.length} lieux écrits dans ${out}`)
