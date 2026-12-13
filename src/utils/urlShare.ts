import type { Language } from '../types/trace';

export interface SharedWorkspacePayload {
  l: Language;
  c: string;
  i: string;
  s: number;
  p: string;
}

const HASH_PREFIX = '#vm=';
const MAX_JSON = 200000;
const MAX_COMPRESSED = 12000;

// LZ-String URI format: six high-to-low bits per character, low bit first
// within each dictionary code. Stop before appending an oversized phrase.
function decodeBounded(raw: string): string | null {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-';
  let bit = 0;
  const read = (width: number) => {
    let value = 0;
    for (let i = 0; i < width; i++, bit++) {
      if (bit >= raw.length * 6) throw new Error('Truncated share');
      const digit = alphabet.indexOf(raw[Math.floor(bit / 6)]);
      if (digit < 0) throw new Error('Invalid share');
      value |= ((digit >> (5 - bit % 6)) & 1) << i;
    }
    return value;
  };
  const first = read(2);
  if (first > 1) return null;
  let previous = String.fromCharCode(read(first ? 16 : 8));
  const dictionary = ['', '', '', previous];
  const output = [previous];
  let length = 1;
  let width = 3;
  while (true) {
    const code = read(width);
    if (code === 2) return output.join('');
    let phrase: string;
    if (code < 2) {
      phrase = String.fromCharCode(read(code ? 16 : 8));
      dictionary.push(phrase);
    } else if (code === dictionary.length) {
      phrase = previous + previous[0];
    } else {
      if (code > dictionary.length) return null;
      phrase = dictionary[code];
    }
    length += phrase.length;
    if (length > MAX_JSON) return null;
    output.push(phrase);
    dictionary.push(previous + phrase[0]);
    previous = phrase;
    if (dictionary.length >= 2 ** width) width++;
  }
}

export async function encodeShareHash(
  payload: SharedWorkspacePayload
): Promise<string> {
  const json = JSON.stringify(payload);
  if (json.length > MAX_JSON) throw new Error('Share too large');
  const { default: lz } = await import('lz-string');
  const compressed = lz.compressToEncodedURIComponent(json);
  if (compressed.length > MAX_COMPRESSED) throw new Error('Share too large');
  return `${HASH_PREFIX}${compressed}`;
}

export async function decodeShareHash(
  hash: string
): Promise<SharedWorkspacePayload | null> {
  if (!hash || hash.length > HASH_PREFIX.length + MAX_COMPRESSED || !hash.startsWith(HASH_PREFIX)) return null;
  try {
    const raw = hash.slice(HASH_PREFIX.length).replaceAll(' ', '+');
    const json = decodeBounded(raw);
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
