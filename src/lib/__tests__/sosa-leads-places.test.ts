import { describe, expect, it } from 'vitest'
import { computeLeads } from '../analysis/leads'
import { findSimilarPlaces, placeKey } from '../analysis/places'
import { computeSosa, generationOf, sosaSide } from '../analysis/sosa'
import { TreeIndex } from '../graph'
import { demoIndex } from './fixtures'

describe('numérotation Sosa', () => {
  const { idx, P } = demoIndex()
  const s = computeSosa(idx, P('Michel Lemoine').id)

  it('numérote père = 2n, mère = 2n + 1', () => {
    const n = (name: string) => s.numbers.get(P(name).id)
    expect(n('Michel Lemoine')).toEqual([1])
    expect(n('Robert Lemoine')).toEqual([2])
    expect(n('Odette Martin')).toEqual([3])
    expect(n('Henri Lemoine')).toEqual([4])
    expect(n('Madeleine Bernard')).toEqual([5])
    expect(n('Auguste Lemoine')).toEqual([8])
    expect(n('Louise Garnier')).toEqual([11])
    expect(n('Catherine Lemoine')).toBeUndefined() // sœur : pas une ancêtre
  })

  it('compte par génération et repère les côtés', () => {
    expect(s.generations.map((g) => [g.generation, g.found])).toEqual([[1, 1], [2, 2], [3, 2], [4, 4]])
    expect(generationOf(1)).toBe(1)
    expect(generationOf(11)).toBe(4)
    expect(sosaSide(9)).toBe('paternal')
    expect(sosaSide(6)).toBe('maternal')
  })

  it('détecte les implexes (mariage entre cousins)', () => {
    // on marie Julien (petit-fils de Robert) avec une petite-fille fictive de Robert : leur enfant a des ancêtres en double
    const d = demoIndex()
    const persons = [...d.records.persons]
    const families = [...d.records.families]
    const kid = { ...persons[0], id: 'kid', givenNames: 'Enfant', surname: 'Lemoine' }
    const cousin = { ...persons[0], id: 'cousine', givenNames: 'Cousine', sex: 'F' as const }
    persons.push(kid, cousin)
    families.push({ ...families[0], id: 'fc', partner1Id: undefined, partner2Id: undefined, childIds: ['cousine'] })
    // la cousine est fille de Catherine (sœur de Michel)
    families[families.length - 1].partner2Id = d.P('Catherine Lemoine').id
    families.push({ ...families[0], id: 'fk', partner1Id: d.P('Julien Lemoine').id, partner2Id: 'cousine', childIds: ['kid'] })
    const idx2 = new TreeIndex({ ...d.idx.data, persons, families })
    const s2 = computeSosa(idx2, 'kid')
    const robert = s2.numbers.get(d.P('Robert Lemoine').id)
    expect(robert?.length).toBe(2)
    expect(s2.implexes.some((x) => x.personId === d.P('Robert Lemoine').id)).toBe(true)
  })
})

describe('pistes de recherche', () => {
  it('liste les ancêtres incomplets d’abord, par numéro Sosa', () => {
    const { idx, P } = demoIndex()
    idx.data.tree.homePersonId = P('Michel Lemoine').id
    const leads = computeLeads(idx, new Set(), new Date(2026, 10, 28))
    const odette = leads.find((l) => l.personId === P('Odette Martin').id)!
    expect(odette.sosa).toBe(3)
    expect(odette.kinds).toEqual(expect.arrayContaining(['noFather', 'noMother', 'approxBirth', 'noSource']))
    // les ancêtres passent avant les autres
    const firstOther = leads.findIndex((l) => l.sosa === undefined)
    expect(leads.slice(0, firstOther).every((l) => l.sosa !== undefined)).toBe(true)
    // une source citée fait disparaître « Sans source »
    const cited = computeLeads(idx, new Set([P('Odette Martin').id]))
    expect(cited.find((l) => l.personId === P('Odette Martin').id)!.kinds).not.toContain('noSource')
  })
})

describe('doublons de lieux', () => {
  const place = (id: string, name: string, lat?: number) => ({ id, treeId: 't', name, lat, lng: lat })
  it('regroupe les variantes d’écriture et propose le lieu le plus utilisé', () => {
    expect(placeKey("Cimetière d'Arras")).toBe(placeKey('cimetiere d arras'))
    const places = [
      place('a', "Cimetière d'Arras"), place('b', "cimetière d'Arras"), place('c', 'Cimetiere d Arras', 50.3),
      place('d', 'Arras'), place('e', 'Lille'), place('f', 'Lilles'),
    ]
    const usage = new Map([['b', 5], ['a', 1]])
    const groups = findSimilarPlaces(places, usage)
    const arras = groups.find((g) => g.places.some((p) => p.id === 'a'))!
    expect(arras.places.map((p) => p.id).sort()).toEqual(['a', 'b', 'c'])
    expect(arras.suggestedId).toBe('b')
    expect(groups.some((g) => g.places.some((p) => p.id === 'd'))).toBe(false) // « Arras » n'est pas le cimetière
  })
})
