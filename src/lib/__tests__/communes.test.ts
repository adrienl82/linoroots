/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { communeKey, communeLabel, guessCommune, searchCommunes, type Commune } from '../communes'

// même conversion que loadCommunes, à partir du fichier livré avec l'application
const raw = JSON.parse(readFileSync(join(__dirname, '../../../public/data/communes.json'), 'utf8')) as {
  d: Record<string, [string, string]>
  c: [string, string, number, number, number, 0 | 1 | 2, string?][]
}
const list: Commune[] = raw.c.map(([name, dept, lat, lng, population, kind, parent]) => ({
  name, dept, lat, lng, population, kind, parent: parent || undefined,
  deptName: raw.d[dept]?.[0] ?? dept, region: raw.d[dept]?.[1] ?? '', key: communeKey(name),
}))

describe('communes de France', () => {
  it('contient l’ensemble des communes', () => {
    expect(list.length).toBeGreaterThan(35000)
    const arras = list.find((c) => c.name === 'Arras')!
    expect(communeLabel(arras)).toBe('Arras, Pas-de-Calais, Hauts-de-France, France')
    expect(arras.lat).toBeCloseTo(50.29, 1)
  })

  it('trouve les communes à la saisie', () => {
    expect(searchCommunes(list, 'arr')[0].name).toBe('Arras')
    expect(searchCommunes(list, 'besancon')[0].name).toBe('Besançon')
    expect(searchCommunes(list, 'st etienne')[0].name).toBe('Saint-Étienne')
    // filtre par numéro de département
    const vienne38 = searchCommunes(list, 'vienne 38')
    expect(vienne38.every((c) => c.dept === '38')).toBe(true)
    expect(vienne38[0].name).toBe('Vienne')
    // début d'un mot du nom
    expect(searchCommunes(list, 'nicolas', 50).some((c) => c.name.startsWith('Saint-Nicolas'))).toBe(true)
    // arrondissements et anciennes communes
    expect(searchCommunes(list, 'paris 1')[0]).toMatchObject({ kind: 1, dept: '75' })
    expect(searchCommunes(list, 'a')).toEqual([]) // au moins 2 lettres
    expect(list.some((c) => c.kind === 2 && !!c.parent)).toBe(true)
  })

  it('reconnaît une commune dans un nom de lieu existant', () => {
    expect(guessCommune(list, 'Arras')?.dept).toBe('62')
    expect(guessCommune(list, 'Arras, France')?.dept).toBe('62')
    expect(guessCommune(list, "Cimetière d'Arras")?.name).toBe('Arras')
    // homonymes : le département du libellé l'emporte sur la population
    expect(guessCommune(list, 'Vienne, Isère, France')?.dept).toBe('38')
    expect(guessCommune(list, 'Lieu imaginaire')).toBeUndefined()
  })
})
