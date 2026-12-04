import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { addRelative, createPerson, createTree, deletePerson, linkRelative, NEW_UNION } from './repo'
import { mergePersons } from '../lib/analysis/merge'
import { TreeIndex } from '../lib/graph'

async function index(treeId: string) {
  const tree = (await db.trees.get(treeId))!
  return new TreeIndex({
    tree,
    persons: await db.persons.where('treeId').equals(treeId).toArray(),
    families: await db.families.where('treeId').equals(treeId).toArray(),
    events: await db.events.where('treeId').equals(treeId).toArray(),
    places: await db.places.where('treeId').equals(treeId).toArray(),
  })
}

describe('opérations sur l’arbre (IndexedDB)', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()))
  })

  it('ajoute père, mère, conjoint, enfant et frère dans les bonnes familles', async () => {
    const tree = await createTree('Test')
    const me = await createPerson(tree.id, { givenNames: 'Jean', surname: 'Dupont', sex: 'M', birthDate: '1950', birthPlace: 'Nantes' })
    const mother = await addRelative(me, 'mother', { givenNames: 'Anne', surname: 'Roy', sex: 'F' })
    const father = await addRelative(me, 'father', { givenNames: 'Paul', surname: 'Dupont', sex: 'M' })
    const wife = await addRelative(me, 'spouse', { givenNames: 'Léa', surname: 'Morel', sex: 'F' })
    const kid = await addRelative(me, 'child', { givenNames: 'Tom', surname: 'Dupont', sex: 'M' })
    const sis = await addRelative(me, 'sibling', { givenNames: 'Eva', surname: 'Dupont', sex: 'F' })

    const idx = await index(tree.id)
    expect(idx.families.size).toBe(2)
    expect(idx.parents(me.id)).toMatchObject({ father: { id: father.id }, mother: { id: mother.id } })
    expect(idx.spouses(me.id).map((s) => s.spouse?.id)).toEqual([wife.id])
    expect(idx.children(wife.id).map((c) => c.id)).toEqual([kid.id])
    expect(idx.siblings(me.id).map((s) => s.person.id)).toEqual([sis.id])
    expect(idx.placeName(idx.birth(me.id)?.placeId)).toBe('Nantes')
    expect(idx.data.tree.homePersonId).toBe(me.id)
  })

  it('enfant : rattaché à l’union choisie, ou à une nouvelle union avec parent inconnu', async () => {
    const tree = await createTree('Test')
    const me = await createPerson(tree.id, { givenNames: 'Paul', surname: 'Roy', sex: 'M' })
    const a = await addRelative(me, 'spouse', { givenNames: 'Anne', surname: 'A', sex: 'F' })
    const b = await addRelative(me, 'spouse', { givenNames: 'Berthe', surname: 'B', sex: 'F' })
    let idx = await index(tree.id)
    const famB = idx.spouses(me.id).find((s) => s.spouse?.id === b.id)!.family
    const kidB = await addRelative(me, 'child', { givenNames: 'Kid', surname: 'Roy', sex: 'M' }, famB.id)
    const kidX = await addRelative(me, 'child', { givenNames: 'X', surname: 'Roy', sex: 'U' }, NEW_UNION)
    idx = await index(tree.id)
    expect(idx.parents(kidB.id).mother?.id).toBe(b.id)
    expect(idx.parents(kidX.id).mother).toBeUndefined()
    expect(idx.parents(kidX.id).father?.id).toBe(me.id)
    expect(idx.children(a.id)).toHaveLength(0)
    expect(idx.spouses(me.id)).toHaveLength(3)
  })

  it('suppression : nettoie les familles devenues vides', async () => {
    const tree = await createTree('Test')
    const a = await createPerson(tree.id, { givenNames: 'A', surname: 'X', sex: 'M' })
    const b = await addRelative(a, 'spouse', { givenNames: 'B', surname: 'Y', sex: 'F' })
    await deletePerson(b)
    expect(await db.families.count()).toBe(0)
    expect((await db.trees.get(tree.id))?.homePersonId).toBe(a.id)
  })

  it('fusion de doublons : relations et événements transférés, familles combinées', async () => {
    const tree = await createTree('Test')
    const child = await createPerson(tree.id, { givenNames: 'Léon', surname: 'Petit', sex: 'M' })
    const dad1 = await addRelative(child, 'father', { givenNames: 'Louis', surname: 'Petit', sex: 'M', birthDate: '1900' })
    const mom = await addRelative(child, 'mother', { givenNames: 'Rose', surname: 'Blanc', sex: 'F' })
    // second exemplaire du père, marié à la même mère, avec un autre enfant
    const dad2 = await createPerson(tree.id, { givenNames: 'Louis', surname: 'Petit', sex: 'M', deathDate: '1970', deathPlace: 'Brest' })
    await linkRelative(mom, 'spouse', dad2)
    const other = await addRelative(dad2, 'child', { givenNames: 'Lise', surname: 'Petit', sex: 'F' })

    await mergePersons(dad1.id, dad2.id)
    const idx = await index(tree.id)
    expect(idx.persons.has(dad2.id)).toBe(false)
    expect(idx.spouses(dad1.id)).toHaveLength(1)
    expect(idx.children(dad1.id).map((c) => c.id).sort()).toEqual([child.id, other.id].sort())
    expect(idx.birth(dad1.id)?.date).toBe('1900')
    expect(idx.placeName(idx.death(dad1.id)?.placeId)).toBe('Brest')
    expect(idx.person(dad1.id)?.deceased).toBe(true)
  })
})
