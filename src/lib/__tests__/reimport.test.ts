import { describe, expect, it } from 'vitest'
import { DEMO_GEDCOM } from '../demo'
import { gedcomToRecords } from '../gedcom/import'
import { reconcile, type TreeSnapshot } from '../gedcom/reconcile'
import { planMediaJobs } from '../mediaImport'

const empty = (): TreeSnapshot => ({ persons: [], families: [], events: [], places: [], sources: [], citations: [] })

/** Applique un résultat de rapprochement à un instantané (comme le ferait bulkPut) */
function apply(snap: TreeSnapshot, put: TreeSnapshot): TreeSnapshot {
  const out = { ...snap }
  for (const k of Object.keys(put) as (keyof TreeSnapshot)[]) {
    const byId = new Map<string, unknown>(snap[k].map((r) => [r.id, r]))
    for (const r of put[k]) byId.set(r.id, r)
    ;(out[k] as unknown[]) = [...byId.values()]
  }
  return out
}

describe('réimport GEDCOM', () => {
  it('réimporter le même fichier ne crée aucun doublon', () => {
    const first = reconcile(empty(), gedcomToRecords(DEMO_GEDCOM, 't').records)
    const tree = apply(empty(), first.put)
    expect(tree.persons).toHaveLength(22)

    const second = reconcile(tree, gedcomToRecords(DEMO_GEDCOM, 't').records)
    expect(second.stats.added).toEqual({ persons: 0, families: 0, events: 0, places: 0, sources: 0, citations: 0 })
    expect(second.stats.updated.persons).toBe(0)
    const after = apply(tree, second.put)
    expect(after.persons).toHaveLength(22)
    expect(after.events).toHaveLength(tree.events.length)
  })

  it('met à jour les changements et ajoute les nouveautés, sans perdre les ajouts locaux', () => {
    const tree = apply(empty(), reconcile(empty(), gedcomToRecords(DEMO_GEDCOM, 't').records).put)
    const michel = tree.persons.find((p) => p.givenNames === 'Michel')!
    // ajout local dans Linoroots
    tree.events.push({ id: 'local-ev', treeId: 't', ownerType: 'person', ownerId: michel.id, type: 'RESI', date: '2000', createdAt: 0, updatedAt: 0 })

    const changedGed = DEMO_GEDCOM
      .replace('2 DATE 14 FEB 1952', '2 DATE 15 FEB 1952') // correction de date
      .replace('1 NAME Sylvie /Duval/\n2 GIVN Sylvie', '1 NAME Sylvie Marie /Duval/\n2 GIVN Sylvie Marie') // prénom complété
      .replace('0 @S1@ SOUR', '0 @I99@ INDI\n1 NAME Léo /Lemoine/\n1 SEX M\n1 BIRT\n2 DATE 2015\n0 @S1@ SOUR') // nouvelle personne
      .replace('1 CHIL @I4@', '1 CHIL @I4@\n1 CHIL @I99@')
    const r = reconcile(tree, gedcomToRecords(changedGed, 't').records)
    expect(r.stats.added.persons).toBe(1)
    expect(r.stats.updated.persons).toBe(1)
    expect(r.stats.updated.events).toBe(1)
    expect(r.stats.updated.families).toBe(1)
    const after = apply(tree, r.put)
    expect(after.persons).toHaveLength(23)
    expect(after.events.find((e) => e.ownerId === michel.id && e.type === 'BIRT')?.date).toBe('15 FEB 1952')
    expect(after.events.some((e) => e.id === 'local-ev')).toBe(true)
    const leo = after.persons.find((p) => p.givenNames === 'Léo')!
    const fam = after.families.find((f) => f.childIds.includes(leo.id))!
    expect(fam.partner1Id).toBe(michel.id)
    expect(fam.childIds).toHaveLength(3)
  })

  it('garde distinctes deux sources de même titre, et les reconnaît au réimport', () => {
    const ged = ['0 HEAD', '0 @S1@ SOUR', '1 TITL Site familial', '0 @S2@ SOUR', '1 TITL Site familial', '1 AUTH X', '0 TRLR'].join('\n')
    const first = reconcile(empty(), gedcomToRecords(ged, 't').records)
    expect(first.stats.added.sources).toBe(2)
    const again = reconcile(apply(empty(), first.put), gedcomToRecords(ged, 't').records)
    expect(again.stats).toMatchObject({ added: { sources: 0 }, updated: { sources: 0 } })
  })

  it('reconnaît une union à un seul parent par ses enfants', () => {
    const single = DEMO_GEDCOM.replace('0 @F7@ FAM\n1 HUSB @I20@\n', '0 @F7@ FAM\n')
    const tree = apply(empty(), reconcile(empty(), gedcomToRecords(single, 't').records).put)
    const f7 = tree.families.find((f) => f.externalId === '@F7@')!
    expect(f7.partner1Id).toBeUndefined() // le cas testé est bien une union à un seul parent
    const r = reconcile(tree, gedcomToRecords(single.replaceAll('@F7@', '@F700@'), 't').records)
    expect(r.stats.added.families).toBe(0)
  })

  it('reconnaît une union par son couple quand l’identifiant change', () => {
    const tree = apply(empty(), reconcile(empty(), gedcomToRecords(DEMO_GEDCOM, 't').records).put)
    const renumbered = DEMO_GEDCOM.replaceAll('@F1@', '@F100@')
    const r = reconcile(tree, gedcomToRecords(renumbered, 't').records)
    expect(r.stats.added.families).toBe(0)
  })
})

