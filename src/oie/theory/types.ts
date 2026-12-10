export type OieTheoryBlock =
  | { kind: 'paragraph'; text: string }
  | {
      kind: 'code';
      title?: string;
      code: string;
      stdin?: string;
      caption?: string;
    }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'list'; items: string[]; ordered?: boolean }
  | {
      kind: 'callout';
      variant: 'info' | 'warning' | 'tip';
      title?: string;
      text: string;
    };

export interface OieTheorySection {
  id: string;
  title: string;
  blocks: OieTheoryBlock[];
}

export interface OieChapterTheory {
  lessonId: string;
  intro: string;
  sections: OieTheorySection[];
}
