import { useEffect, useState } from 'react'

export type ThemePref = 'system' | 'light' | 'dark'
const KEY = 'linoroots.theme'
const media = () => window.matchMedia('(prefers-color-scheme: dark)')

export function readThemePref(): ThemePref {
  const v = localStorage.getItem(KEY)
  return v === 'light' || v === 'dark' ? v : 'system'
}

export function applyTheme(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && media().matches)
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#171412' : '#1f6f4a')
}

/** Préférence de thème, synchronisée avec le système quand elle vaut « system » */
export function useTheme(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(readThemePref)
  useEffect(() => {
    applyTheme(pref)
    if (pref !== 'system') return
    const mq = media()
    const onChange = () => applyTheme('system')
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [pref])
  const set = (p: ThemePref) => {
    if (p === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, p)
    setPref(p)
  }
  return [pref, set]
}
