const DEFAULT_STANDARD_URL = 'https://visualmania.visualmania.workers.dev';

function resolveStandardUrl(): string | null {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_STANDARD_URL ?? '').trim()
      : '';
  if (raw.toLowerCase() === 'none' || raw.toLowerCase() === 'off') return null;
  return raw || DEFAULT_STANDARD_URL;
}

export const STANDARD_EDITION_URL: string | null = resolveStandardUrl();

export const STANDARD_EDITION_HOST: string = (() => {
  if (!STANDARD_EDITION_URL) return '';
  try {
    return new URL(STANDARD_EDITION_URL, document.baseURI).host;
  } catch {
    return STANDARD_EDITION_URL;
  }
})();
