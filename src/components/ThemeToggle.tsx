import { Monitor, Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTheme, type ThemePref } from '../hooks/useTheme'
import { IconButton } from './ui'

const NEXT: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' }
const ICON = { system: Monitor, light: Sun, dark: Moon }

/** Bascule cyclique : système → clair → sombre */
export function ThemeToggle() {
  const { t } = useTranslation()
  const [pref, setPref] = useTheme()
  const Icon = ICON[pref]
  return (
    <IconButton label={t('theme.label', { mode: t(`theme.${pref}`) })} onClick={() => setPref(NEXT[pref])}>
      <Icon size={18} />
    </IconButton>
  )
}
