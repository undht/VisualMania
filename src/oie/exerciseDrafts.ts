import { useWorkbenchStore, type TestCaseItem } from '../store/useWorkbenchStore';

interface Draft {
  code: string;
  cases: TestCaseItem[];
  best?: string;
  official?: boolean;
}

const key = (id: string) => 'vm_oie_attempt_v1_' + id;

export function readDraft(id: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(key(id)) || 'null');
    if (typeof d?.code !== 'string' || !Array.isArray(d.cases) ||
        !d.cases.every((c: TestCaseItem) => typeof c?.stdin === 'string' && typeof c.name === 'string')) return null;
    return d;
  } catch {
    return null;
  }
}

export function writeDraft(id: string, draft: Draft) {
  try {
    localStorage.setItem(key(id), JSON.stringify(draft));
  } catch {
    window.dispatchEvent(new Event('vm-storage-error'));
  }
}

export function trackExercise() {
  let timer: ReturnType<typeof setTimeout>;
  const flush = () => {
    clearTimeout(timer);
    const { exerciseId, sharedBackup, code, testCases } = useWorkbenchStore.getState();
    if (exerciseId && !sharedBackup) writeDraft(exerciseId, { ...readDraft(exerciseId), code, cases: testCases });
  };
  const unsubscribe = useWorkbenchStore.subscribe((next, prev) => {
    if (prev.exerciseId && !prev.sharedBackup && (next.exerciseId !== prev.exerciseId || next.sharedBackup)) {
      clearTimeout(timer);
      writeDraft(prev.exerciseId, { ...readDraft(prev.exerciseId), code: prev.code, cases: prev.testCases });
    }
    if (!next.sharedBackup && next.exerciseId &&
        (next.code !== prev.code || next.testCases !== prev.testCases || next.exerciseId !== prev.exerciseId)) {
      clearTimeout(timer);
      timer = setTimeout(flush, 250);
    }
  });
  window.addEventListener('pagehide', flush);
  return () => {
    flush();
    unsubscribe();
    window.removeEventListener('pagehide', flush);
  };
}
