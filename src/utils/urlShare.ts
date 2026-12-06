import type { Language } from '../types/trace';

export interface SharedWorkspacePayload {
  l: Language;
  c: string;
  i: string;
  s: number;
  p: string;
}

const HASH_PREFIX = '#vm=';

export async function encodeShareHash(
  payload: SharedWorkspacePayload
): Promise<string> {
  const lz = await import('lz-string');
  const json = JSON.stringify(payload);
  const compressed = lz.compressToEncodedURIComponent(json);
  return `${HASH_PREFIX}${compressed}`;
}

export async function decodeShareHash(
  hash: string
): Promise<SharedWorkspacePayload | null> {
  if (!hash || !hash.startsWith(HASH_PREFIX)) return null;
  try {
    const lz = await import('lz-string');
    const raw = hash.slice(HASH_PREFIX.length);
    const json = lz.decompressFromEncodedURIComponent(raw);
    if (!json) return null;
    const parsed = JSON.parse(json) as Partial<SharedWorkspacePayload>;
    if (
      (parsed.l !== 'cpp' && parsed.l !== 'python') ||
      typeof parsed.c !== 'string' ||
      typeof parsed.i !== 'string'
    ) {
      return null;
    }
    return {
      l: parsed.l,
      c: parsed.c,
      i: parsed.i,
      s: typeof parsed.s === 'number' ? parsed.s : 0,
      p: typeof parsed.p === 'string' ? parsed.p : 'fib_memo',
    };
  } catch {
    return null;
  }
}

export async function shareWorkspaceToUrl(
  payload: SharedWorkspacePayload
): Promise<string> {
  const hash = await encodeShareHash(payload);
  window.history.replaceState(null, '', hash);
  const fullUrl = `${window.location.origin}${window.location.pathname}${hash}`;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(fullUrl);
    } catch {
      // Clipboard may be blocked in non-HTTPS contexts; URL hash is still updated
    }
  }
  return fullUrl;
}
