import type { Language } from '../types/trace';

const EXT_SUFFIX_RE: Record<Language, RegExp> = {
  cpp: /\.(cpp|cc|cxx|c\+\+|hpp|h)$/i,
  python: /\.py$/i,
};

export function sanitizeCodeFilenameBase(language: Language, raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(EXT_SUFFIX_RE[language], '');
  const clean = trimmed
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'solution';
}

export function buildCodeFilename(language: Language, hint?: string): string {
  const ext = language === 'python' ? 'py' : 'cpp';
  return `${sanitizeCodeFilenameBase(language, hint)}.${ext}`;
}

export function suggestCodeFilenameBase(opts: {
  language: Language;
  lastSavedName?: string;
  exerciseId?: string;
  presetId?: string;
  isCustomCode?: boolean;
}): string {
  if (opts.lastSavedName && opts.lastSavedName.trim()) {
    return sanitizeCodeFilenameBase(opts.language, opts.lastSavedName);
  }
  if (opts.exerciseId && opts.exerciseId.trim()) {
    return sanitizeCodeFilenameBase(opts.language, opts.exerciseId);
  }
  if (!opts.isCustomCode && opts.presetId && opts.presetId.trim()) {
    return sanitizeCodeFilenameBase(opts.language, opts.presetId);
  }
  return 'solution';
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
