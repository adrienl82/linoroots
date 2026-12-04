import { Undo2 } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { describeGroup, lastChange, subscribeHistory, undoLast } from '../db/history'
import { IconButton } from './ui'

/** Bouton « Annuler la dernière modification » (et raccourci Ctrl+Z hors des champs de saisie) */
export function UndoButton() {
  const { t } = useTranslation()
  const last = useSyncExternalStore(subscribeHistory, lastChange)
  const [done, setDone] = useState(false)

  const summary = last
    ? Object.entries(describeGroup(last)).filter(([k]) => k !== 'trees').map(([k, n]) => t(`undo.tables.${k}`, { count: n })).join(', ')
    : ''

  const undo = async () => {
    if (await undoLast()) {
      setDone(true)
      window.setTimeout(() => setDone(false), 2500)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        void undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="relative flex items-center">
      <IconButton label={last ? t('undo.label', { summary: summary || t('undo.generic') }) : t('undo.nothing')} onClick={undo} disabled={!last}>
        <Undo2 size={18} />
      </IconButton>
      {done && <span className="absolute right-0 top-full z-50 mt-1 whitespace-nowrap rounded-md bg-stone-800 px-2 py-1 text-xs text-stone-50 shadow">{t('undo.done')}</span>}
    </div>
  )
}
