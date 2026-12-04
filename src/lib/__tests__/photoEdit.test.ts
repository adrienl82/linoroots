import { describe, expect, it } from 'vitest'
import { autoLevelsData, DEFAULT_ADJUSTMENTS, isNeutral, sharpenData } from '../photoEdit'

/** Image RGBA à partir d'une liste de gris */
const grays = (vals: number[]) => new Uint8ClampedArray(vals.flatMap((v) => [v, v, v, 255]))

describe('retouche locale', () => {
  it('niveaux automatiques : étire une photo ternie sur toute la plage', () => {
    const vals = Array.from({ length: 1000 }, (_, i) => 80 + (i % 81)) // gris entre 80 et 160
    const d = grays(vals)
    autoLevelsData(d)
    const out = vals.map((_, i) => d[i * 4])
    expect(Math.min(...out)).toBeLessThanOrEqual(2)
    expect(Math.max(...out)).toBeGreaterThanOrEqual(253)
    expect(d[3]).toBe(255) // alpha intact
  })

  it('niveaux automatiques : ne crée pas de dominante sur une photo noir et blanc', () => {
    const d = new Uint8ClampedArray(Array.from({ length: 500 }, (_, i) => {
      const v = 60 + (i % 100)
      return [v, v + 3, v, 255] // très légère différence entre canaux
    }).flat())
    autoLevelsData(d)
    for (let i = 0; i < d.length; i += 4) expect(Math.abs(d[i] - d[i + 1])).toBeLessThan(12)
  })

  it('netteté : accentue l’écart au flou, sans toucher l’alpha', () => {
    const d = new Uint8ClampedArray([100, 100, 100, 255, 200, 200, 200, 255])
    const blur = new Uint8ClampedArray([150, 150, 150, 255, 150, 150, 150, 255])
    sharpenData(d, blur, 1)
    expect([d[0], d[4], d[3], d[7]]).toEqual([50, 250, 255, 255])
  })

  it('reconnaît les réglages neutres', () => {
    expect(isNeutral(DEFAULT_ADJUSTMENTS)).toBe(true)
    expect(isNeutral({ ...DEFAULT_ADJUSTMENTS, crop: undefined })).toBe(true)
    expect(isNeutral({ ...DEFAULT_ADJUSTMENTS, contrast: 5 })).toBe(false)
  })
})
