export type DesktopLanguage = 'en' | 'zh-TW';

export interface DesktopSettings {
  language: DesktopLanguage;
  openAtLogin: boolean;
}

export function languageFromLocale(locale: string): DesktopLanguage {
  const value = locale.trim().toLowerCase().replace(/_/g, '-');
  if (value === 'zh' || value.startsWith('zh-')) return 'zh-TW';
  return 'en';
}

export function defaultSettings(locale: string): DesktopSettings {
  return { language: languageFromLocale(locale), openAtLogin: false };
}

export function parseSettings(raw: string, locale: string): DesktopSettings {
  const fallback = defaultSettings(locale);
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return fallback;
    const record = parsed as { language?: unknown; openAtLogin?: unknown };
    const language = record.language === 'zh-TW' || record.language === 'en' ? record.language : fallback.language;
    const openAtLogin = record.openAtLogin === true;
    return { language, openAtLogin };
  } catch {
    return fallback;
  }
}
