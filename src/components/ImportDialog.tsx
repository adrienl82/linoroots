import { useLiveQuery } from 'dexie-react-hooks'
import { FolderOpen, Info } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db } from '../db/db'
import type { ID } from '../db/types'
import { analyzeGedcomFile, applyGedcom, type ApplyResult, type GedcomAnalysis } from '../lib/io'
import { importGedcomMedia, type MediaImportProgress, type MediaImportResult } from '../lib/mediaImport'
import { ensureWritable, getStorageDir, pickStorageDir, storageDirSupported } from '../lib/storageDir'
import { ImportReportView } from './ImportReportView'
import { Button, Field, Input, Modal, Select } from './ui'

type Step = 'analyzing' | 'ready' | 'importing' | 'media' | 'done' | 'error'

/** Import d'un GEDCOM : nouvel arbre ou mise à jour (sans doublon), puis photos */
export function ImportDialog({
  file, fixedTreeId, onClose, onOpenTree,
}: { file: File; fixedTreeId?: ID; onClose: () => void; onOpenTree?: (id: ID) => void }) {
  const { t } = useTranslation()
  const trees = useLiveQuery(() => db.trees.orderBy('name').toArray()) ?? []
  const [step, setStep] = useState<Step>('analyzing')
  const [analysis, setAnalysis] = useState<GedcomAnalysis>()
  const [target, setTarget] = useState<string>(fixedTreeId ?? 'new')
  const [newName, setNewName] = useState(file.name.replace(/\.ged(com)?$/i, ''))
  const [withMedia, setWithMedia] = useState(true)
  const [copyToDir, setCopyToDir] = useState(false)
  const [dir, setDir] = useState<FileSystemDirectoryHandle>()
  const [progress, setProgress] = useState<MediaImportProgress>()
  const [result, setResult] = useState<ApplyResult>()
  const [mediaResult, setMediaResult] = useState<MediaImportResult>()
  const [error, setError] = useState<string>()
  const abort = useRef<AbortController>(undefined)

  useEffect(() => {
    let cancelled = false
    analyzeGedcomFile(file)
      .then((a) => {
        if (cancelled) return
        setAnalysis(a)
        if (a.report.treeName) setNewName(a.report.treeName)
        if (!fixedTreeId && a.matchingTreeId) setTarget(a.matchingTreeId)
        setWithMedia(a.report.mediaFiles > 0)
        setStep('ready')
      })
      .catch((e) => { setError(String(e)); setStep('error') })
    getStorageDir().then((d) => { if (d) { setDir(d); setCopyToDir(true) } })
    return () => { cancelled = true }
  }, [file, fixedTreeId])

  const run = async () => {
    if (!analysis) return
    // la permission d'écriture doit être demandée pendant le clic
    let writableDir: FileSystemDirectoryHandle | undefined
    if (withMedia && copyToDir && dir && (await ensureWritable(dir, true))) writableDir = dir
    setStep('importing')
    try {
      const res = await applyGedcom(analysis, target === 'new' ? { newTreeName: newName.trim() || undefined } : { treeId: target })
      setResult(res)
      if (withMedia && res.media.length) {
        setStep('media')
        abort.current = new AbortController()
        const tree = await db.trees.get(res.treeId)
        setMediaResult(await importGedcomMedia(res.treeId, res.media, {
          treeName: tree?.name ?? newName, dir: writableDir, onProgress: setProgress, signal: abort.current.signal,
        }))
      }
      setStep('done')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setStep('error')
    }
  }

  const matching = trees.find((x) => x.id === analysis?.matchingTreeId)
  const busy = step === 'importing' || step === 'media'
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0

  return (
    <Modal
      open
      onClose={busy ? () => abort.current?.abort() : onClose}
      title={step === 'done' ? t('import.doneTitle') : t('import.title', { file: file.name })}
      footer={
        step === 'ready' ? (
          <>
            <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
            <Button variant="primary" onClick={run}>{target === 'new' ? t('import.createAction') : t('import.updateAction')}</Button>
          </>
        ) : step === 'done' && result ? (
          <>
            <Button variant="ghost" onClick={onClose}>{t('common.close')}</Button>
            {onOpenTree && <Button variant="primary" onClick={() => onOpenTree(result.treeId)}>{t('import.openTree')}</Button>}
          </>
        ) : step === 'media' ? (
          <Button variant="ghost" onClick={() => abort.current?.abort()}>{t('import.stopMedia')}</Button>
        ) : step === 'error' ? (
          <Button onClick={onClose}>{t('common.close')}</Button>
        ) : undefined
      }
    >
      {step === 'analyzing' && <p className="text-sm text-stone-500">{t('common.loading')}</p>}
      {step === 'error' && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {step === 'ready' && analysis && (
        <div className="space-y-4 text-sm">
          <p className="text-stone-600">
            {t('import.summary', { persons: analysis.report.counts.persons, families: analysis.report.counts.families, media: analysis.report.mediaFiles })}
            {analysis.report.sourceSoftware && <span className="text-stone-400"> · {analysis.report.sourceSoftware}</span>}
          </p>

          {!fixedTreeId && (
            <Field label={t('import.target')}>
              {(id) => (
                <Select id={id} value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="new">{t('import.newTree')}</option>
                  {trees.map((tr) => <option key={tr.id} value={tr.id}>{t('import.updateTree', { name: tr.name })}</option>)}
                </Select>
              )}
            </Field>
          )}
          {target === 'new' && !fixedTreeId && (
            <Field label={t('home.treeName')}>{(id) => <Input id={id} value={newName} onChange={(e) => setNewName(e.target.value)} />}</Field>
          )}
          {matching && target === matching.id && (
            <div className="flex gap-2 rounded-lg bg-brand-50 px-3 py-2 text-brand-800">
              <Info size={16} className="mt-0.5 shrink-0" />
              <span>{t('import.matchHint', { name: matching.name })}</span>
            </div>
          )}
          {target !== 'new' && <p className="text-stone-500">{t('import.updateExplain')}</p>}

          {analysis.report.mediaFiles > 0 && (
            <div className="space-y-2 rounded-lg border border-stone-200 p-3">
              <label className="flex cursor-pointer items-start gap-2">
                <input type="checkbox" checked={withMedia} onChange={(e) => setWithMedia(e.target.checked)} className="mt-0.5 accent-brand-600" />
                <span>
                  {t('import.downloadMedia', { count: analysis.report.mediaFiles })}
                  <span className="block text-xs text-stone-500">{t('import.downloadMediaHint')}</span>
                </span>
              </label>
              {withMedia && storageDirSupported() && (
                <div className="ml-6 space-y-1.5">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={copyToDir} disabled={!dir} onChange={(e) => setCopyToDir(e.target.checked)} className="accent-brand-600" />
                    {dir ? t('import.copyTo', { dir: dir.name }) : t('import.copyToNone')}
                  </label>
                  <Button size="sm" icon={<FolderOpen size={14} />} onClick={async () => {
                    const d = await pickStorageDir()
                    if (d) { setDir(d); setCopyToDir(true) }
                  }}>
                    {dir ? t('import.changeDir') : t('import.chooseDir')}
                  </Button>
                  <p className="text-xs text-stone-500">{t('import.dirHint')}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {step === 'importing' && <p className="text-sm text-stone-500">{t('import.applying')}</p>}

      {step === 'media' && (
        <div className="space-y-2 text-sm">
          <p>{t('import.mediaProgress', { done: progress?.done ?? 0, total: progress?.total ?? 0 })}</p>
          <div className="h-2 overflow-hidden rounded-full bg-stone-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} />
          </div>
          {progress?.current && <p className="truncate text-xs text-stone-500">{progress.current}</p>}
          {!!progress?.failed && <p className="text-xs text-amber-700">{t('import.mediaFailedSoFar', { count: progress.failed })}</p>}
        </div>
      )}

      {step === 'done' && result && (
        <ImportReportView report={result.report} stats={result.stats} media={mediaResult} />
      )}
    </Modal>
  )
}
