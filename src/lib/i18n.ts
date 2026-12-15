export type Locale = 'zh' | 'en'

export const LOCALE_STORAGE_KEY = 'atelier.locale.v1'

export function detectInitialLocale(): Locale {
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY)
      if (saved === 'zh' || saved === 'en') return saved
    } catch {
      // ignore
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  }
  return 'zh'
}

let activeLocale: Locale = detectInitialLocale()

export function getActiveLocale(): Locale {
  return activeLocale
}

export function applyDomLocale(locale: Locale): void {
  activeLocale = locale
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale)
    } catch {
      // ignore
    }
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN'
    document.title =
      locale === 'en' ? 'Atelier · Image Studio' : 'Atelier · 生图工作台'
  }
}

export function tr(zh: string, en: string, locale: Locale = activeLocale): string {
  return locale === 'en' ? en : zh
}

const DEFAULT_SESSION_TITLES = new Set(['新会话', '新创作会话', 'New Session'])

export function isDefaultSessionTitle(title: string): boolean {
  return DEFAULT_SESSION_TITLES.has(title.trim())
}

export function formatSessionTitle(title: string, locale: Locale = activeLocale): string {
  if (isDefaultSessionTitle(title)) {
    return locale === 'en' ? 'New Session' : '新会话'
  }
  return title
}
