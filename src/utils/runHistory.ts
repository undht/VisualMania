import type { Language } from '../types/trace';

interface Run {
  code: string;
  stdin: string;
  time: number;
}

function key(language: Language, exerciseId?: string) {
  return 'vm_runs_v1_' + (exerciseId || language);
}

export function readRuns(language: Language, exerciseId?: string): Run[] {
  try {
    const data = JSON.parse(localStorage.getItem(key(language, exerciseId)) || '[]');
    return Array.isArray(data) ? data.filter(r => typeof r?.code === 'string' &&
      typeof r.stdin === 'string' && Number.isFinite(r.time)).slice(0, 15) : [];
  } catch {
    return [];
  }
}

export function saveRun(language: Language, code: string, stdin: string, exerciseId?: string) {
  if (typeof window === 'undefined' || !code.trim() || code.length + stdin.length > 100_000) return;
  const previous = readRuns(language, exerciseId);
  if (previous[0]?.code === code && previous[0]?.stdin === stdin) return;
  const runs = [{ code, stdin, time: Date.now() }, ...previous].slice(0, 15);
  while (runs.length > 1 && JSON.stringify(runs).length > 160_000) runs.pop();
  try {
    localStorage.setItem(key(language, exerciseId), JSON.stringify(runs));
  } catch {
    window.dispatchEvent(new Event('vm-storage-error'));
  }
}
