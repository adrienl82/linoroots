import { useTranslation } from 'react-i18next'
import type { ImportReport } from '../lib/gedcom/import'
import type { ReconcileStats } from '../lib/gedcom/reconcile'
import type { MediaImportResult } from '../lib/mediaImport'

const KINDS = ['persons', 'families', 'events', 'places', 'sources', 'citations'] as const

export function ImportReportView({
  report, stats, media,
}: { report: ImportReport & { encoding?: string }; stats?: ReconcileStats; media?: MediaImportResult }) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3 text-sm">
      {report.sourceSoftware && <p className="text-stone-500">{t('import.from', { software: report.sourceSoftware })}{report.encoding ? ` · ${report.encoding}` : ''}</p>}
      <table className="w-full">
        <thead className="text-left text-xs uppercase tracking-wide text-stone-500">
          <tr><th className="py-1" /><th className="py-1 text-right">{t('import.added')}</th><th className="py-1 text-right">{t('import.updated')}</th></tr>
        </thead>
        <tbody>
          {KINDS.map((k) => (
            <tr key={k} className="border-t border-stone-100">
              <td className="py-1.5 first-letter:uppercase">{t(`import.counts.${k}`)}</td>
              <td className="py-1.5 text-right tabular-nums font-medium">{stats ? stats.added[k] : report.counts[k]}</td>
              <td className="py-1.5 text-right tabular-nums text-stone-500">{stats ? stats.updated[k] : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {media && (
        <div className="rounded-lg bg-stone-50 px-3 py-2">
          <div className="font-medium">{t('import.mediaTitle')}</div>
          <div className="text-stone-600">
            {t('import.mediaResult', { downloaded: media.downloaded, reused: media.reused, tagged: media.tagged })}
            {media.written > 0 && <> · {t('import.mediaWritten', { count: media.written })}</>}
          </div>
          {media.failed > 0 && <div className="text-amber-700">{t('import.mediaFailed', { count: media.failed })}</div>}
          {media.errors.length > 0 && (
            <details className="mt-1 text-xs text-stone-500">
              <summary className="cursor-pointer">{t('import.details')}</summary>
              <ul className="mt-1 list-disc pl-5">{media.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </details>
          )}
        </div>
      )}
      {report.warnings.length > 0 && (
        <details className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
          <summary className="cursor-pointer font-medium">{t('import.warnings', { count: report.warnings.length })}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {report.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </details>
      )}
    </div>
  )
}
