import type { TracePayload } from '../types/trace';
import { resolveStepState } from '../types/traceHelpers';
import type { CatPose } from './OieCatMascot';

export interface StepExplanation {
  badge: string;
  headline: string;
  detail: string;
  pose: CatPose;
}

function getSourceLine(trace: TracePayload, lineNum: number): string {
  const lines = trace.sourceCode.split('\n');
  return (lines[lineNum - 1] ?? '').trim();
}

function extractParenCondition(srcLine: string): string | null {
  const m = srcLine.match(/\b(?:if|while|for)\s*\((.*)\)/);
  if (!m) return null;
  let inner = m[1].trim();
  if (srcLine.startsWith('for')) {
    const parts = inner.split(';');
    if (parts.length >= 2) inner = parts[1].trim();
  }
  return inner.length > 0 && inner.length <= 44 ? inner : null;
}

export function explainCurrentStep(
  trace: TracePayload | null,
  stepIndex: number
): StepExplanation | null {
  if (!trace || trace.steps.length === 0) return null;

  if (trace.status === 'waiting_for_input') {
    const ln = trace.stdinRequest?.line ?? 1;
    const target = trace.stdinRequest?.targetName ?? 'cin';
    return {
      badge: `L${ln} · Esperando entrada`,
      headline: `El programa se pausó esperando un dato para "${target}"`,
      detail:
        'Escribe el valor en la pestaña Entrada (abajo a la derecha) y pulsa Enviar para continuar paso a paso.',
      pose: 'thinking',
    };
  }

  const total = trace.steps.length;
  const clamped = Math.max(0, Math.min(stepIndex, total - 1));
  const resolved = resolveStepState(trace, clamped);
  if (!resolved) return null;

  const { step, callStack } = resolved;
  const srcLine = getSourceLine(trace, step.line);
  const nk = step.narration.key;
  const params = step.narration.params ?? {};
  const isLastStep = clamped === total - 1 && trace.status === 'ok';
  const badge = `L${step.line} · Paso ${clamped + 1}/${total}`;

  if (nk === 'narr.fastIo') {
    return {
      badge,
      headline: 'Configuración de entrada/salida rápida',
      detail: 'Desvincula cin/cout de C para leer muchos datos más deprisa en concursos.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.init') {
    const summary = String(params.summary ?? '');
    const isContainer = /\b(vector|set|map|queue|stack|deque|priority_queue)\b/.test(srcLine);
    return {
      badge,
      headline: `Se crea en memoria: ${summary || srcLine}`,
      detail: isContainer
        ? 'Se reserva esta estructura en memoria; observa sus celdas en el visualizador.'
        : 'La variable guarda su valor inicial y ya aparece en el panel de Variables.',
      pose: isLastStep ? 'happy' : 'idle',
    };
  }

  if (nk === 'narr.cinRead') {
    return {
      badge,
      headline: `cin lee desde Entrada: ${String(params.summary ?? '')}`,
      detail: 'El valor leído se guarda en la variable y queda tachado como consumido en Entrada.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.cinEof') {
    return {
      badge,
      headline: 'No quedan más datos en Entrada (EOF)',
      detail: 'cin ya leyó todo el texto disponible; un bucle while (cin >> x) termina aquí.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.cout') {
    const printed = String(params.text ?? '');
    return {
      badge,
      headline: `cout escribe en Salida: ${printed}`,
      detail: 'Este texto se añade al panel Salida (stdout) tal y como lo vería el juez.',
      pose: isLastStep ? 'happy' : 'idle',
    };
  }

  if (nk === 'narr.ifTrue') {
    const cond = extractParenCondition(srcLine);
    return {
      badge,
      headline: cond ? `Se cumple (${cond}) -> entra en el if` : 'Condición cierta -> entra en la rama if',
      detail: 'Como la condición evaluó a true, el programa ejecutará las líneas dentro de este bloque.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.ifFalse') {
    const cond = extractParenCondition(srcLine);
    return {
      badge,
      headline: cond ? `No se cumple (${cond}) -> salta el if` : 'Condición falsa -> salta esta rama',
      detail: 'Evaluó a false, así que ignora el bloque del if y pasa al else o a la siguiente instrucción.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.forCheckTrue' || nk === 'narr.whileTrue') {
    const cond = extractParenCondition(srcLine);
    return {
      badge,
      headline: cond ? `Bucle activo: (${cond}) sigue siendo cierta` : 'La condición del bucle es cierta',
      detail: 'Entra en una nueva vuelta del bucle con los valores actuales de las variables.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.forCheckFalse' || nk === 'narr.whileFalse') {
    const cond = extractParenCondition(srcLine);
    return {
      badge,
      headline: cond ? `Fin del bucle: (${cond}) ya es falsa` : 'Fin del bucle',
      detail: 'Al dejar de cumplirse la condición, el programa sale del bucle y sigue debajo.',
      pose: isLastStep ? 'happy' : 'idle',
    };
  }

  if (nk === 'narr.forUpdate') {
    return {
      badge,
      headline: `Actualización del bucle: ${String(params.summary ?? srcLine)}`,
      detail: 'Se modifica el contador al terminar la vuelta antes de volver a comprobar la condición.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.rangeFor') {
    return {
      badge,
      headline: `Recorriendo elemento [${String(params.idx ?? 0)}]: ${String(params.var ?? 'x')} = ${String(params.val ?? '')}`,
      detail: 'El bucle for-each toma automáticamente el siguiente elemento del contenedor.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.break') {
    return {
      badge,
      headline: 'break corta el bucle de inmediato',
      detail: 'Salta directamente fuera del bucle más interno sin hacer más vueltas.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.continue') {
    return {
      badge,
      headline: 'continue salta a la siguiente vuelta',
      detail: 'Ignora el resto de instrucciones de esta vuelta y pasa al siguiente paso del bucle.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.call') {
    const fn = String(params.fn ?? 'fn');
    const args = String(params.args ?? '');
    const isRecursive = callStack.filter((f) => f.functionName === fn).length > 1;
    return {
      badge,
      headline: `Llamada a ${fn}(${args})`,
      detail: isRecursive
        ? `Llamada recursiva (profundidad ${callStack.length}): se apila un nuevo marco con sus propias variables locales.`
        : 'Se pausa la función actual y se entra en la nueva función con estos parámetros.',
      pose: 'thinking',
    };
  }

  if (nk === 'narr.returnVal') {
    const fn = String(params.fn ?? 'fn');
    const val = String(params.val ?? '');
    if (fn === 'main') {
      return {
        badge,
        headline: `Programa terminado con éxito (return ${val})`,
        detail: 'main() finalizó sin errores. Revisa el resultado final en la pestaña Salida.',
        pose: 'happy',
      };
    }
    return {
      badge,
      headline: `${fn}() devuelve ${val}`,
      detail: 'Cierra su marco en la pila y entrega este valor al punto donde fue llamada.',
      pose: isLastStep ? 'happy' : 'idle',
    };
  }

  if (nk === 'narr.returnVoid' || nk === 'narr.fnFinished') {
    const fn = String(params.fn ?? 'fn');
    return {
      badge,
      headline: fn === 'main' ? 'Programa terminado correctamente' : `Termina ${fn}()`,
      detail:
        fn === 'main'
          ? 'Has llegado al final de la traza. Puedes arrastrar la barra inferior para repasar cualquier paso.'
          : 'Vuelve a la función anterior justo donde se quedó.',
      pose: isLastStep || fn === 'main' ? 'happy' : 'idle',
    };
  }

  if (nk === 'narr.sortDone') {
    return {
      badge,
      headline: `Ordenado ${String(params.target ?? 'vector')} (${String(params.count ?? '')} elementos)`,
      detail: 'sort reordena los elementos en su sitio; observa el nuevo orden en el visualizador.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.reverseDone') {
    return {
      badge,
      headline: `Invertido el orden de ${String(params.target ?? 'vector')}`,
      detail: 'Los elementos quedan del revés (el primero pasa a ser el último).',
      pose: 'idle',
    };
  }

  // Generic expression / mutation explanation
  const muts = step.mutations;
  if (muts.length > 0) {
    const first = muts[0];
    const change =
      first.oldSummary && first.newSummary && first.oldSummary !== first.newSummary
        ? `${first.variableName}: ${first.oldSummary} -> ${first.newSummary}`
        : `${first.variableName} = ${first.newSummary}`;
    const extra = muts.length > 1 ? ` (+${muts.length - 1} más)` : '';
    return {
      badge,
      headline: `Actualizado ${change}${extra}`,
      detail:
        first.indices.length > 0
          ? `Se modificó la posición [${first.indices.join('][')}] de ${first.variableName}.`
          : `Ejecutada la instrucción: ${srcLine || String(params.summary ?? '')}`,
      pose: isLastStep ? 'happy' : 'idle',
    };
  }

  return {
    badge,
    headline: srcLine ? `Ejecutando: ${srcLine}` : String(params.summary ?? 'Paso ejecutado'),
    detail: isLastStep
      ? 'Último paso de la ejecución. Usa la línea de tiempo inferior para revisar cualquier momento.'
      : 'Avanza al siguiente paso con la flecha derecha para ver el efecto en memoria.',
    pose: isLastStep ? 'happy' : 'idle',
  };
}

const TOPIC_TIPS: Record<string, string[]> = {
  oie_01_expresiones: [
    'División entera: 7 / 2 en int da 3. Si necesitas decimales, usa double o escribe 7.0 / 2.',
    'Si un cálculo puede superar 2 * 10^9, declara la variable como long long para evitar overflow.',
    'El operador % devuelve el resto de la división: n % 2 == 0 comprueba si n es par.',
  ],
  oie_02_condicionales: [
    'No confundas = (asignar) con == (comparar). En un if escribe siempre ==.',
    'Con && deben cumplirse las dos condiciones; con || basta con que se cumpla una.',
    'Encadena casos excluyentes con else if para evitar evaluar ramas innecesarias.',
  ],
  oie_03_bucles: [
    'Usa for cuando sepas cuántas vueltas dar y while cuando pares al cumplirse una condición o centinela.',
    'Para recorrer los dígitos de un número: último dígito = n % 10, quitar último dígito = n /= 10.',
    'Comprueba siempre que la variable de control avanza en cada vuelta para evitar bucles infinitos.',
  ],
  oie_04_anidados: [
    'Usa nombres distintos en bucles anidados (por ejemplo i fuera y j dentro) para no pisarte el índice.',
    'Un bucle de N vueltas dentro de otro de M vueltas ejecuta el interior N * M veces.',
  ],
  oie_05_char_string: [
    'Las letras en un string empiezan en la posición 0 y terminan en s.size() - 1.',
    'cin >> s se detiene al primer espacio; para leer una línea entera usa getline(cin, s) (y cin.ignore() tras un >>).',
    'Para convertir un dígito char a int resta \'0\': int d = c - \'0\'.',
  ],
  oie_06_vectores: [
    'Declara tamaño y valor inicial a la vez con vector<int> v(n, 0).',
    'Las posiciones válidas van de 0 a v.size() - 1: usa i < n en el for, nunca i <= n.',
  ],
  oie_07_matrices: [
    'En vector<vector<int>> m(F, vector<int>(C, 0)), el primer índice es la fila y el segundo la columna: m[f][c].',
    'Antes de mirar vecinos (f + df, c + dc), comprueba siempre que sigues dentro de 0..F-1 y 0..C-1.',
  ],
  oie_08_funciones: [
    'Por defecto los parámetros se pasan por valor (copia). Añade & (como vector<int> &v) para modificarlos o evitar copiarlos.',
    'Una función void no devuelve nada; una función int/bool/string debe terminar devolviendo un valor con return.',
  ],
  oie_09_ordenacion: [
    'sort(v.begin(), v.end()) ordena de menor a mayor; añade greater<int>() para ordenar de mayor a menor.',
    'Si ordenas un vector<pair<int, int>>, C++ ordena por .first y desempata por .second automáticamente.',
  ],
  oie_10_recursividad: [
    'Toda función recursiva necesita dos piezas: un caso base para parar y una llamada hacia un problema más pequeño.',
    'Usa el árbol del visualizador para comprobar que las llamadas se acercan al caso base.',
  ],
  oie_11_busqueda_binaria: [
    'Para evitar overflow al calcular el punto medio usa mid = lo + (hi - lo) / 2.',
    'En ejercicios interactivos usa endl (o cout.flush()) para que tu pregunta llegue al juez al instante.',
  ],
  oie_12_set_pair: [
    'set guarda elementos ordenados y sin duplicados; .count(x) te dice en O(log N) si x está dentro.',
    'Accede a los campos de un pair con p.first y p.second.',
  ],
  oie_13_map: [
    'Cuidado: consultar m[clave] cuando clave no existe la crea con valor 0. Usa m.count(clave) si solo quieres comprobar.',
    'Recorre un map ordenado por clave con for (auto p : m) usando p.first y p.second.',
  ],
};

export function getTopicTips(lessonId: string): string[] {
  return TOPIC_TIPS[lessonId] ?? TOPIC_TIPS.oie_01_expresiones;
}
