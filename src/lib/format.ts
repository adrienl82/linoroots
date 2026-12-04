import type { EventType, ID, LifeEvent, Sex } from '../db/types'
import { formatYear, type Translate } from './dates'
import type { TreeIndex } from './graph'

/** « 1850 – 1920 », « 1850 – », « v. 1850 – † » */
export function lifespan(idx: TreeIndex, id: ID, t: Translate): string {
  const p = idx.person(id)
  const b = formatYear(idx.birth(id)?.date, t)
  const d = formatYear(idx.death(id)?.date, t)
  if (!b && !d) return p?.deceased ? t('person.deceasedShort') : ''
  if (!d) return p?.deceased ? `${b} – †` : `${b} –`
  return `${b || '?'} – ${d}`
}

export function eventLabel(e: Pick<LifeEvent, 'type' | 'customType'>, t: Translate): string {
  if (e.type === 'EVEN' && e.customType) return e.customType
  return t(`events.${e.type as EventType}`)
}

/** Contexte i18next pour les libellés accordés selon le sexe (clé_female / clé_male) */
export function sexContext(sex: Sex): 'female' | 'male' | undefined {
  return sex === 'F' ? 'female' : sex === 'M' ? 'male' : undefined
}
