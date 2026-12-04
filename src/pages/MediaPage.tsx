import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db } from '../db/db'
import { MediaGrid } from '../components/media/MediaGrid'
import { Select } from '../components/ui'
import { useTree } from '../hooks/treeContext'

export function MediaPage() {
  const { t } = useTranslation()
  const idx = useTree()
  const treeId = idx.data.tree.id
  const [filter, setFilter] = useState<'all' | 'untagged'>('all')
  const ids = useLiveQuery(async () => {
    // photos d'origine seulement (les versions améliorées s'ouvrent depuis leur originale)
    const keys = await db.media.where('treeId').equals(treeId).filter((m) => !m.parentMediaId).primaryKeys()
    if (filter === 'all') return keys.reverse()
    const tagged = new Set((await db.mediaTags.where('treeId').equals(treeId).toArray()).map((x) => x.mediaId))
    return keys.filter((k) => !tagged.has(k)).reverse()
  }, [treeId, filter]) ?? []

  return (
    <div className="mx-auto max-w-6xl p-6">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-bold">{t('media.title_page')} <span className="text-base font-normal text-stone-400">({ids.length})</span></h1>
        <Select value={filter} onChange={(e) => setFilter(e.target.value as 'all' | 'untagged')} className="w-auto!" aria-label={t('media.filter')}>
          <option value="all">{t('media.filterAll')}</option>
          <option value="untagged">{t('media.filterUntagged')}</option>
        </Select>
      </div>
      <MediaGrid mediaIds={ids} />
    </div>
  )
}
