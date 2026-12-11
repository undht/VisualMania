export interface OieTestCase {
  name: string;
  stdin: string;
  expectedOutput: string;
}

export interface OieExercise {
  id: string;
  lessonId: string;
  source: string;
  title: string;
  isStar?: boolean;
  statement: string;
  hint: string;
  starterCode: string;
  solutionCode: string;
  cases: OieTestCase[];
  isJudgeInteractive?: boolean;
}
