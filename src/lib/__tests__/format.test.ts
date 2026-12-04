import { describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { sexContext } from '../format'

describe('libellé du nom d’usage', () => {
  const label = (sex: 'M' | 'F' | 'U') => i18n.t('person.marriedNameShort', { name: 'Lourdelle', context: sexContext(sex) })

  it('« épouse X » pour une femme, « époux X » pour un homme (et jamais « née », réservé au nom de naissance)', () => {
    expect(label('F')).toBe('épouse Lourdelle')
    expect(label('M')).toBe('époux Lourdelle')
    expect(label('U')).toBe("nom d'usage : Lourdelle")
  })
})
