import { useTranslation } from 'react-i18next'
import { setLanguage } from '../i18n'

/** Bascule français ↔ anglais */
export function LanguageToggle() {
  const { t, i18n } = useTranslation()
  return (
    <button
      type="button"
      title={t('lang.label')}
      aria-label={t('lang.label')}
      onClick={() => setLanguage(i18n.language === 'en' ? 'fr' : 'en')}
      className="cursor-pointer rounded-lg px-2 py-1.5 text-xs font-semibold text-stone-600 hover:bg-stone-100 hover:text-stone-900"
    >
      {t('lang.short')}
    </button>
  )
}
