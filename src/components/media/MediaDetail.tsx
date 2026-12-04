import { useLiveQuery } from 'dexie-react-hooks'
import { Download, FileText, ScanFace, Sparkles, Star, Trash2, X } from 'lucide-react'
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { db } from '../../db/db'
import { deleteMedia, patchPerson, tagPerson, untag, updateMedia } from '../../db/repo'
import type { ID, MediaTag } from '../../db/types'
import { useTree } from '../../hooks/treeContext'
import { useMediaUrl } from '../../hooks/useTreeData'
import { downloadBlob } from '../../lib/io'
import { detectFaces, mergeBoxes, type FaceBox } from '../../lib/faceDetect'
import { fullName } from '../../lib/graph'
import { Avatar } from '../Avatar'
import { PersonPicker } from '../inputs'
import { Button, Field, IconButton, Input, Modal, Textarea } from '../ui'
import { askConfirm } from '../ConfirmDialog'

type Region = NonNullable<MediaTag['region']>

export function MediaDetail({ mediaId, profilePersonId, onClose }: { mediaId: ID; profilePersonId?: ID; onClose: () => void }) {
  const { t } = useTranslation()
  const idx = useTree()
  const media = useLiveQuery(() => db.media.get(mediaId), [mediaId])
  const tags = useLiveQuery(() => db.mediaTags.where('mediaId').equals(mediaId).toArray(), [mediaId]) ?? []
  const versions = useLiveQuery(() => db.media.where('parentMediaId').equals(mediaId).sortBy('createdAt'), [mediaId]) ?? []
  const [shownId, setShownId] = useState<ID>(mediaId)
  const url = useMediaUrl(shownId, true)
  const navigate = useNavigate()
  const [tagging, setTagging] = useState(false)
  const [draft, setDraft] = useState<Region | null>(null)
  const [faces, setFaces] = useState<FaceBox[] | null>(null)
  const [detecting, setDetecting] = useState(false)
  const [pendingPerson, setPendingPerson] = useState<ID>()
  const [hoverTag, setHoverTag] = useState<ID>()
  const imgBox = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; y: number } | null>(null)

  if (!media) return null
  const isImage = media.mimeType.startsWith('image/')
  const shown = versions.find((v) => v.id === shownId) ?? media
  const isOriginal = shown.id === media.id
  // les zones de visage ne s'affichent que si la version garde le cadrage d'origine
  const showRegions = isOriginal || !!shown.sameFraming

  const rel = (e: ReactPointerEvent) => {
    const r = imgBox.current!.getBoundingClientRect()
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }
  }
  const onDown = (e: ReactPointerEvent) => {
    if (!tagging) return
    e.preventDefault()
    imgBox.current?.setPointerCapture(e.pointerId)
    start.current = rel(e)
    setDraft({ ...start.current, w: 0, h: 0 })
  }
  const onMove = (e: ReactPointerEvent) => {
    if (!tagging || !start.current) return
    const p = rel(e), s = start.current
    setDraft({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) })
  }
  const onUp = () => {
    start.current = null
    if (draft && (draft.w < 0.02 || draft.h < 0.02)) setDraft(null)
  }

  const confirmTag = async () => {
    if (!pendingPerson) return
    await tagPerson(idx.data.tree.id, mediaId, pendingPerson, draft ?? undefined)
    // photo de groupe : on reste en mode identification tant qu'il reste des visages proposés
    const left = faces?.filter((f) => !draft || mergeBoxes([{ ...draft, score: 1 }, f], 0.2).length === 2) ?? []
    setFaces(left.length ? left : null)
    setDraft(null)
    setPendingPerson(undefined)
    if (!left.length) setTagging(false)
  }

  const remove = async () => {
    if (!isOriginal) {
      if (!(await askConfirm({ title: t('confirm.deleteVersion'), message: t('media.confirmDeleteVersion'), confirmLabel: t('common.delete'), tone: 'danger' }))) return
      await deleteMedia(shown.id)
      setShownId(mediaId)
      return
    }
    const message = versions.length ? t('media.confirmDeleteWithVersions', { count: versions.length }) : t('media.confirmDelete')
    if (!(await askConfirm({ title: t('confirm.deleteMedia'), message, confirmLabel: t('common.delete'), tone: 'danger' }))) return
    await deleteMedia(mediaId)
    onClose()
  }

  const profilePerson = idx.person(profilePersonId)

  return (
    <Modal open wide onClose={onClose} title={media.title || media.fileName}>
      <div className="grid gap-5 md:grid-cols-[1fr_280px]">
        <div>
          {isImage && url ? (
            <div
              ref={imgBox}
              className={`relative mx-auto w-fit select-none ${tagging ? 'cursor-crosshair' : ''}`}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
            >
              <img src={url} alt={media.title ?? ''} className="max-h-[60vh] rounded-lg" draggable={false} />
              {showRegions && tags.filter((tg) => tg.region).map((tg) => {
                const r = tg.region!
                const p = idx.person(tg.personId)
                return (
                  <div
                    key={tg.id}
                    className={`pointer-events-none absolute rounded border-2 ${hoverTag === tg.id ? 'border-brand-400 bg-brand-400/15' : 'border-white/80'} shadow`}
                    style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
                  >
                    <span className="absolute left-0 top-full mt-0.5 whitespace-nowrap rounded bg-black/70 px-1.5 py-0.5 text-[11px] text-white">{fullName(p)}</span>
                  </div>
                )
              })}
              {tagging && faces?.map((f, i) => (
                <button
                  key={i}
                  type="button"
                  title={t('media.useFace')}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setDraft({ x: f.x, y: f.y, w: f.w, h: f.h })}
                  className="absolute cursor-pointer rounded border-2 border-dashed border-sky-400 bg-sky-400/10 hover:bg-sky-400/30"
                  style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` }}
                >
                  <span className="absolute -top-5 left-0 rounded bg-sky-500 px-1 text-[11px] text-white">{i + 1}</span>
                </button>
              ))}
              {draft && (
                <div
                  className="pointer-events-none absolute rounded border-2 border-dashed border-brand-400 bg-brand-400/20"
                  style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, width: `${draft.w * 100}%`, height: `${draft.h * 100}%` }}
                />
              )}
            </div>
          ) : (
            <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-lg bg-stone-100 text-stone-500">
              <FileText size={48} />
              {media.fileName}
            </div>
          )}
          {isImage && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {[media, ...versions].map((v, i) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setShownId(v.id)}
                  title={v.edit ?? t('media.original')}
                  className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs ${shownId === v.id ? 'border-brand-500 bg-brand-50 text-brand-800' : 'border-stone-200 text-stone-600 hover:bg-stone-50'}`}
                >
                  {i === 0 ? t('media.original') : t('media.versionN', { n: i })}
                </button>
              ))}
              <Button size="sm" variant="primary" icon={<Sparkles size={14} />} className="ml-auto" onClick={() => { onClose(); navigate(`/tree/${idx.data.tree.id}/media/${media.id}/enhance?from=${shownId}`) }}>
                {t('enhance.open')}
              </Button>
            </div>
          )}
          {!isOriginal && shown.edit && <p className="mt-1 text-xs text-stone-500">{shown.edit}</p>}
        </div>

        <div className="space-y-4">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">{t('media.people')}</h3>
              {isImage && !tagging && showRegions && (
                <Button size="sm" icon={<ScanFace size={14} />} onClick={() => setTagging(true)}>{t('media.tag')}</Button>
              )}
            </div>
            {tagging && (
              <div className="mb-3 space-y-2 rounded-lg bg-brand-50 p-3 text-sm">
                <p className="text-brand-800">{draft ? t('media.tagWho') : t('media.tagHint')}</p>
                {!draft && (
                  <Button size="sm" icon={<ScanFace size={14} />} disabled={detecting} onClick={async () => {
                    setDetecting(true)
                    try {
                      const found = await detectFaces(shown.blob)
                      // on écarte les visages déjà identifiés
                      const known = tags.filter((x) => x.region).map((x) => ({ ...x.region!, score: 1 }))
                      setFaces(found.filter((f) => !known.some((k) => mergeBoxes([k, f], 0.2).length === 1)))
                    } finally {
                      setDetecting(false)
                    }
                  }}>
                    {detecting ? t('media.detecting') : faces ? t('media.facesFound', { count: faces.length }) : t('media.detectFaces')}
                  </Button>
                )}
                <PersonPicker value={pendingPerson} onChange={setPendingPerson} exclude={tags.map((x) => x.personId)} />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => { setTagging(false); setDraft(null); setPendingPerson(undefined); setFaces(null) }}>{t('common.cancel')}</Button>
                  <Button size="sm" variant="primary" disabled={!pendingPerson} onClick={confirmTag}>{t('common.add')}</Button>
                </div>
              </div>
            )}
            {tags.length === 0 && !tagging && <p className="text-sm text-stone-500">{t('media.noTags')}</p>}
            <ul className="space-y-1">
              {tags.map((tg) => {
                const p = idx.person(tg.personId)
                if (!p) return null
                return (
                  <li key={tg.id} className="flex items-center gap-2" onMouseEnter={() => setHoverTag(tg.id)} onMouseLeave={() => setHoverTag(undefined)}>
                    <Avatar person={p} size={28} />
                    <Link to={`/tree/${idx.data.tree.id}/person/${p.id}`} className="min-w-0 flex-1 truncate text-sm hover:text-brand-700" onClick={onClose}>{fullName(p)}</Link>
                    {isImage && p.photoId !== shownId && (
                      <IconButton label={t('media.setProfile')} onClick={() => patchPerson(p.id, { photoId: shownId })}><Star size={14} /></IconButton>
                    )}
                    <IconButton label={t('media.untag')} onClick={() => untag(tg.id)}><X size={14} /></IconButton>
                  </li>
                )
              })}
            </ul>
          </div>

          {profilePerson && isImage && profilePerson.photoId !== shownId && (
            <Button size="sm" className="w-full" icon={<Star size={14} />} onClick={() => patchPerson(profilePerson.id, { photoId: shownId })}>
              {t('media.setProfileFor', { name: profilePerson.givenNames })}
            </Button>
          )}

          <Field label={t('media.title')}>
            {(id) => <Input id={id} defaultValue={media.title ?? ''} onBlur={(e) => updateMedia(mediaId, { title: e.target.value })} />}
          </Field>
          <Field label={t('media.date')}>
            {(id) => <Input id={id} defaultValue={media.date ?? ''} onBlur={(e) => updateMedia(mediaId, { date: e.target.value || undefined })} />}
          </Field>
          <Field label={t('media.description')}>
            {(id) => <Textarea id={id} rows={3} defaultValue={media.description ?? ''} onBlur={(e) => updateMedia(mediaId, { description: e.target.value || undefined })} />}
          </Field>
          <div className="flex gap-2">
            <Button size="sm" icon={<Download size={14} />} onClick={() => downloadBlob(shown.blob, shown.fileName)}>{t('common.download')}</Button>
            <Button size="sm" variant="ghost" className="text-red-600" icon={<Trash2 size={14} />} onClick={remove}>{isOriginal ? t('common.delete') : t('media.deleteVersion')}</Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
