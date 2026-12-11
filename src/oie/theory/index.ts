import type { OieChapterTheory } from './types';
import { TEMA_01_THEORY } from './tema01';
import { TEMA_02_THEORY } from './tema02';
import { TEMA_03_THEORY } from './tema03';
import { TEMA_04_THEORY } from './tema04';
import { TEMA_05_THEORY } from './tema05';
import { TEMA_06_THEORY } from './tema06';
import { TEMA_07_THEORY } from './tema07';
import { TEMA_08_THEORY } from './tema08';
import { TEMA_09_THEORY } from './tema09';
import { TEMA_10_THEORY } from './tema10';
import { TEMA_11_THEORY } from './tema11';
import { TEMA_12_THEORY } from './tema12';
import { TEMA_13_THEORY } from './tema13';

const CHAPTER_THEORY: Record<string, OieChapterTheory> = {
  [TEMA_01_THEORY.lessonId]: TEMA_01_THEORY,
  [TEMA_02_THEORY.lessonId]: TEMA_02_THEORY,
  [TEMA_03_THEORY.lessonId]: TEMA_03_THEORY,
  [TEMA_04_THEORY.lessonId]: TEMA_04_THEORY,
  [TEMA_05_THEORY.lessonId]: TEMA_05_THEORY,
  [TEMA_06_THEORY.lessonId]: TEMA_06_THEORY,
  [TEMA_07_THEORY.lessonId]: TEMA_07_THEORY,
  [TEMA_08_THEORY.lessonId]: TEMA_08_THEORY,
  [TEMA_09_THEORY.lessonId]: TEMA_09_THEORY,
  [TEMA_10_THEORY.lessonId]: TEMA_10_THEORY,
  [TEMA_11_THEORY.lessonId]: TEMA_11_THEORY,
  [TEMA_12_THEORY.lessonId]: TEMA_12_THEORY,
  [TEMA_13_THEORY.lessonId]: TEMA_13_THEORY,
};

export function getTheoryForLesson(lessonId: string): OieChapterTheory | null {
  return CHAPTER_THEORY[lessonId] ?? null;
}

export type { OieChapterTheory, OieTheoryBlock, OieTheorySection } from './types';
