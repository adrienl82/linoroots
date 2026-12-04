import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpen, ExternalLink, Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { db } from '../db/db'
import { deleteSource, saveSource } from '../db/repo'
import type { Source } from '../db/types'
import { Button, Card, EmptyState, Field, Input, Modal, Textarea } from '../components/ui'
import { useTree } from '../hooks/treeContext'
import { eventLabel } from '../lib/format'
import { fullName } from '../lib/graph'
import { askConfirm } from '../components/ConfirmDialog'

type Draft = Omit<Source, 'id' | 'treeId' | 'createdAt' | 'updatedAt'>

function SourceForm({ source, onClose }: { source?: Source; onClose: () => void }) {
  const { t } = useTranslation()
  const idx = useTree()
  const [d, setD] = useState<Draft>({
    title: source?.title ?? '', author: source?.author, publication: source?.publication,
    repository: source?.repository, url: source?.url, notes: source?.notes,
  })
  const set = (k: keyof Draft, v: string) => setD((x) => ({ ...x, [k]: v || undefined }))
  const save = async () => {
    await saveSource(idx.data.tree.id, { ...d, title: d.title.trim() }, source?.id)
    onClose()
  }
  const remove = async () => {
    if (source && (await askConfirm({ title: t('confirm.deleteSource'), message: t('sources.confirmDelete'), confirmLabel: t('common.delete'), tone: 'danger' }))) {
      await deleteSource(source.id)
      onClose()
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={source ? t('sources.edit') : t('sources.add')}
      footer={
        <>
          {source && <Button variant="ghost" className="mr-auto text-red-600" onClick={remove}>{t('common.delete')}</Button>}
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={save} disabled={!d.title.trim()}>{t('common.save')}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('sources.fields.title')}>{(id) => <Input id={id} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} autoFocus placeholder={t('sources.titlePlaceholder')} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('sources.fields.author')}>{(id) => <Input id={id} value={d.author ?? ''} onChange={(e) => set('author', e.target.value)} />}</Field>
          <Field label={t('sources.fields.repository')}>{(id) => <Input id={id} value={d.repository ?? ''} onChange={(e) => set('repository', e.target.value)} placeholder={t('sources.repositoryPlaceholder')} />}</Field>
        </div>
        <Field label={t('sources.fields.publication')}>{(id) => <Input id={id} value={d.publication ?? ''} onChange={(e) => set('publication', e.target.value)} />}</Field>
        <Field label={t('sources.fields.url')}>{(id) => <Input id={id} type="url" value={d.url ?? ''} onChange={(e) => set('url', e.target.value)} placeholder="https://" />}</Field>
        <Field label={t('person.notes')}>{(id) => <Textarea id={id} value={d.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />}</Field>
      </div>
    </Modal>
  )
}

export function SourcesPage() {
  const { t } = useTranslation()
  const idx = useTree()
  const treeId = idx.data.tree.id
  const sources = useLiveQuery(() => db.sources.where('treeId').equals(treeId).sortBy('title'), [treeId]) ?? []
  const citations = useLiveQuery(() => db.citations.where('treeId').equals(treeId).toArray(), [treeId]) ?? []
  const [editing, setEditing] = useState<Source | 'new' | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)

  const targetLabel = (c: (typeof citations)[number]) => {
    if (c.targetType === 'person') return { person: idx.person(c.targetId), what: '' }
    if (c.targetType === 'event') {
      const ev = idx.data.events.find((e) => e.id === c.targetId)
      if (!ev) return { what: '?' }
      if (ev.ownerType === 'person') return { person: idx.person(ev.ownerId), what: eventLabel(ev, t) }
      const f = idx.families.get(ev.ownerId)
      return { person: idx.person(f?.partner1Id ?? f?.partner2Id), what: eventLabel(ev, t) }
    }
    const f = idx.families.get(c.targetId)
    return { person: idx.person(f?.partner1Id ?? f?.partner2Id), what: t('family.family') }
  }

  return (
    <div className="mx-auto max-w-4xl p-6">
      <div className="mb-5 flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t('sources.title')}</h1>
        <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing('new')}>{t('sources.add')}</Button>
      </div>
      {sources.length === 0 ? (
        <EmptyState icon={<BookOpen size={44} />} title={t('sources.emptyTitle')}>{t('sources.emptyText')}</EmptyState>
      ) : (
        <div className="space-y-3">
          {sources.map((s) => {
            const cites = citations.filter((c) => c.sourceId === s.id)
            return (
              <Card key={s.id} className="p-4">
                <div className="flex items-start gap-3">
                  <BookOpen size={20} className="mt-0.5 text-stone-400" />
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => setEditing(s)} className="cursor-pointer text-left font-semibold hover:text-brand-700">{s.title}</button>
                    <div className="text-sm text-stone-500">{[s.author, s.publication, s.repository].filter(Boolean).join(' · ')}</div>
                    {s.url && <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline">{s.url} <ExternalLink size={12} /></a>}
                  </div>
                  <button type="button" className="cursor-pointer text-sm text-stone-500 hover:text-brand-700" onClick={() => setOpenId(openId === s.id ? null : s.id)}>
                    {t('sources.citationCount', { count: cites.length })}
                  </button>
                </div>
                {openId === s.id && cites.length > 0 && (
                  <ul className="mt-3 space-y-1 border-t border-stone-100 pt-3 text-sm">
                    {cites.map((c) => {
                      const { person, what } = targetLabel(c)
                      return (
                        <li key={c.id}>
                          {person ? <Link to={`/tree/${treeId}/person/${person.id}`} className="font-medium text-brand-700 hover:underline">{fullName(person)}</Link> : '?'}
                          {what && <span className="text-stone-500"> — {what}</span>}
                          {c.page && <span className="text-stone-500"> · {c.page}</span>}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </Card>
            )
          })}
        </div>
      )}
      {editing && <SourceForm source={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
