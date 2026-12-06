import es from './es.json';
import en from './en.json';
import type { Locale } from '../types/trace';

const DICTIONARIES: Record<Locale, Record<string, Record<string, string>>> = {
  es,
  en,
};

export function t(
  locale: Locale,
  key: string,
  params?: Record<string, string | number>
): string {
  const [section, ...rest] = key.split('.');
  const entryKey = rest.join('.');
  const dict = DICTIONARIES[locale] ?? DICTIONARIES.es;
  let template = dict[section]?.[entryKey] ?? DICTIONARIES.en[section]?.[entryKey] ?? key;

  if (params) {
    for (const [pKey, pVal] of Object.entries(params)) {
      template = template.replace(new RegExp(`\\{${pKey}\\}`, 'g'), String(pVal));
    }
  }
  return template;
}
