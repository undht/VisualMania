import type { OieExercise } from './oieExercises';

export const OIE_ACTIVE_EXERCISE_EVENT = 'vm-oie-active-exercise';

let currentExercise: OieExercise | null = null;

export function getActiveOieExercise(): OieExercise | null {
  return currentExercise;
}

export function setActiveOieExercise(ex: OieExercise | null): void {
  if (currentExercise?.id === ex?.id) return;
  currentExercise = ex;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<OieExercise | null>(OIE_ACTIVE_EXERCISE_EVENT, { detail: ex })
    );
  }
}

export interface ExerciseHintItem {
  label: string;
  headline: string;
  text: string;
}

function compactSample(s: string, maxLen = 42): string {
  const flat = s.trim().replace(/\s*\n\s*/g, ' / ');
  return flat.length > maxLen ? flat.slice(0, maxLen - 1) + '…' : flat;
}

function buildCodeCheckHint(ex: OieExercise, userCode: string): ExerciseHintItem {
  const sol = ex.solutionCode;
  const code = userCode || '';
  const cleanCode = code.replace(/\/\/.*$/gm, '');

  const missingTools: string[] = [];
  if (/\blong\s+long\b/.test(sol) && !/\blong\s+long\b/.test(cleanCode)) {
    missingTools.push('usa long long porque los números pueden superar el límite de int');
  }
  if (/\bdouble\b/.test(sol) && !/\b(double|float)\b/.test(cleanCode)) {
    missingTools.push('usa double para no perder decimales');
  }
  if (/\bgetline\s*\(/.test(sol) && !/\bgetline\s*\(/.test(cleanCode)) {
    missingTools.push('usa getline(cin, ...) si la entrada tiene espacios (con cin.ignore() tras un >>)');
  }
  if (/\bvector\s*<\s*vector\s*</.test(sol) && !/\bvector\s*<\s*vector\s*</.test(cleanCode)) {
    missingTools.push('guarda el tablero o tabla en una matriz vector<vector<...>>');
  } else if (/\bvector\s*</.test(sol) && !/\bvector\s*</.test(cleanCode)) {
    missingTools.push('necesitas un vector<...> para almacenar los datos');
  }
  if (/\bsort\s*\(/.test(sol) && !/\bsort\s*\(/.test(cleanCode)) {
    missingTools.push('ordena primero con sort(v.begin(), v.end())');
  }
  if (/\bset\s*</.test(sol) && !/\bset\s*</.test(cleanCode)) {
    missingTools.push('un set<...> te evita duplicados y mantiene el orden');
  }
  if (/\bmap\s*</.test(sol) && !/\bmap\s*</.test(cleanCode)) {
    missingTools.push('un map<clave, valor> te permite contar o asociar cada elemento');
  }
  if (/\bpair\s*</.test(sol) && !/\bpair\s*</.test(cleanCode)) {
    missingTools.push('agrupa cada pareja de valores con pair<..., ...>');
  }
  if (/\b(tolower|toupper)\s*\(/.test(sol) && !/\b(tolower|toupper)\s*\(/.test(cleanCode)) {
    missingTools.push('normaliza mayúsculas y minúsculas con tolower() o toupper()');
  }
  if (/\bwhile\s*\(/.test(sol) && !/\b(while|for)\s*\(/.test(cleanCode)) {
    missingTools.push('usa un bucle while o for para repetir el proceso');
  } else if (/\bfor\s*\(/.test(sol) && !/\b(for|while)\s*\(/.test(cleanCode)) {
    missingTools.push('necesitas un bucle for para recorrer los elementos');
  }

  if (!/\bcout\s*<</.test(cleanCode)) {
    missingTools.push('añade cout << ... << endl; para mostrar la respuesta');
  }

  if (missingTools.length > 0) {
    const picked = missingTools.slice(0, 2);
    const body =
      picked.length === 1
        ? `Revisando tu código actual: ${picked[0]}.`
        : `Revisando tu código actual: ${picked[0]}; además, ${picked[1]}.`;
    return {
      label: 'Revisión de código',
      headline: `${ex.title} — qué te falta probar`,
      text: body,
    };
  }

  // User already has the main tools — give a concrete verification checklist
  const usesMod = /%/.test(sol);
  const usesIf = /\bif\s*\(/.test(sol);
  const extraTip = usesMod
    ? 'Revisa bien los restos (%) y las divisiones enteras para no perder precisión ni desbordar.'
    : usesIf
    ? 'Comprueba las condiciones de tus if (por ejemplo < frente a <=, y == frente a =).'
    : 'Comprueba el orden en que lees las variables con cin y el formato exacto de cout.';

  return {
    label: 'Detalle clave',
    headline: `${ex.title} — afina la lógica`,
    text: `Ya tienes la estructura principal en el editor. ${extraTip}`,
  };
}

export function buildExerciseHints(ex: OieExercise, userCode: string): ExerciseHintItem[] {
  const hints: ExerciseHintItem[] = [
    {
      label: 'Idea clave',
      headline: `${ex.title} — enfoque`,
      text: ex.hint,
    },
    buildCodeCheckHint(ex, userCode),
  ];

  const c0 = ex.cases[0];
  if (c0) {
    hints.push({
      label: 'Caso de ejemplo',
      headline: `Traza manual · ${c0.name}`,
      text: `Con entrada "${compactSample(c0.stdin)}" tu programa debe imprimir exactamente "${compactSample(c0.expectedOutput)}". Cuida mayúsculas, espacios y saltos de línea.`,
    });
  }

  const c1 = ex.cases[1];
  if (c1) {
    hints.push({
      label: 'Otro caso',
      headline: `Comprueba también · ${c1.name}`,
      text: `Verifica tu lógica con "${compactSample(c1.stdin)}" -> debe salir "${compactSample(c1.expectedOutput)}". Si falla aquí, ábrelo en el Visualizador paso a paso.`,
    });
  }

  return hints;
}
