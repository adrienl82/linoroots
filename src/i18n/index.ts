import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { en } from './en'
import { fr } from './fr'

export const LANGUAGES = ['fr', 'en'] as const
export type Language = (typeof LANGUAGES)[number]
const KEY = 'linoroots.lang'

/** Langue mémorisée, sinon le français */
function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'fr' || saved === 'en') return saved
  } catch { /* stockage indisponible (tests) */ }
  return 'fr'
}

export function setLanguage(lang: Language) {
  try { localStorage.setItem(KEY, lang) } catch { /* */ }
  void i18n.changeLanguage(lang)
}

i18n.on('languageChanged', (lng) => {
  if (typeof document !== 'undefined') document.documentElement.lang = lng
})

void i18n.use(initReactI18next).init({
  resources: { fr: { translation: fr }, en: { translation: en } },
  lng: initialLanguage(),
  fallbackLng: 'fr',
  interpolation: { escapeValue: false }, // React échappe déjà
  returnNull: false,
})

export default i18n