describe('médias MyHeritage', () => {
  const GED = [
    '0 HEAD', '1 SOUR MYHERITAGE', '1 _PROJECT_GUID ABC-123',
    '0 @I1@ INDI', '1 NAME Jean /Test/', '1 _UID U1',
    '1 OBJE', '2 FORM jpg', '2 FILE https://img.example/cut1.jpg', '2 _PRIM Y', '2 _CUTOUT Y', '2 _PARENTRIN MH:P2', '2 _PHOTO_RIN MH:P1',
    '1 OBJE', '2 FORM jpg', '2 FILE https://img.example/photo.jpg', '2 TITL Mariage', '2 _PRIM_CUTOUT Y', '2 _PARENTPHOTO Y', '2 _POSITION 100 50 300 250', '2 _PHOTO_RIN MH:P2',
    '0 @I2@ INDI', '1 NAME Anne /Test/', '1 _UID U2',
    '1 OBJE', '2 FILE https://img.example/photo.jpg', '2 _PARENTPHOTO Y', '2 _POSITION 400 60 600 260', '2 _PHOTO_RIN MH:P2',
    '1 OBJE', '2 FILE C:\\Photos\\local.jpg',
    '0 TRLR',
  ].join('\n')

  it('lit les références, la clé de projet et les zones de visage', () => {
    const { media, report, records } = gedcomToRecords(GED, 't')
    expect(report.sourceKey).toBe('ABC-123')
    expect(report.mediaFiles).toBe(2) // la photo de groupe + le fichier local (le recadrage n'est pas compté)
    expect(media).toHaveLength(4)
    const parent = media.find((m) => m.key === 'MH:P2' && m.personIds[0] === records.persons[0].id)!
    expect(parent).toMatchObject({ title: 'Mariage', cutout: false, primary: true, position: [100, 50, 300, 250] })
  })

  it('télécharge une seule fois la photo partagée, sans les recadrages', () => {
    const { media, records } = gedcomToRecords(GED, 't')
    const { jobs, primary, skippedLocal } = planMediaJobs(media)
    expect(jobs.map((j) => j.key)).toEqual(['MH:P2'])
    expect(skippedLocal).toBe(1)
    const [jean, anne] = records.persons
    expect(jobs[0].people.get(jean.id)).toEqual([100, 50, 300, 250])
    expect(jobs[0].people.get(anne.id)).toEqual([400, 60, 600, 260])
    expect(primary.get(jean.id)).toBe('MH:P2')
  })
})
