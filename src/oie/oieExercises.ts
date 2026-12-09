import type { OieExercise } from './exercises/types';
import { TEMA_01_EXERCISES } from './exercises/tema01';
import { TEMA_02_EXERCISES } from './exercises/tema02';
import { TEMA_03_EXERCISES } from './exercises/tema03';
import { TEMA_04_EXERCISES } from './exercises/tema04';
import { TEMA_05_EXERCISES } from './exercises/tema05';
import { TEMA_06_EXERCISES } from './exercises/tema06';
import { TEMA_07_EXERCISES } from './exercises/tema07';
import { TEMA_08_EXERCISES } from './exercises/tema08';
import { TEMA_09_EXERCISES } from './exercises/tema09';
import { TEMA_10_EXERCISES } from './exercises/tema10';
import { TEMA_11_EXERCISES } from './exercises/tema11';
import { TEMA_12_EXERCISES } from './exercises/tema12';
import { TEMA_13_EXERCISES } from './exercises/tema13';

export type { OieExercise, OieTestCase } from './exercises/types';

export const OIE_EXERCISES: OieExercise[] = [
  ...TEMA_01_EXERCISES,
  ...TEMA_02_EXERCISES,
  ...TEMA_03_EXERCISES,
  ...TEMA_04_EXERCISES,
  ...TEMA_05_EXERCISES,
  ...TEMA_06_EXERCISES,
  ...TEMA_07_EXERCISES,
  ...TEMA_08_EXERCISES,
  ...TEMA_09_EXERCISES,
  ...TEMA_10_EXERCISES,
  ...TEMA_11_EXERCISES,
  ...TEMA_12_EXERCISES,
  ...TEMA_13_EXERCISES,
];

export function getExercisesForLesson(lessonId: string): OieExercise[] {
  return OIE_EXERCISES.filter((ex) => ex.lessonId === lessonId);
}
