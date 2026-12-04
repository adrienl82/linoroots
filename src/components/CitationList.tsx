import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpen, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db } from '../db/db'
import { deleteCitation, saveCitation, saveSource } from '../db/repo'
import type { Citation, ID } from '../db/types'
import { useTree } from '../hooks/treeContext'
import { Button, IconButton, Input, Select } from './ui'

const QUALITY = [0, 1, 2, 3] as const

export function CitationList({ targetType, targetId, compact }: { targetType: Citation['targetType']; targetId: ID; compact?: boolean }) {
  const { t } = useTranslation()
  const idx = useTree()
  const treeId = idx.data.tree.id
  const citations = useLiveQuery(() => db.citations.where('targetId').equals(targetId).toArray(), [targetId]) ?? []
  const sources = useLiveQuery(() => db.sources.where('treeId').equals(treeId).sortBy('title'), [treeId]) ?? []
  const [adding, setAdding] = useState(false)
  const [sourceId, setSourceId] = useState<string>('')
  const [newTitle, setNewTitle] = useState('')
  const [page, setPage] = useState('')
  const [quality, setQuality] = useState<string>('')

  const add = async () => {
    let sid = sourceId
    if (sid === '__new') {
      if (!newTitle.trim()) return
      sid = await saveSource(treeId, { title: newTitle.trim() })
    }
    if (!sid) return
    await saveCitation({
      treeId, sourceId: sid, targetType, targetId,
      page: page.trim() || undefined,
      quality: quality === '' ? undefined : (+quality as 0 | 1 | 2 | 3),
    })
    setAdding(false)
    setSourceId('')
    setNewTitle('')
    setPage('')
    setQuality('')
  }

  return (
    <div className="space-y-2">
      {citations.length === 0 && !adding && !compact && <p className="text-sm text-stone-500">{t('sources.none')}</p>}
      {citations.map((c) => {
        const s = sources.find((x) => x.id === c.sourceId)
        return (
          <div key={c.id} className="flex items-start gap-2 rounded-lg bg-stone-50 px-3 py-2 text-sm">
            <BookOpen size={16} className="mt-0.5 shrink-0 text-stone-400" />
            <div className="min-w-0 flex-1">
              <div className="font-medium">{s?.title ?? '?'}</div>
              {c.page && <div className="text-stone-600">{c.page}</div>}
              {c.quality !== undefined && <div className="text-xs text-stone-500">{t(`sources.quality.${c.quality}`)}</div>}
            </div>
            <IconButton label={t('common.delete')} onClick={() => deleteCitation(c.id)}><Trash2 size={14} /></IconButton>
          </div>
        )
      })}
      {adding ? (
        <div className="space-y-2 rounded-lg border border-stone-200 p-3">
          <Select value={sourceId} onChange={(e) => setSourceId(e.target.value)} aria-label={t('sources.source')}>
            <option value="">{t('sources.choose')}</option>
            {sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            <option value="__new">{t('sources.createNew')}</option>
          </Select>
          {sourceId === '__new' && <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder={t('sources.titlePlaceholder')} />}
          <Input value={page} onChange={(e) => setPage(e.target.value)} placeholder={t('sources.pagePlaceholder')} />
          <Select value={quality} onChange={(e) => setQuality(e.target.value)} aria-label={t('sources.qualityLabel')}>
            <option value="">{t('sources.qualityLabel')}</option>
            {QUALITY.map((q) => <option key={q} value={q}>{t(`sources.quality.${q}`)}</option>)}
          </Select>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>{t('common.cancel')}</Button>
            <Button size="sm" variant="primary" onClick={add} disabled={!sourceId}>{t('common.add')}</Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => setAdding(true)}>{t('sources.addCitation')}</Button>
      )}
    </div>
  )
}
