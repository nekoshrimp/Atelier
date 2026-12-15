import { useCallback } from 'react'
import { useStudioStore } from '@/store/useStudioStore'
import { formatSessionTitle, type Locale } from './i18n'

export function useI18n() {
  const locale = useStudioStore((s) => s.locale)
  const setLocale = useStudioStore((s) => s.setLocale)
  const toggleLocale = useStudioStore((s) => s.toggleLocale)

  const t = useCallback(
    (zh: string, en: string) => (locale === 'en' ? en : zh),
    [locale],
  )

  const sessionTitle = useCallback(
    (title: string) => formatSessionTitle(title, locale),
    [locale],
  )

  return {
    locale: locale as Locale,
    isEn: locale === 'en',
    setLocale,
    toggleLocale,
    t,
    sessionTitle,
  }
}
