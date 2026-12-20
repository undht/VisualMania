import type { CatPose } from '../components/CatMascot';
import type { Language, Locale, TracePayload } from '../types/trace';
import { resolveStepState } from '../types/traceHelpers';
import { getTraceSourceLines } from './traceStepIndex';

export interface StepExplanation {
  badge: string;
  headline: string;
  detail: string;
  pose: CatPose;
}

function getSourceLine(trace: TracePayload, lineNum: number): string {
  const lines = getTraceSourceLines(trace);
  return (lines[lineNum - 1] ?? '').trim();
}

function extractParenCondition(srcLine: string): string | null {
  const m = srcLine.match(/\b(?:if|while|for)\s*\((.*)\)/);
  if (m) {
    let inner = m[1].trim();
    if (srcLine.startsWith('for')) {
      const parts = inner.split(';');
      if (parts.length >= 2) inner = parts[1].trim();
    }
    return inner.length > 0 && inner.length <= 44 ? inner : null;
  }
  const py = srcLine.match(/^(?:elif|if|while)\s+(.+):$/);
  if (py) {
    const inner = py[1].trim();
    return inner.length > 0 && inner.length <= 44 ? inner : null;
  }
  return null;
}

export function explainCurrentStep(
  trace: TracePayload | null,
  stepIndex: number,
  locale: Locale = 'es'
): StepExplanation | null {
  if (!trace || trace.steps.length === 0) return null;
  const en = locale === 'en';
  const isPy = trace.language === 'python';

  if (trace.status === 'waiting_for_input') {
    const ln = trace.stdinRequest?.line ?? 1;
    const target = trace.stdinRequest?.targetName ?? (isPy ? 'input()' : 'cin');
    return {
      badge: en ? `L${ln} · Waiting for input` : `L${ln} · Esperando entrada`,
      headline: en
        ? `Paused waiting for input for "${target}"`
        : `El programa se pausó esperando un dato para "${target}"`,
      detail: en
        ? 'Type a value in the Testcase tab (bottom-right) and press Send to continue stepping.'
        : 'Escribe el valor en la pestaña Entrada (abajo a la derecha) y pulsa Enviar para continuar paso a paso.',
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
  const badge = en ? `L${step.line} · Step ${clamped + 1}/${total}` : `L${step.line} · Paso ${clamped + 1}/${total}`;

  if (nk === 'narr.fastIo') {
    return {
      badge,
      headline: en ? 'Fast C++ I/O configured' : 'Configuración de entrada/salida rápida',
      detail: en
        ? 'Unties cin/cout from C stdio so large competitive programming inputs read much faster.'
        : 'Desvincula cin/cout de C para leer muchos datos más deprisa en concursos.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.init') {
    const summary = String(params.summary ?? '');
    const isContainer = /\b(vector|set|map|queue|stack|deque|priority_queue|list|dict|defaultdict|Counter)\b/.test(srcLine);
    return {
      badge,
      headline: en ? `Initialized: ${summary || srcLine}` : `Se crea en memoria: ${summary || srcLine}`,
      detail: isContainer
        ? en
          ? 'Allocated this data structure in memory — watch its cells update in the visualizer.'
          : 'Se reserva esta estructura en memoria; observa sus celdas en el visualizador.'
        : en
        ? 'Stored the initial value — it is now visible in the Variables inspector.'
        : 'La variable guarda su valor inicial y ya aparece en el panel de Variables.',
      pose: isLastStep ? 'happy' : 'idle',
    };
  }

  if (nk === 'narr.cinRead') {
    const reader = isPy ? 'stdin' : 'cin';
    return {
      badge,
      headline: en
        ? `${reader} read from input: ${String(params.summary ?? '')}`
        : `${reader} lee desde Entrada: ${String(params.summary ?? '')}`,
      detail: en
        ? 'The value is stored in memory and marked as consumed in the Testcase panel.'
        : 'El valor leído se guarda en la variable y queda tachado como consumido en Entrada.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.cinEof') {
    return {
      badge,
      headline: en ? 'Reached end of input (EOF)' : 'No quedan más datos en Entrada (EOF)',
      detail: en
        ? 'All available stdin has been consumed, so input loops terminate here.'
        : 'cin ya leyó todo el texto disponible; un bucle while (cin >> x) termina aquí.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.cout') {
    const printed = String(params.text ?? '');
    const writer = isPy ? 'print' : 'cout';
    return {
      badge,
      headline: en ? `${writer} wrote to Output: ${printed}` : `${writer} escribe en Salida: ${printed}`,
      detail: en
        ? 'Appended to stdout exactly as an online judge would capture it.'
        : 'Este texto se añade al panel Salida (stdout) tal y como lo vería el juez.',
      pose: isLastStep ? 'happy' : 'idle',
    };
  }

  if (nk === 'narr.ifTrue') {
    const cond = extractParenCondition(srcLine);
    return {
      badge,
      headline: en
        ? cond ? `Condition (${cond}) is true -> entering branch` : 'Condition is true -> entering branch'
        : cond ? `Se cumple (${cond}) -> entra en el if` : 'Condición cierta -> entra en la rama if',
      detail: en
        ? 'Because the condition evaluated to true, execution enters this block.'
        : 'Como la condición evaluó a true, el programa ejecutará las líneas dentro de este bloque.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.ifFalse') {
    const cond = extractParenCondition(srcLine);
    return {
      badge,
      headline: en
        ? cond ? `Condition (${cond}) is false -> skipping branch` : 'Condition is false -> skipping branch'
        : cond ? `No se cumple (${cond}) -> salta el if` : 'Condición falsa -> salta esta rama',
      detail: en
        ? 'Evaluated to false, skipping this block and moving to else or the next statement.'
        : 'Evaluó a false, así que ignora el bloque del if y pasa al else o a la siguiente instrucción.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.forCheckTrue' || nk === 'narr.whileTrue') {
    const cond = extractParenCondition(srcLine);
    return {
      badge,
      headline: en
        ? cond ? `Loop active: (${cond}) is still true` : 'Loop condition is true'
        : cond ? `Bucle activo: (${cond}) sigue siendo cierta` : 'La condición del bucle es cierta',
      detail: en
        ? 'Starts another iteration of the loop with the current variable values.'
        : 'Entra en una nueva vuelta del bucle con los valores actuales de las variables.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.forCheckFalse' || nk === 'narr.whileFalse') {
    const cond = extractParenCondition(srcLine);
    return {
      badge,
      headline: en
        ? cond ? `Loop ended: (${cond}) is now false` : 'Loop ended'
        : cond ? `Fin del bucle: (${cond}) ya es falsa` : 'Fin del bucle',
      detail: en
        ? 'The loop condition became false, so execution exits the loop.'
        : 'Al dejar de cumplirse la condición, el programa sale del bucle y sigue debajo.',
      pose: isLastStep ? 'happy' : 'idle',
    };
  }

  if (nk === 'narr.forUpdate') {
    return {
      badge,
      headline: en
        ? `Loop update: ${String(params.summary ?? srcLine)}`
        : `Actualización del bucle: ${String(params.summary ?? srcLine)}`,
      detail: en
        ? 'Updates the loop variable at the end of the iteration before re-checking the condition.'
        : 'Se modifica el contador al terminar la vuelta antes de volver a comprobar la condición.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.rangeFor') {
    return {
      badge,
      headline: en
        ? `Iterating [${String(params.idx ?? 0)}]: ${String(params.var ?? 'x')} = ${String(params.val ?? '')}`
        : `Recorriendo elemento [${String(params.idx ?? 0)}]: ${String(params.var ?? 'x')} = ${String(params.val ?? '')}`,
      detail: en
        ? 'The range loop advances automatically to the next item in the container.'
        : 'El bucle for-each toma automáticamente el siguiente elemento del contenedor.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.break') {
    return {
      badge,
      headline: en ? 'break exits the loop immediately' : 'break corta el bucle de inmediato',
      detail: en
        ? 'Jumps straight out of the innermost loop without further iterations.'
        : 'Salta directamente fuera del bucle más interno sin hacer más vueltas.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.continue') {
    return {
      badge,
      headline: en ? 'continue jumps to the next iteration' : 'continue salta a la siguiente vuelta',
      detail: en
        ? 'Skips the remaining statements in this iteration and moves to the next loop step.'
        : 'Ignora el resto de instrucciones de esta vuelta y pasa al siguiente paso del bucle.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.call') {
    const fn = String(params.fn ?? 'fn');
    const args = String(params.args ?? '');
    const isRecursive = callStack.filter((f) => f.functionName === fn).length > 1;
    const recursiveDepth = callStack.filter((f) => f.functionName === fn).length;
    return {
      badge,
      headline: en ? `Called ${fn}(${args})` : `Llamada a ${fn}(${args})`,
      detail: isRecursive
        ? recursiveDepth >= 10
          ? en
            ? `Recursive call (depth ${recursiveDepth}): deep recursion uses a lot of stack memory. Check that the base case is reached soon.`
            : `Llamada recursiva (profundidad ${recursiveDepth}): la recursión profunda consume mucha pila. Comprueba que el caso base se alcanza pronto.`
          : en
          ? `Recursive call (depth ${recursiveDepth}): pushes a fresh stack frame with its own local variables.`
          : `Llamada recursiva (profundidad ${recursiveDepth}): se apila un nuevo marco con sus propias variables locales.`
        : en
        ? 'Pauses the caller and enters this function with the shown arguments.'
        : 'Se pausa la función actual y se entra en la nueva función con estos parámetros.',
      pose: 'thinking',
    };
  }

  if (nk === 'narr.pyExec') {
    return {
      badge,
      headline: en
        ? `Executed: ${String(params.code ?? srcLine)}`
        : `Ejecutada: ${String(params.code ?? srcLine)}`,
      detail: en
        ? 'Python evaluated this statement line by line and updated the variables shown at left.'
        : 'Python evaluó esta instrucción línea a línea y actualizó las variables de la izquierda.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.returnVal') {
    const fn = String(params.fn ?? 'fn');
    const val = String(params.val ?? '');
    if (fn === 'main') {
      return {
        badge,
        headline: en ? `Program finished cleanly (return ${val})` : `Programa terminado con éxito (return ${val})`,
        detail: en
          ? 'main() completed without errors. Check the Output tab for the final result.'
          : 'main() finalizó sin errores. Revisa el resultado final en la pestaña Salida.',
        pose: 'happy',
      };
    }
    return {
      badge,
      headline: en ? `${fn}() returned ${val}` : `${fn}() devuelve ${val}`,
      detail: en
        ? 'Pops this frame from the call stack and passes the return value back to the caller.'
        : 'Cierra su marco en la pila y entrega este valor al punto donde fue llamada.',
      pose: isLastStep ? 'happy' : 'idle',
    };
  }

  if (nk === 'narr.returnVoid' || nk === 'narr.fnFinished') {
    const fn = String(params.fn ?? 'fn');
    const isMain = fn === 'main' || fn === '<module>';
    return {
      badge,
      headline: isMain
        ? en ? 'Program finished cleanly' : 'Programa terminado correctamente'
        : en ? `Finished ${fn}()` : `Termina ${fn}()`,
      detail: isMain
        ? en
          ? 'You reached the end of the trace. Scrub the timeline below to inspect any step.'
          : 'Has llegado al final de la traza. Puedes arrastrar la barra inferior para repasar cualquier paso.'
        : en
        ? 'Returns to the previous function right where it paused.'
        : 'Vuelve a la función anterior justo donde se quedó.',
      pose: isLastStep || isMain ? 'happy' : 'idle',
    };
  }

  if (nk === 'narr.sortDone') {
    return {
      badge,
      headline: en
        ? `Sorted ${String(params.target ?? 'array')} (${String(params.count ?? '')} items)`
        : `Ordenado ${String(params.target ?? 'vector')} (${String(params.count ?? '')} elementos)`,
      detail: en
        ? 'Reordered elements in place — inspect the updated order in the visualizer.'
        : 'sort reordena los elementos en su sitio; observa el nuevo orden en el visualizador.',
      pose: 'idle',
    };
  }

  if (nk === 'narr.reverseDone') {
    return {
      badge,
      headline: en
        ? `Reversed ${String(params.target ?? 'array')}`
        : `Invertido el orden de ${String(params.target ?? 'vector')}`,
      detail: en
        ? 'Elements are now in reverse order.'
        : 'Los elementos quedan del revés (el primero pasa a ser el último).',
      pose: 'idle',
    };
  }

  const muts = step.mutations;
  if (muts.length > 0) {
    const first = muts[0];
    const change =
      first.oldSummary && first.newSummary && first.oldSummary !== first.newSummary
        ? `${first.variableName}: ${first.oldSummary} -> ${first.newSummary}`
        : `${first.variableName} = ${first.newSummary}`;
    const extra = muts.length > 1 ? (en ? ` (+${muts.length - 1} more)` : ` (+${muts.length - 1} más)`) : '';
    const detail =
      first.indices.length > 0
        ? en
          ? `Modified element [${first.indices.join('][')}] of ${first.variableName}${
              first.oldSummary && first.oldSummary !== first.newSummary
                ? ` (${first.oldSummary} -> ${first.newSummary})`
                : ` to ${first.newSummary}`
            }.`
          : `Se modificó la posición [${first.indices.join('][')}] de ${first.variableName}${
              first.oldSummary && first.oldSummary !== first.newSummary
                ? ` (${first.oldSummary} -> ${first.newSummary})`
                : ` y ahora vale ${first.newSummary}`
            }.`
        : en
        ? `Executed: ${srcLine || String(params.summary ?? '')}`
        : `Ejecutada la instrucción: ${srcLine || String(params.summary ?? '')}`;
    return {
      badge,
      headline: en ? `Updated ${change}${extra}` : `Actualizado ${change}${extra}`,
      detail,
      pose: isLastStep ? 'happy' : 'idle',
    };
  }

  return {
    badge,
    headline: srcLine
      ? en ? `Executing: ${srcLine}` : `Ejecutando: ${srcLine}`
      : String(params.summary ?? (en ? 'Step executed' : 'Paso ejecutado')),
    detail: isLastStep
      ? en
        ? 'Final step of the trace. Use the bottom timeline to jump to any moment.'
        : 'Último paso de la ejecución. Usa la línea de tiempo inferior para revisar cualquier momento.'
      : en
      ? 'Step forward (→) to inspect the next change in memory.'
      : 'Avanza al siguiente paso con la flecha derecha para ver el efecto en memoria.',
    pose: isLastStep ? 'happy' : 'idle',
  };
}

const STANDARD_TIPS: Record<Language, Record<Locale, string[]>> = {
  cpp: {
    es: [
      'Usa long long cuando las sumas o productos puedan superar 2 * 10^9 para evitar overflow de 32 bits.',
      'Pulsa en el margen izquierdo del editor para poner breakpoints rojos o usa BP Cond. para saltar a i == 5.',
      'Añade // @viz array(a, pointers=[l, r]) o // @viz graph(adj, dist=dist) para fijar una vista concreta.',
      'En Modo Comparar (Versus) puedes medir cuántas operaciones ahorra una solución O(N) frente a O(N²).',
    ],
    en: [
      'Use long long whenever sums or products can exceed 2 * 10^9 to prevent 32-bit overflow.',
      'Click the editor gutter for red breakpoints, or use Cond. BP to jump straight to expressions like i == 5.',
      'Pin any visualizer explicitly with // @viz array(a, pointers=[l, r]) or // @viz graph(adj, dist=dist).',
      'Use Versus mode to measure observed operation growth between two competing algorithms side by side.',
    ],
  },
  python: {
    es: [
      'El Python estándar corre en la VM rápida (<5 ms). Al importar numpy o pandas se activa Pyodide aislado.',
      'En Visualizador puedes filtrar, ordenar y activar Diff en DataFrames de Pandas o cambiar cortes en tensores 3D.',
      'Usa @functools.lru_cache para ver los aciertos de caché (MEMO) directamente en el Árbol de Recursión.',
      'Añade # @viz graph(adj, dist=dist) o # @viz dp(dp) si quieres fijar un visualizador concreto.',
    ],
    en: [
      'Standard Python runs on the <5 ms pure-TS VM; importing numpy or pandas boots isolated Pyodide automatically.',
      'In DataFrame views you can filter, sort, and enable Diff; in 3D NumPy tensors use the slice pager.',
      'Decorate recursive functions with @functools.lru_cache to highlight MEMO cache hits in the Recursion Tree.',
      'Pin any visualizer explicitly with # @viz graph(adj, dist=dist) or # @viz dp(dp).',
    ],
  },
};

export function getStandardTips(language: Language, locale: Locale): string[] {
  return STANDARD_TIPS[language][locale];
}
