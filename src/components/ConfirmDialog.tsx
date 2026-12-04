import { AlertTriangle, HelpCircle } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Modal } from './ui'

export interface ConfirmOptions {
  title: string
  message: ReactNode
  /** Libellé du bouton de validation (par défaut « OK ») */
  confirmLabel?: string
  /** `danger` : action destructive (bouton rouge) */
  tone?: 'danger' | 'primary'
}

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void
}

// une seule fenêtre de confirmation à la fois, affichée par <ConfirmHost />
let show: ((p: Pending) => void) | null = null

/** Remplace window.confirm() par une fenêtre au style de l'application */
export function askConfirm(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (!show) {
      resolve(window.confirm(typeof opts.message === 'string' ? opts.message : opts.title))
      return
    }
    show({ ...opts, resolve })
  })
}

export function ConfirmHost() {
  const { t } = useTranslation()
  const [pending, setPending] = useState<Pending | null>(null)

  useEffect(() => {
    show = (p) => setPending(p)
    return () => { show = null }
  }, [])

  if (!pending) return null
  const close = (ok: boolean) => {
    pending.resolve(ok)
    setPending(null)
  }
  const danger = pending.tone === 'danger'
  const Icon = danger ? AlertTriangle : HelpCircle

  return (
    <Modal
      open
      onClose={() => close(false)}
      title={pending.title}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)}>{t('common.cancel')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>
            {pending.confirmLabel ?? t('common.ok')}
          </Button>
        </>
      }
    >
      <div className="flex gap-4">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${danger ? 'bg-red-100 text-red-600' : 'bg-brand-100 text-brand-700'}`}>
          <Icon size={20} />
        </div>
        <div className="min-w-0 whitespace-pre-line pt-2 text-sm text-stone-700">{pending.message}</div>
      </div>
    </Modal>
  )
}
