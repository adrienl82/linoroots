import { describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { dateYear, formatDate, normalizeDateInput, parseDateInput, yearsBetween } from '../dates'

describe('saisie de dates', () => {
  it.each([
    ['12/03/1890', '12 MAR 1890'],
    ['12 mars 1890', '12 MAR 1890'],
    ['1er mai 1901', '1 MAY 1901'],
    ['mars 1890', 'MAR 1890'],
    ['1890', '1890'],
    ['vers 1850', 'ABT 1850'],
    ['env. 1850', 'ABT 1850'],
    ['~1850', 'ABT 1850'],
    ['avant 1900', 'BEF 1900'],
    ['before 1900', 'BEF 1900'],
    ['après 1900', 'AFT 1900'],
    ['after 1900', 'AFT 1900'],
    ['avril 1890', 'APR 1890'],
    ['entre 1850 et 1860', 'BET 1850 AND 1860'],
    ['de 1914 à 1918', 'FROM 1914 TO 1918'],
    ['calculé 1850', 'CAL 1850'],
    ['estimé 1850', 'EST 1850'],
    ['ABT 1850', 'ABT 1850'],
    ['BET 1 JAN 1850 AND 31 DEC 1855', 'BET 1 JAN 1850 AND 31 DEC 1855'],
    ['1868-03-12', '12 MAR 1868'],
    ['quelque part en hiver', '(quelque part en hiver)'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeDateInput(input)).toBe(expected)
  })

  it('renvoie undefined pour une saisie vide', () => {
    expect(parseDateInput('  ')).toBeUndefined()
  })

  it('rejette des jours/mois impossibles', () => {
    expect(parseDateInput('45/13/1890')?.mod).toBe('text')
  })
})

describe('affichage et calculs', () => {
  const t = i18n.t.bind(i18n)
  it('formate en français et se relit sans perte', () => {
    for (const g of ['12 MAR 1890', 'ABT 1850', 'BET 1850 AND 1860', 'FROM 1914 TO 1918', 'BEF MAY 1900', 'TO 1920', 'FROM 1900']) {
      const shown = formatDate(g, t, 'fr')
      expect(normalizeDateInput(shown), `${g} → « ${shown} »`).toBe(g)
    }
    expect(formatDate('12 MAR 1890', t, 'fr')).toBe('12 mars 1890')
    expect(formatDate('ABT 1850', t, 'fr')).toBe('vers 1850')
  })

  it('calcule années et âges', () => {
    expect(dateYear('BET 1850 AND 1860')).toBe(1855)
    expect(yearsBetween('12 MAR 1868', '1 MAR 1941')).toBe(72)
    expect(yearsBetween('12 MAR 1868', '12 MAR 1941')).toBe(73)
  })
})
