import { describe, expect, it } from 'vitest'
import { exportGedcom } from '../gedcom/export'
import { gedcomToRecords } from '../gedcom/import'
import { decodeGedcom, parseGedcom } from '../gedcom/parser'
import { demoIndex } from './fixtures'

describe('parseur GEDCOM', () => {
  it('fusionne CONC / CONT', () => {
    const { records } = parseGedcom('0 @N1@ NOTE Début\n1 CONC  suite\n1 CONT Ligne 2\n0 TRLR')
    expect(records[0].value).toBe('Début suite\nLigne 2')
  })

  it('décode Windows-1252 quand le fichier n’est pas en UTF-8', () => {
    const bytes = new Uint8Array([0x30, 0x20, 0x48, 0x45, 0x41, 0x44, 0x0a, 0x31, 0x20, 0x4e, 0x4f, 0x54, 0x45, 0x20, 0xe9]) // « é » en 1252
    const { text, encoding } = decodeGedcom(bytes.buffer)
    expect(encoding).toBe('Windows-1252')
    expect(text.endsWith('é')).toBe(true)
  })
})

describe('import', () => {
  it('importe l’arbre de démonstration', () => {
    const { report, idx, P } = demoIndex()
    expect(report.counts.persons).toBe(22)
    expect(report.counts.families).toBe(7)
    expect(report.counts.sources).toBe(2)
    const henri = P('Henri Lemoine')
    expect(idx.parents(henri.id).father?.givenNames).toBe('Auguste')
    expect(idx.parents(henri.id).mother?.givenNames).toBe('Marie')
    expect(idx.siblings(henri.id).map((s) => s.person.givenNames).sort()).toEqual(['Jeanne', 'Paul'])
    expect(idx.birth(henri.id)?.date).toBe('4 JUN 1895')
    const lyon = [...idx.places.values()].find((p) => p.name.startsWith('Lyon'))
    expect(lyon?.lat).toBeCloseTo(45.764)
    expect(P('Auguste Lemoine').deceased).toBe(true)
    expect(P('Michel Lemoine').deceased).toBe(false)
  })

  it('gère noms, nom d’épouse et sources de dépôt', () => {
    const ged = [
      '0 HEAD', '0 @I1@ INDI', '1 NAME Marie Anne /Durand/', '2 _MARNM Martin', '1 SEX F',
      '1 BIRT', '2 DATE ABT 1850', '2 SOUR @S1@', '3 PAGE p. 12', '3 QUAY 2',
      '1 EVEN Communion', '2 TYPE Première communion', '1 DEAT Y',
      '0 @S1@ SOUR', '1 TITL Registre', '1 REPO @R1@', '0 @R1@ REPO', '1 NAME AD 69', '0 TRLR',
    ].join('\r\n')
    const { records } = gedcomToRecords(ged, 't')
    const p = records.persons[0]
    expect(p).toMatchObject({ givenNames: 'Marie Anne', surname: 'Durand', marriedName: 'Martin', sex: 'F', deceased: true })
    expect(records.sources[0]).toMatchObject({ title: 'Registre', repository: 'AD 69' })
    expect(records.citations[0]).toMatchObject({ page: 'p. 12', quality: 2, targetType: 'event' })
    const even = records.events.find((e) => e.type === 'EVEN')
    expect(even).toMatchObject({ customType: 'Première communion', description: 'Communion' })
  })
})

describe('export', () => {
  const build = (privatizeLiving = false) => {
    const { records, idx } = demoIndex()
    return exportGedcom({
      tree: idx.data.tree, ...records,
    }, { privatizeLiving, now: new Date(2026, 10, 27) })
  }

  it('produit un GEDCOM 5.5.1 valide en structure', () => {
    const out = build()
    expect(out.startsWith('0 HEAD\r\n')).toBe(true)
    expect(out.trimEnd().endsWith('0 TRLR')).toBe(true)
    expect(out).toContain('1 CHAR UTF-8')
    expect(out).toContain('4 LATI N45.764')
    for (const line of out.trimEnd().split('\r\n')) {
      expect(line, line).toMatch(/^\d+ (@[^@]+@ )?[A-Z_0-9]+( .*)?$/)
      expect(line.length).toBeLessThanOrEqual(255)
    }
  })

  it('aller-retour sans perte des personnes, liens, dates et lieux', () => {
    const before = demoIndex()
    const again = gedcomToRecords(build(), 't2')
    expect(again.records.persons).toHaveLength(before.records.persons.length)
    expect(again.records.families).toHaveLength(before.records.families.length)
    expect(again.records.events).toHaveLength(before.records.events.length)
    expect(again.records.places).toHaveLength(before.records.places.length)
    expect(again.records.citations).toHaveLength(before.records.citations.length)
    const dates = (r: typeof again.records) => r.events.map((e) => e.date ?? '').sort()
    expect(dates(again.records)).toEqual(dates(before.records))
  })

  it('masque les personnes vivantes si demandé', () => {
    const out = build(true)
    expect(out).toContain('1 NAME Vivant /Lemoine/')
    expect(out).not.toContain('14 FEB 1952') // naissance de Michel, vivant
    expect(out).toContain('12 MAR 1868') // Auguste, décédé
  })

  it('découpe les notes longues avec CONC', () => {
    const { records, idx } = demoIndex()
    records.persons[0].notes = 'x'.repeat(600) + '\nfin'
    const out = exportGedcom({ tree: idx.data.tree, ...records })
    expect(out).toMatch(/\r\n2 CONC x+\r\n/)
    expect(out).toContain('2 CONT fin')
    const back = gedcomToRecords(out, 't')
    expect(back.records.persons[0].notes).toBe('x'.repeat(600) + '\nfin')
  })
})
