import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { clearHistory, describeGroup, lastChange, undoLast } from './history'
import { addRelative, createPerson, createTree, deletePerson, patchPerson } from './repo'

// laisse le temps aux événements « complete » des transactions d'être traités
const settle = () => new Promise((r) => setTimeout(r, 20))

describe('annulation des modifications', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()))
    await settle()
    clearHistory()
  })

  it('annule une modification, puis une suppression avec ses liens, puis une création', async () => {
    const tree = await createTree('Test')
    const me = await createPerson(tree.id, { givenNames: 'Jean', surname: 'Roy', sex: 'M' })
    const kid = await addRelative(me, 'child', { givenNames: 'Paul', surname: 'Roy', sex: 'M', birthDate: '1990' })
    await settle()

    await patchPerson(me.id, { givenNames: 'Jean-Marc' })
    await settle()
    expect(describeGroup(lastChange()!)).toEqual({ persons: 1 })
    await undoLast()
    expect((await db.persons.get(me.id))?.givenNames).toBe('Jean')

    // suppression : la personne, son événement et l'union disparaissent…
    await deletePerson(kid)
    await settle()
    expect(await db.persons.get(kid.id)).toBeUndefined()
    expect(await db.families.count()).toBe(0)
    // … et reviennent ensemble
    await undoLast()
    expect((await db.persons.get(kid.id))?.givenNames).toBe('Paul')
    expect(await db.events.where('ownerId').equals(kid.id).count()).toBe(1)
    expect((await db.families.toArray())[0].childIds).toEqual([kid.id])

    // l'ajout de l'enfant (personne + événement + union) s'annule aussi
    while (await db.persons.get(kid.id)) await undoLast()
    expect(await db.persons.count()).toBe(1)
    expect(await db.families.count()).toBe(0)
  })
})
