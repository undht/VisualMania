import type { Language } from '../types/trace';

export function buildCodeFilename(language: Language, hint?: string): string {
  const ext = language === 'python' ? 'py' : 'cpp';
  const clean = (hint ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${clean || 'solution'}.${ext}`;
}

export function downloadSourceCode(
  code: string,
  language: Language,
  hint?: string
): string {
  const filename = buildCodeFilename(language, hint);
  const mime =
    language === 'python'
      ? 'text/x-python;charset=utf-8'
      : 'text/x-c++src;charset=utf-8';
  const blob = new Blob([code], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
