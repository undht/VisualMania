import type { OieChapterTheory } from './types';

const THEORY_LOADERS: Record<string, () => Promise<OieChapterTheory>> = {
  'oie_01_expresiones': () => import('./tema01').then((m) => m.TEMA_01_THEORY),
  'oie_02_condicionales': () => import('./tema02').then((m) => m.TEMA_02_THEORY),
  'oie_03_bucles': () => import('./tema03').then((m) => m.TEMA_03_THEORY),
  'oie_04_anidados': () => import('./tema04').then((m) => m.TEMA_04_THEORY),
  'oie_05_char_string': () => import('./tema05').then((m) => m.TEMA_05_THEORY),
  'oie_06_vectores': () => import('./tema06').then((m) => m.TEMA_06_THEORY),
  'oie_07_matrices': () => import('./tema07').then((m) => m.TEMA_07_THEORY),
  'oie_08_funciones': () => import('./tema08').then((m) => m.TEMA_08_THEORY),
  'oie_09_ordenacion': () => import('./tema09').then((m) => m.TEMA_09_THEORY),
  'oie_10_recursividad': () => import('./tema10').then((m) => m.TEMA_10_THEORY),
  'oie_11_busqueda_binaria': () => import('./tema11').then((m) => m.TEMA_11_THEORY),
  'oie_12_set_pair': () => import('./tema12').then((m) => m.TEMA_12_THEORY),
  'oie_13_map': () => import('./tema13').then((m) => m.TEMA_13_THEORY),
};

const theoryCache = new Map<string, OieChapterTheory>();

export function getCachedTheoryForLesson(lessonId: string): OieChapterTheory | null {
  return theoryCache.get(lessonId) ?? null;
}

export async function loadTheoryForLesson(lessonId: string): Promise<OieChapterTheory | null> {
  const hit = theoryCache.get(lessonId);
  if (hit) return hit;
  const loader = THEORY_LOADERS[lessonId];
  if (!loader) return null;
  const loaded = await loader();
  theoryCache.set(lessonId, loaded);
  return loaded;
}

export type { OieChapterTheory, OieTheoryBlock, OieTheorySection } from './types';
