import { useTranslation } from 'react-i18next'
import type { ID } from '../db/types'
import { useTree } from '../hooks/treeContext'
import { computeSosa, generationOf } from '../lib/analysis/sosa'
import { Badge } from './ui'

/** Numéro(s) Sosa d'un ancêtre de la personne de départ (rien pour les autres) */
export function SosaBadge({ personId }: { personId: ID }) {
  const { t } = useTranslation()
  const idx = useTree()
  const root = idx.data.tree.homePersonId
  if (!root || !idx.persons.has(root)) return null
  const nums = computeSosa(idx, root).numbers.get(personId)
  if (!nums) return null
  const title = t('sosa.badgeTitle', { generation: generationOf(nums[0]) }) + (nums.length > 1 ? ` · ${t('sosa.implexe')}` : '')
  return (
    <span title={title}>
      <Badge tone="blue">{t('sosa.badge', { numbers: nums.slice(0, 3).join(', ') + (nums.length > 3 ? '…' : '') })}</Badge>
    </span>
  )
}
