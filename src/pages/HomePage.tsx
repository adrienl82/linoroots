import { useLiveQuery } from 'dexie-react-hooks'
import { FileUp, FlaskConical, Network, Plus, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { db } from '../db/db'
import { createTree, deleteTree } from '../db/repo'
import { Button, Card, EmptyState, Field, IconButton, Input, Modal } from '../components/ui'
import { ImportDialog } from '../components/ImportDialog'
import { ThemeToggle } from '../components/ThemeToggle'
import { LanguageToggle } from '../components/LanguageToggle'
import { createDemoTree } from '../lib/demo'
import { restoreBackup } from '../lib/io'
import { askConfirm } from '../components/ConfirmDialog'

export function HomePage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const trees = useLiveQuery(() => db.trees.orderBy('updatedAt').reverse().toArray()) ?? []
  const counts = useLiveQuery(async () => {
    const out: Record<string, number> = {}
    for (const tr of await db.trees.toArray()) out[tr.id] = await db.persons.where('treeId').equals(tr.id).count()
    return out
  }) ?? {}
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const gedInput = useRef<HTMLInputElement>(null)
  const backupInput = useRef<HTMLInputElement>(null)

  const create = async () => {
    const tree = await createTree(name.trim() || t('home.defaultTreeName'))
    setCreating(false)
    setName('')
    navigate(`/tree/${tree.id}`)
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-8 flex flex-wrap items-center gap-4">
        <img src="./favicon.svg" alt="" className="h-12 w-12" />
        <div className="flex-1">
          <h1 className="text-3xl font-bold tracking-tight">Linoroots</h1>
          <p className="text-stone-500">{t('home.tagline')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LanguageToggle />
          <ThemeToggle />
          <Button icon={<Upload size={16} />} onClick={() => gedInput.current?.click()} disabled={busy}>{t('home.importGedcom')}</Button>
          <Button icon={<FileUp size={16} />} onClick={() => backupInput.current?.click()} disabled={busy}>{t('home.restoreBackup')}</Button>
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>{t('home.newTree')}</Button>
        </div>
        <input
          ref={gedInput}
          type="file"
          accept=".ged,.gedcom,.gramps,.xml,text/plain"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) setImportFile(f)
          }}
        />
        <input
          ref={backupInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) run(async () => navigate(`/tree/${await restoreBackup(f)}`))
          }}
        />
      </header>

      {busy && <div className="mb-4 rounded-lg bg-sky-50 px-4 py-2 text-sm text-sky-800">{t('common.loading')}</div>}
      {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}

      {trees.length === 0 ? (
        <EmptyState icon={<Network size={52} />} title={t('home.emptyTitle')}>
          <p className="mb-4">{t('home.emptyText')}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>{t('home.newTree')}</Button>
            <Button icon={<FlaskConical size={16} />} onClick={() => run(async () => navigate(`/tree/${await createDemoTree()}`))}>{t('home.demo')}</Button>
          </div>
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {trees.map((tr) => (
            <Card key={tr.id} className="group relative transition hover:shadow-md">
              <Link to={`/tree/${tr.id}`} className="block p-5">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-brand-100 text-brand-700"><Network size={20} /></div>
                <div className="text-lg font-semibold">{tr.name}</div>
                <div className="mt-1 text-sm text-stone-500">
                  {t('home.personCount', { count: counts[tr.id] ?? 0 })} · {t('home.updated', { date: new Date(tr.updatedAt).toLocaleDateString(i18n.language) })}
                </div>
              </Link>
              <IconButton
                label={t('common.delete')}
                className="absolute right-3 top-3 opacity-0 group-hover:opacity-100 hover:text-red-600"
                onClick={async () => {
                  if (await askConfirm({ title: t('confirm.deleteTree'), message: t('home.confirmDelete', { name: tr.name }), confirmLabel: t('common.delete'), tone: 'danger' })) {
                    await deleteTree(tr.id)
                  }
                }}
              >
                <Trash2 size={16} />
              </IconButton>
            </Card>
          ))}
          <button
            type="button"
            onClick={() => run(async () => navigate(`/tree/${await createDemoTree()}`))}
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-stone-200 p-5 text-sm text-stone-500 hover:border-brand-300 hover:text-brand-700"
          >
            <FlaskConical size={22} /> {t('home.demo')}
          </button>
        </div>
      )}

      <p className="mt-10 text-center text-xs text-stone-400">{t('home.localNotice')}</p>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title={t('home.newTree')}
        footer={<><Button variant="ghost" onClick={() => setCreating(false)}>{t('common.cancel')}</Button><Button variant="primary" onClick={create}>{t('common.create')}</Button></>}
      >
        <form onSubmit={(e) => { e.preventDefault(); create() }}>
          <Field label={t('home.treeName')}>{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('home.treeNamePlaceholder')} autoFocus />}</Field>
        </form>
      </Modal>

      {importFile && (
        <ImportDialog file={importFile} onClose={() => setImportFile(null)} onOpenTree={(id) => navigate(`/tree/${id}`)} />
      )}
    </div>
  )
}
