import { Download, FolderOpen, HardDrive, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { requestPersistentStorage } from '../db/db'
import { deleteTree, updateTree } from '../db/repo'
import { ImportDialog } from '../components/ImportDialog'
import { Button, Card, Field, Input, Select, Textarea } from '../components/ui'
import { useTree } from '../hooks/treeContext'
import { buildBackup, buildGedcom, downloadBlob, safeFileName } from '../lib/io'
import { copyTreeMediaToDir } from '../lib/mediaImport'
import { ensureWritable, getStorageDir, pickStorageDir, storageDirSupported } from '../lib/storageDir'
import { getAutoBackupSettings, onAutoBackupStatus, runAutoBackup, setAutoBackupEnabled, type AutoBackupStatus } from '../lib/autoBackup'
import { askConfirm } from '../components/ConfirmDialog'

export function SettingsPage() {
  const { t, i18n } = useTranslation()
  const idx = useTree()
  const navigate = useNavigate()
  const tree = idx.data.tree
  const [privatize, setPrivatize] = useState(true)
  const [gedcomVersion, setGedcomVersion] = useState<'5.5.1' | '7.0'>('5.5.1')
  const [busy, setBusy] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [usage, setUsage] = useState<string>()
  const [dir, setDir] = useState<FileSystemDirectoryHandle>()
  const [copied, setCopied] = useState<number | null>(null)
  const [autoEnabled, setAutoEnabled] = useState(false)
  const [autoStatus, setAutoStatus] = useState<AutoBackupStatus>('disabled')
  const [autoResult, setAutoResult] = useState<{ written: string[] } | null>(null)
  const [lastRun, setLastRun] = useState<number>()
  useEffect(() => { const off = onAutoBackupStatus(setAutoStatus); return () => { off() } }, [])
  useEffect(() => {
    getAutoBackupSettings().then((s) => { setAutoEnabled(s.enabled); setLastRun(s.lastRun[tree.id]) })
  }, [tree.id, autoResult])
  const gedInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    getStorageDir().then(setDir)
    navigator.storage?.persisted?.().then(setPersisted)
    navigator.storage?.estimate?.().then((e) => {
      if (e.usage !== undefined) setUsage(`${(e.usage / 1024 / 1024).toFixed(1)} Mo`)
    })
  }, [])

  const stamp = new Date().toISOString().slice(0, 10)
  const exportGed = async () => {
    setBusy(true)
    try {
      const text = await buildGedcom(tree.id, { privatizeLiving: privatize, gedcomVersion })
      downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), `${safeFileName(tree.name)}-${stamp}.ged`)
    } finally {
      setBusy(false)
    }
  }
  const exportBackup = async () => {
    setBusy(true)
    try {
      downloadBlob(await buildBackup(tree.id), `${safeFileName(tree.name)}-sauvegarde-${stamp}.json`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6">
      <h1 className="text-2xl font-bold">{t('settings.title')}</h1>

      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t('settings.general')}</h2>
        <Field label={t('home.treeName')}>
          {(id) => <Input id={id} defaultValue={tree.name} onBlur={(e) => e.target.value.trim() && updateTree(tree.id, { name: e.target.value.trim() })} />}
        </Field>
        <Field label={t('settings.description')}>
          {(id) => <Textarea id={id} rows={3} defaultValue={tree.description ?? ''} onBlur={(e) => updateTree(tree.id, { description: e.target.value || undefined })} />}
        </Field>
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t('settings.gedcom')}</h2>
        <p className="text-sm text-stone-500">{t('settings.gedcomText')}</p>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={privatize} onChange={(e) => setPrivatize(e.target.checked)} className="accent-brand-600" />
          {t('settings.privatize')}
        </label>
        <label className="flex items-center gap-2 text-sm">
          {t('settings.gedcomVersion')}
          <Select value={gedcomVersion} onChange={(e) => setGedcomVersion(e.target.value as '5.5.1' | '7.0')} className="w-auto! py-1!">
            <option value="5.5.1">{t('settings.gedcom551')}</option>
            <option value="7.0">{t('settings.gedcom7')}</option>
          </Select>
        </label>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<Download size={16} />} onClick={exportGed} disabled={busy}>{t('settings.exportGedcom')}</Button>
          <Button icon={<Upload size={16} />} onClick={() => gedInput.current?.click()} disabled={busy}>{t('settings.importIntoTree')}</Button>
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
        </div>
        <p className="text-xs text-stone-500">{t('settings.reimportHint')}</p>
      </Card>

      {storageDirSupported() && (
        <Card className="space-y-3 p-5">
          <h2 className="flex items-center gap-2 font-semibold"><FolderOpen size={18} /> {t('settings.storageDir')}</h2>
          <p className="text-sm text-stone-500">{t('settings.storageDirText')}</p>
          <p className="text-sm">{dir ? t('settings.storageDirCurrent', { dir: dir.name }) : t('settings.storageDirNone')}</p>
          <div className="flex flex-wrap gap-2">
            <Button icon={<FolderOpen size={16} />} onClick={async () => { const d = await pickStorageDir(); if (d) setDir(d) }}>
              {dir ? t('import.changeDir') : t('import.chooseDir')}
            </Button>
            {dir && (
              <Button
                disabled={busy}
                onClick={async () => {
                  if (!(await ensureWritable(dir, true))) return
                  setBusy(true)
                  try {
                    const n = await copyTreeMediaToDir(tree.id, tree.name, dir)
                    setCopied(n)
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                {t('settings.copyAllMedia')}
              </Button>
            )}
          </div>
          {copied !== null && <p className="text-sm text-brand-700">{t('settings.copiedMedia', { count: copied })}</p>}

          <div className="space-y-2 border-t border-stone-200 pt-3">
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="checkbox" checked={autoEnabled} disabled={!dir} className="mt-0.5 accent-brand-600"
                onChange={async (e) => {
                  await setAutoBackupEnabled(e.target.checked)
                  setAutoEnabled(e.target.checked)
                  if (e.target.checked) setAutoResult(await runAutoBackup({ prompt: true, force: true }))
                }} />
              <span>
                <span className="font-medium">{t('settings.autoBackup')}</span>
                <span className="block text-xs text-stone-500">{t('settings.autoBackupHint')}</span>
              </span>
            </label>
            {autoEnabled && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className={autoStatus === 'ok' ? 'text-brand-700' : autoStatus === 'disabled' ? 'text-stone-500' : 'text-amber-700'}>
                  {t(`settings.autoStatus.${autoStatus}`)}
                  {lastRun && autoStatus === 'ok' ? ` · ${t('settings.lastBackup', { date: new Date(lastRun).toLocaleString(i18n.language) })}` : ''}
                </span>
                <Button size="sm" disabled={busy} onClick={async () => setAutoResult(await runAutoBackup({ prompt: true, force: true }))}>
                  {autoStatus === 'noPermission' ? t('settings.allowFolder') : t('settings.backupNow')}
                </Button>
              </div>
            )}
            {autoResult?.written.length ? <p className="text-xs text-stone-500">{t('settings.backupWritten', { files: autoResult.written.join(', ') })}</p> : null}
          </div>
        </Card>
      )}

      {importFile && <ImportDialog file={importFile} fixedTreeId={tree.id} onClose={() => setImportFile(null)} />}

      <Card className="space-y-3 p-5">
        <h2 className="flex items-center gap-2 font-semibold"><HardDrive size={18} /> {t('settings.backup')}</h2>
        <p className="text-sm text-stone-500">{t('settings.backupText')}</p>
        <Button icon={<Download size={16} />} onClick={exportBackup} disabled={busy}>{t('settings.downloadBackup')}</Button>
        <div className="text-sm text-stone-600">
          {usage && <span>{t('settings.usage', { usage })} · </span>}
          {persisted ? t('settings.persisted') : (
            <>
              {t('settings.notPersisted')}{' '}
              <button type="button" className="cursor-pointer text-brand-700 underline" onClick={async () => setPersisted(await requestPersistentStorage())}>
                {t('settings.requestPersist')}
              </button>
            </>
          )}
        </div>
      </Card>

      <Card className="space-y-3 border-red-200 p-5">
        <h2 className="font-semibold text-red-700">{t('settings.danger')}</h2>
        <Button
          variant="danger"
          icon={<Trash2 size={16} />}
          onClick={async () => {
            if (!(await askConfirm({ title: t('confirm.deleteTree'), message: t('home.confirmDelete', { name: tree.name }), confirmLabel: t('common.delete'), tone: 'danger' }))) return
            await deleteTree(tree.id)
            navigate('/')
          }}
        >
          {t('settings.deleteTree')}
        </Button>
      </Card>
    </div>
  )
}
