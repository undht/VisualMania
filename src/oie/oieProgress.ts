import { OIE_EXERCISES } from './oieExercises';

export const OIE_SOLVED_KEY = 'vm_oie_solved_v1';
export const OIE_PROGRESS_EVENT = 'vm-oie-progress-changed';

export const MAX_PROGRESS_LENGTH = 16_384;
const VALID_IDS = new Set(OIE_EXERCISES.map((ex) => ex.id));

export function readSolvedMap(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(OIE_SOLVED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === true && VALID_IDS.has(k)) clean[k] = true;
    }
    return clean;
  } catch {
    return {};
  }
}

export function writeSolvedMap(next: Record<string, boolean>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OIE_SOLVED_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(OIE_PROGRESS_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

export function markExerciseSolved(exerciseId: string): Record<string, boolean> {
  const cur = readSolvedMap();
  if (cur[exerciseId]) return cur;
  const next = { ...cur, [exerciseId]: true };
  writeSolvedMap(next);
  return next;
}

export function exportProgressJson(): string {
  const solved = Object.keys(readSolvedMap()).sort();
  return JSON.stringify(
    {
      format: 'visualmania-oie-progress-v1',
      exportedAt: new Date().toISOString(),
      solved,
    },
    null,
    2
  );
}

export function importProgressJson(
  rawText: string
): { ok: true; added: number; total: number } | { ok: false; error: string } {
  if (rawText.length > MAX_PROGRESS_LENGTH) {
    return { ok: false, error: 'El texto supera el límite de 16 384 caracteres.' };
  }
  try {
    const parsed = JSON.parse(rawText.trim()) as unknown;
    let ids: string[] = [];
    if (Array.isArray(parsed)) {
      ids = parsed.filter((x): x is string => typeof x === 'string');
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.solved)) {
        ids = obj.solved.filter((x): x is string => typeof x === 'string');
      } else {
        ids = Object.entries(obj)
          .filter(([, v]) => v === true)
          .map(([k]) => k);
      }
    }
    const valid = ids.filter((id) => VALID_IDS.has(id));
    if (valid.length === 0) {
      return { ok: false, error: 'No se encontraron ejercicios válidos en el archivo o texto.' };
    }
    const current = readSolvedMap();
    let added = 0;
    const merged: Record<string, boolean> = { ...current };
    for (const id of valid) {
      if (!merged[id]) {
        merged[id] = true;
        added++;
      }
    }
    writeSolvedMap(merged);
    return { ok: true, added, total: Object.keys(merged).length };
  } catch {
    return { ok: false, error: 'El formato JSON no es válido.' };
  }
}
