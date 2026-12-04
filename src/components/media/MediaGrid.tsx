import { useLiveQuery } from 'dexie-react-hooks'
import { FileText, ImagePlus, Users } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db } from '../../db/db'
import { addMediaFiles } from '../../db/repo'
import type { ID } from '../../db/types'
import { useTree } from '../../hooks/treeContext'
import { useMediaUrl } from '../../hooks/useTreeData'
import { EmptyState } from '../ui'
import { MediaDetail } from './MediaDetail'

function Thumb({ mediaId, onClick }: { mediaId: ID; onClick: () => void }) {
  const url = useMediaUrl(mediaId)
  const info = useLiveQuery(async () => {
    const m = await db.media.get(mediaId)
    const tags = await db.mediaTags.where('mediaId').equals(mediaId).count()
    return m ? { title: m.title, mime: m.mimeType, tags } : null
  }, [mediaId])
  if (!info) return null
  const isImage = info.mime.startsWith('image/')
  return (
    <button type="button" onClick={onClick} className="group relative aspect-square cursor-pointer overflow-hidden rounded-xl border border-stone-200 bg-stone-100">
      {isImage && url
        ? <img src={url} alt={info.title ?? ''} className="h-full w-full object-cover transition group-hover:scale-105" draggable={false} />
        : <div className="flex h-full items-center justify-center text-stone-400"><FileText size={40} /></div>}
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/60 to-transparent px-2 pb-1.5 pt-6 text-left text-xs text-white">
        <span className="min-w-0 flex-1 truncate">{info.title}</span>
        {info.tags > 0 && <span className="flex items-center gap-0.5"><Users size={12} />{info.tags}</span>}
      </div>
    </button>
  )
}

/** Grille de médias avec dépôt de fichiers ; `uploadTagPersonId` identifie d'office la personne sur les nouveaux fichiers */
export function MediaGrid({ mediaIds, profilePersonId, uploadTagPersonId }: { mediaIds: ID[]; profilePersonId?: ID; uploadTagPersonId?: ID }) {
  const { t } = useTranslation()
  const idx = useTree()
  const [open, setOpen] = useState<ID | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const upload = async (files: File[]) => {
    if (!files.length) return
    setBusy(true)
    try {
      await addMediaFiles(idx.data.tree.id, files, uploadTagPersonId)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => { e.preventDefault(); setDragOver(false); upload([...e.dataTransfer.files]) }}
      className={`rounded-2xl transition ${dragOver ? 'bg-brand-50 ring-2 ring-brand-400' : ''}`}
    >
      <input ref={input} type="file" multiple accept="image/*,application/pdf" hidden onChange={(e) => { upload([...(e.target.files ?? [])]); e.target.value = '' }} />
      {mediaIds.length === 0 ? (
        <button type="button" className="block w-full cursor-pointer" onClick={() => input.current?.click()}>
          <EmptyState icon={<ImagePlus size={44} />} title={t('media.emptyTitle')}>{t('media.emptyText')}</EmptyState>
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy}
            className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-stone-300 text-sm text-stone-500 hover:border-brand-400 hover:text-brand-700"
          >
            <ImagePlus size={28} />
            {busy ? t('common.loading') : t('media.upload')}
          </button>
          {mediaIds.map((id) => <Thumb key={id} mediaId={id} onClick={() => setOpen(id)} />)}
        </div>
      )}
      {open && <MediaDetail mediaId={open} profilePersonId={profilePersonId} onClose={() => setOpen(null)} />}
    </div>
  )
}
