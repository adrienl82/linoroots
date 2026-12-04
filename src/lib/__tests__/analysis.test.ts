import { describe, expect, it } from 'vitest'
import { checkConsistency } from '../analysis/consistency'
import { findDuplicates, jaroWinkler } from '../analysis/duplicates'
import { bloodLabelFr, findRelationship } from '../analysis/relationship'
import { computeStats } from '../analysis/stats'
import { CARD_H, CARD_W, computeLayout } from '../layout'
import { demoIndex } from './fixtures'

describe('calcul de parenté', () => {
  const { idx, P } = demoIndex()
  const rel = (a: string, b: string) => findRelationship(idx, P(a).id, P(b).id)

  it.each([
    ['Michel Lemoine', 'Robert Lemoine', 'père', 1],
    ['Michel Lemoine', 'Auguste Lemoine', 'arrière-grand-père', 3],
    ['Michel Lemoine', 'Catherine Lemoine', 'sœur', 2],
    ['Michel Lemoine', 'Simone Lemoine', 'tante', 3],
    ['Michel Lemoine', 'Philippe Fabre', 'cousin germain', 4],
    ['Michel Lemoine', 'Paul Lemoine', 'grand-oncle', 4],
    ['Robert Lemoine', 'Claude Roux', 'cousin germain', 4],
    ['Michel Lemoine', 'Claude Roux', 'oncle à la mode de Bretagne', 5],
    ['Auguste Lemoine', 'Julien Lemoine', 'arrière-arrière-petit-fils', 4],
  ])('%s → %s : %s', (a, b, label, degree) => {
    const r = rel(a, b)
    expect(r.label).toBe(label)
    expect(r.degree).toBe(degree)
    expect(r.path[0]).toBe(P(a).id)
    expect(r.path[r.path.length - 1]).toBe(P(b).id)
  })

  it('liens par alliance', () => {
    expect(rel('Michel Lemoine', 'Sylvie Duval').label).toBe('épouse')
    expect(rel('Sylvie Duval', 'Robert Lemoine').label).toBe('beau-père')
    expect(rel('Robert Lemoine', 'Sylvie Duval').label).toBe('belle-fille')
    expect(rel('Robert Lemoine', 'André Fabre').label).toBe('beau-frère')
    expect(rel('Michel Lemoine', 'André Fabre').label).toBe('oncle par alliance')
  })

  it('aucun lien', () => {
    expect(rel('Michel Lemoine', 'Auguste Lemoyne').kind).toBe('none')
  })

  it('libellés génériques', () => {
    expect(bloodLabelFr(3, 3, 'F')).toBe('cousine issue de germain')
    expect(bloodLabelFr(4, 4, 'M')).toBe('cousin au 3e degré')
    expect(bloodLabelFr(1, 1, 'M', true)).toBe('demi-frère')
    expect(bloodLabelFr(4, 2, 'M')).toBe('cousin germain, 2 générations au-dessus')
  })
})

describe('cohérence', () => {
  it('détecte l’incohérence volontaire de la démo', () => {
    const { idx, P } = demoIndex()
    const issues = checkConsistency(idx, new Date(2026, 10, 27))
    const bad = issues.find((i) => i.code === 'parentBornAfterChild')
    expect(bad?.personIds).toEqual([P('Lucien Roux').id, P('Claude Roux').id])
    expect(issues.filter((i) => i.severity === 'error')).toHaveLength(1)
  })
})

describe('doublons', () => {
  it('Jaro-Winkler', () => {
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.961, 2)
    expect(jaroWinkler('lemoine', 'lemoyne')).toBeGreaterThan(0.9)
  })

  it('trouve le doublon volontaire et seulement lui', () => {
    const { idx, P } = demoIndex()
    const d = findDuplicates(idx)
    expect(d).toHaveLength(1)
    expect([d[0].a, d[0].b].sort()).toEqual([P('Auguste Lemoine').id, P('Auguste Lemoyne').id].sort())
  })
})

describe('statistiques', () => {
  it('compte et mesure', () => {
    const { idx } = demoIndex()
    const s = computeStats(idx)
    expect(s.persons).toBe(22)
    expect(s.maxGenerations).toBe(5)
    expect(s.earliestBirth).toBe(1868)
    expect(s.topSurnames[0]).toEqual({ name: 'Lemoine', count: 10 })
  })
})

