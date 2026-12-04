import { describe, expect, it } from 'vitest'
import { proposeChanges } from '../externalApply'
import { compatibility, criteriaFor, isoToGedcom, SEARCH_SITES, type ExternalRecord } from '../externalSearch'
import { demoIndex } from './fixtures'

const rec = (p: Partial<ExternalRecord>): ExternalRecord => ({
  provider: 'matchid', id: 'x', given: 'Robert', surname: 'Lemoine', sex: 'M',
  birth: { date: '11 JAN 1923', place: 'Marseille (13)' }, death: { date: '7 NOV 2004', place: 'Marseille (13)' },
  url: 'https://deces.matchid.io/id/x', ...p,
})

describe('recherche externe', () => {
  it('convertit les dates des bases externes', () => {
    expect(isoToGedcom('19780315')).toBe('15 MAR 1978')
    expect(isoToGedcom('1820-00-00')).toBe('1820')
    expect(isoToGedcom('1901-06-00')).toBe('JUN 1901')
    expect(isoToGedcom('0000-00-00')).toBeUndefined()
    expect(isoToGedcom(undefined)).toBeUndefined()
  })

  it('évalue la correspondance avec la fiche', () => {
    const { idx, P } = demoIndex()
    const c = criteriaFor(idx, P('Robert Lemoine').id)
    expect(c).toMatchObject({ given: 'Robert', surname: 'Lemoine', birthYear: 1923, deathYear: 2004, birthPlace: 'Marseille' })
    expect(compatibility(c, rec({})).level).toBe('high')
    const other = compatibility(c, rec({ birth: { date: '1950' }, death: { date: '2020' } }))
    expect(other.level).toBe('low')
    expect(other.conflicts).toEqual(['birthYear', 'deathYear'])
    expect(compatibility(c, rec({ sex: 'F' })).conflicts).toContain('sex')
  })

  it('ne propose que les informations manquantes', () => {
    const { idx, P } = demoIndex()
    // Lucien Roux : naissance connue (1935, Grenoble), décès inconnu
    const changes = proposeChanges(idx, P('Lucien Roux').id, rec({ birth: { date: '2 MAY 1905', place: 'Grenoble (38)' }, death: { date: '9 SEP 1980', place: 'Grenoble (38)' } }))
    expect(changes).toEqual([
      { type: 'DEAT', field: 'date', value: '9 SEP 1980' },
      { type: 'DEAT', field: 'place', value: 'Grenoble (38)' },
    ])
  })

  it('génère des liens de recherche pré-remplis', () => {
    const { idx, P } = demoIndex()
    const c = criteriaFor(idx, P('Robert Lemoine').id)
    const urls = Object.fromEntries(SEARCH_SITES.map((s) => [s.id, s.url(c)]))
    expect(urls.geneanet).toContain('nom=Lemoine')
    expect(urls.geneanet).toContain('from=1918')
    expect(urls.familysearch).toContain('q.surname=Lemoine')
    expect(urls.familysearch).toContain('q.birthLikeDate.from=1921')
    expect(urls.ancestry).toContain('name=Robert_Lemoine')
    expect(urls.myheritage).toContain('fn.Robert+ln.Lemoine')
    for (const u of Object.values(urls)) expect(() => new URL(u)).not.toThrow()
  })
})
