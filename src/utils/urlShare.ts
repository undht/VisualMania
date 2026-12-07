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
  const { default: lz } = await import('lz-string');
  const json = JSON.stringify(payload);
  const compressed = lz.compressToEncodedURIComponent(json);
  if (compressed.length > 12000 || json.length > 200000) throw new Error('Share too large');
  return `${HASH_PREFIX}${compressed}`;
}

export async function decodeShareHash(
  hash: string
): Promise<SharedWorkspacePayload | null> {
  if (!hash || hash.length > 12004 || !hash.startsWith(HASH_PREFIX)) return null;
  try {
    const { default: lz } = await import('lz-string');
    const raw = hash.slice(HASH_PREFIX.length);
    const json = lz.decompressFromEncodedURIComponent(raw);
    if (!json || json.length > 200000) return null;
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
      s: typeof parsed.s === 'number' && Number.isSafeInteger(parsed.s) ? Math.max(0, parsed.s) : 0,
      p: typeof parsed.p === 'string' ? parsed.p : 'fib_memo',
    };
  } catch {
    return null;
  }
}

export async function shareWorkspaceToUrl(
  payload: SharedWorkspacePayload
): Promise<{ url: string; copied: boolean }> {
  const hash = await encodeShareHash(payload);
  const url = window.location.origin + window.location.pathname + hash;
  try {
    await navigator.clipboard.writeText(url);
    return { url, copied: true };
  } catch {
    return { url, copied: false };
  }
}