describe('disposition de l’arbre', () => {
  const { idx, P } = demoIndex()

  it('ne superpose aucune carte, à toutes les profondeurs', () => {
    for (const name of ['Michel Lemoine', 'Henri Lemoine', 'Auguste Lemoine', 'Germaine Bernard']) {
      for (const ancestors of [0, 2, 4]) {
        for (const descendants of [0, 2, 4]) for (const collaterals of [false, true]) {
          const l = computeLayout(idx, P(name).id, { ancestors, descendants, siblings: true, collaterals })
          for (let i = 0; i < l.nodes.length; i++) {
            for (let j = i + 1; j < l.nodes.length; j++) {
              const a = l.nodes[i], b = l.nodes[j]
              const overlap = Math.abs(a.x - b.x) < CARD_W && Math.abs(a.y - b.y) < CARD_H
              expect(overlap, `${name} a=${ancestors} d=${descendants} c=${collaterals} : ${a.key} / ${b.key}`).toBe(false)
            }
          }
        }
      }
    }
  })

  it('affiche oncles, tantes et cousins de part et d’autre', () => {
    // Robert : père Henri (frère Paul), mère Madeleine (sœur Germaine, mariée à Lucien, fils Claude)
    const l = computeLayout(idx, P('Robert Lemoine').id, { ancestors: 2, descendants: 1, siblings: true, collaterals: true })
    const node = (n: string) => l.nodes.find((x) => x.personId === P(n).id)
    const paul = node('Paul Lemoine')!, henri = node('Henri Lemoine')!
    const germaine = node('Germaine Bernard')!, madeleine = node('Madeleine Bernard')!, claude = node('Claude Roux')!
    expect(paul.y).toBe(henri.y)
    expect(paul.x).toBeLessThan(henri.x) // côté paternel à gauche
    expect(germaine.x).toBeGreaterThan(madeleine.x) // côté maternel à droite
    expect(node('Lucien Roux')?.role).toBe('spouse')
    expect(claude.y).toBe(node('Robert Lemoine')!.y) // cousin sur la même ligne
    expect(l.edges.some((e) => e.key === 'colF')).toBe(true)
    expect(l.edges.some((e) => e.key === 'upFp')).toBe(false) // remplacé par le peigne de la fratrie
    const off = computeLayout(idx, P('Robert Lemoine').id, { ancestors: 2, descendants: 1, siblings: true })
    expect(off.nodes.some((x) => x.personId === P('Claude Roux').id)).toBe(false)
  })

  it('place parents au-dessus, enfants en dessous, et cases fantômes', () => {
    const l = computeLayout(idx, P('Michel Lemoine').id, { ancestors: 3, descendants: 1, siblings: true })
    const node = (n: string) => l.nodes.find((x) => x.personId === P(n).id)!
    expect(node('Robert Lemoine').y).toBeLessThan(node('Michel Lemoine').y)
    expect(node('Auguste Lemoine').y).toBeLessThan(node('Henri Lemoine').y)
    expect(node('Julien Lemoine').y).toBeGreaterThan(node('Michel Lemoine').y)
    expect(node('Catherine Lemoine').role).toBe('sibling')
    // Odette Martin n'a pas de parents : deux cases « + Ajouter »
    expect(l.nodes.filter((n) => n.ghost?.childId === P('Odette Martin').id)).toHaveLength(2)
  })
})

describe('calcul de parenté en anglais', () => {
  const { idx, P } = demoIndex()
  const en = (a: string, b: string) => findRelationship(idx, P(a).id, P(b).id, 'en').label
  it('produit les termes anglais usuels', () => {
    expect(en('Michel Lemoine', 'Auguste Lemoine')).toBe('great-grandfather')
    expect(en('Michel Lemoine', 'Philippe Fabre')).toBe('first cousin')
    expect(en('Michel Lemoine', 'Claude Roux')).toBe('first cousin once removed')
    expect(en('Michel Lemoine', 'Paul Lemoine')).toBe('great-uncle')
    expect(en('Sylvie Duval', 'Robert Lemoine')).toBe('father-in-law')
    expect(en('Robert Lemoine', 'Sylvie Duval')).toBe('daughter-in-law')
    expect(en('Michel Lemoine', 'Sylvie Duval')).toBe('wife')
  })
})
