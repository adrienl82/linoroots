import { RefreshCw, WifiOff, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

/** Le serveur local (Linoroots.cmd / npm start) répond-il ? Le service worker laisse passer ce test. */
async function serverUp(): Promise<boolean> {
  try {
    const r = await fetch(`./favicon.svg?__ping=${Date.now()}`, { cache: 'no-store' })
    return r.ok
  } catch {
    return false
  }
}

/**
 * Bandeaux d'état : application ouverte hors ligne (serveur arrêté, donc ancienne version
 * possible et pas de liste des communes ni de recherches intégrées), ou nouvelle version prête.
 */
export function AppStatus() {
  const { t } = useTranslation()
  const [offline, setOffline] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [update, setUpdate] = useState(false)

  useEffect(() => {
    // seulement pour la version compilée (en développement, le serveur est forcément là)
    if (!import.meta.env.PROD) return
    let alive = true
    const check = async () => {
      const up = await serverUp()
      if (alive) setOffline(!up)
    }
    void check()
    const timer = window.setInterval(check, 30_000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    // une nouvelle version a pris le relais pendant que la page était ouverte
    const hadController = !!navigator.serviceWorker.controller
    const onChange = () => { if (hadController) setUpdate(true) }
    navigator.serviceWorker.addEventListener('controllerchange', onChange)
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onChange)
  }, [])

  if (update) {
    return (
      <div role="status" className="fixed inset-x-0 bottom-4 z-[70] mx-auto flex w-fit max-w-[95vw] items-center gap-3 rounded-xl bg-brand-700 px-4 py-2.5 text-sm text-white shadow-xl">
        <RefreshCw size={16} />
        {t('status.update')}
        <button type="button" className="cursor-pointer rounded-lg bg-white/20 px-3 py-1 font-medium hover:bg-white/30" onClick={() => window.location.reload()}>
          {t('status.reload')}
        </button>
      </div>
    )
  }
  if (offline && !dismissed) {
    return (
      <div role="status" className="fixed inset-x-0 bottom-4 z-[70] mx-auto flex w-fit max-w-[95vw] items-start gap-3 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 shadow-xl ring-1 ring-amber-200">
        <WifiOff size={16} className="mt-0.5 shrink-0" />
        <span>
          <strong>{t('status.offlineTitle')}</strong> {t('status.offlineText')}
        </span>
        <button type="button" aria-label={t('common.close')} className="cursor-pointer text-amber-700 hover:text-amber-900" onClick={() => setDismissed(true)}>
          <X size={16} />
        </button>
      </div>
    )
  }
  return null
}
