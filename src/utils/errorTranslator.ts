import type { Locale } from '../types/trace';

export const OPEN_COMPANION_EVENT = 'vm-oie-open-companion';

export type ErrorKind = 'compile' | 'runtime' | 'step_limit' | 'memory_limit' | 'timeout';

export interface FriendlyError {
  headline: string;
  explanation: string;
  fixHint: string;
  line: number;
  raw: string;
}

export function translateError(
  kind: ErrorKind,
  rawMessage: string,
  line = 1,
  locale: Locale = 'es'
): FriendlyError {
  const msg = rawMessage.trim();
  const en = locale === 'en';

  if (/^Unsupported (?:integer operator|operator|method|function|statement|expression|feature|syntax)\b/i.test(msg)) {
    const operation = msg.match(/'([^']+)'/)?.[1];
    return {
      headline: (en ? 'Interpreter limitation' : 'Limitación del intérprete') +
        (operation ? ' · ' + operation : ''),
      explanation: en
        ? 'VisualMania cannot trace this operation. It may still be valid in your compiler.'
        : 'VisualMania no puede visualizar esta operación. Puede ser válida en tu compilador.',
      fixHint: en
        ? 'Try an equivalent expression or run the original code in your compiler.'
        : 'Prueba una expresión equivalente o ejecuta el código original en tu compilador.',
      line,
      raw: msg,
    };
  }

  if (kind === 'step_limit') {
    return {
      headline: en
        ? 'Step limit reached (possible infinite loop)'
        : 'Tu programa dio demasiados pasos (posible bucle infinito)',
      explanation: en
        ? 'Execution hit the maximum step limit before finishing. This usually happens when a loop condition stays true forever or a recursive function misses its base case.'
        : 'Se alcanzó el límite máximo de pasos sin terminar. Suele pasar cuando la condición de un while o for nunca deja de cumplirse, o cuando una función recursiva no llega a su caso base.',
      fixHint: en
        ? 'Verify that loop variables advance each iteration (i++, n /= 10) or check your recursion base case and Limits.'
        : 'Comprueba que la variable del bucle avanza en cada vuelta (i++, n /= 10, etc.) o revisa el if del caso base.',
      line,
      raw: msg,
    };
  }

  if (kind === 'memory_limit') {
    return {
      headline: en ? 'Trace memory limit reached' : 'Se superó la memoria disponible',
      explanation: en
        ? 'A container, matrix, or string grew past the configured trace memory limit.'
        : 'Algún vector, matriz o cadena creció demasiado para la memoria del navegador.',
      fixHint: en
        ? 'Check container sizes or increase the trace memory limit in Limits.'
        : 'Revisa el tamaño que pasas a vector<int>(n) y evita crear vectores enormes dentro de bucles.',
      line,
      raw: msg,
    };
  }

  if (kind === 'timeout') {
    return {
      headline: en ? 'Execution timed out' : 'Tiempo de ejecución agotado',
      explanation: en
        ? 'The program took too long to finish, usually due to an infinite loop or too many operations.'
        : 'El programa tardó demasiado en terminar. Normalmente indica un bucle infinito o demasiadas operaciones.',
      fixHint: en
        ? 'Try a smaller input or check your loop exit conditions.'
        : 'Prueba con una entrada más pequeña o revisa las condiciones de salida de tus bucles.',
      line,
      raw: msg,
    };
  }

  // C++ specific patterns
  if (/Missing 'int main\(\)'/i.test(msg)) {
    return {
      headline: en ? 'Missing main entry point int main()' : 'Falta la función principal int main()',
      explanation: en
        ? 'Every C++ program needs an int main() { ... } block as its entry point.'
        : 'Todo programa en C++ necesita un bloque int main() { ... } para saber por dónde empezar.',
      fixHint: en
        ? 'Wrap your statements inside int main() { ... return 0; }.'
        : 'Envuelve tus instrucciones dentro de int main() { ... return 0; } o pulsa Plantilla en el editor.',
      line: 1,
      raw: msg,
    };
  }

  const expSemi = msg.match(/Expected ';'\s+but found '([^']*)'/i);
  if (expSemi) {
    return {
      headline: en
        ? `Missing semicolon (;) before "${expSemi[1]}"`
        : `Falta un punto y coma (;) antes de "${expSemi[1]}"`,
      explanation: en
        ? `A statement around line ${line} (or the end of line ${Math.max(1, line - 1)}) was not terminated with ';'.`
        : `En la línea ${line} (o justo al final de la línea anterior) falta cerrar una instrucción con ';'.`,
      fixHint: en
        ? `Check the end of line ${Math.max(1, line - 1)} and add ';'.`
        : `Mira el final de la línea ${Math.max(1, line - 1)} y añade ';' si te lo dejaste.`,
      line,
      raw: msg,
    };
  }

  const expDelim = msg.match(/Expected '([)}\]>])'(?: in template type)? but found '([^']*)'/i);
  if (expDelim) {
    const namesEs: Record<string, string> = {
      ')': 'un paréntesis de cierre ")"',
      '}': 'una llave de cierre "}"',
      ']': 'un corchete de cierre "]"',
      '>': 'un cierre de plantilla ">"',
    };
    const namesEn: Record<string, string> = {
      ')': 'closing parenthesis ")"',
      '}': 'closing brace "}"',
      ']': 'closing bracket "]"',
      '>': 'closing template angle ">"',
    };
    const label = (en ? namesEn[expDelim[1]] : namesEs[expDelim[1]]) ?? `"${expDelim[1]}"`;
    return {
      headline: en ? `Missing ${label}` : `Falta ${label}`,
      explanation: en
        ? `A block or expression opened before line ${line} was not closed before "${expDelim[2]}".`
        : `Abriste un bloque o expresión cerca de la línea ${line}, pero antes de "${expDelim[2]}" no se cerró correctamente.`,
      fixHint: en
        ? `Verify every opening delimiter has a matching closing pair before line ${line}.`
        : `Cuenta que cada apertura tenga su pareja correspondiente antes de la línea ${line}.`,
      line,
      raw: msg,
    };
  }

  const expOther = msg.match(/Expected '([^']*)' but found '([^']*)'/i);
  if (expOther) {
    return {
      headline: en
        ? `Expected "${expOther[1]}" but found "${expOther[2]}"`
        : `Se esperaba "${expOther[1]}" pero apareció "${expOther[2]}"`,
      explanation: en
        ? `The syntax at line ${line} does not match what the parser expected.`
        : `La sintaxis en la línea ${line} no encaja con lo que C++ esperaba en ese punto.`,
      fixHint: en
        ? `Check punctuation, quotes, and keywords near line ${line}.`
        : `Revisa los signos, comillas y palabras clave alrededor de la línea ${line}.`,
      line,
      raw: msg,
    };
  }

  // Undeclared identifier (C++) or NameError (Python)
  const undecl = msg.match(/Undeclared (?:identifier|variable) '([^']+)'/i) || msg.match(/name '([^']+)' is not defined/i);
  if (undecl) {
    return {
      headline: en
        ? `Unknown variable or function "${undecl[1]}"`
        : `No conozco la variable o función "${undecl[1]}"`,
      explanation: en
        ? `Line ${line} references "${undecl[1]}", which has not been defined in this scope (or has a typo/casing mismatch).`
        : `En la línea ${line} usas "${undecl[1]}", pero todavía no la has declarado (o la escribiste con alguna letra o mayúscula distinta).`,
      fixHint: en
        ? `Define "${undecl[1]}" before using it and double-check spelling and scope.`
        : `Declárala antes con su tipo (por ejemplo, int ${undecl[1]};) o comprueba que esté bien escrita y dentro de las mismas llaves { }.`,
      line,
      raw: msg,
    };
  }

  // Division / modulo by zero (C++ & Python)
  if (/Division or modulo by zero|ZeroDivisionError|division by zero|modulo by zero/i.test(msg)) {
    return {
      headline: en ? 'Division or modulo by zero' : 'División o resto (%) entre cero',
      explanation: en
        ? `Line ${line} attempts to divide or compute modulo with a divisor equal to 0.`
        : `En la línea ${line} intentas dividir o calcular el resto usando un divisor que vale 0.`,
      fixHint: en
        ? 'Guard the division with a divisor != 0 check or inspect how the divisor became 0.'
        : 'Comprueba con un if (divisor != 0) antes de dividir o revisa el valor inicial de la variable.',
      line,
      raw: msg,
    };
  }

  // Out of bounds / IndexError / KeyError
  if (/out of bounds|out of range|IndexError|KeyError/i.test(msg)) {
    const isKey = /KeyError/i.test(msg);
    return {
      headline: en
        ? isKey
          ? 'Dictionary key not found (KeyError)'
          : 'Index out of range'
        : isKey
        ? 'Clave inexistente en el diccionario (KeyError)'
        : 'Índice fuera de rango en un vector o string',
      explanation: en
        ? isKey
          ? `Line ${line} looked up a key that does not exist in the dict.`
          : `Line ${line} accessed an index outside valid bounds 0..size-1.`
        : isKey
        ? `En la línea ${line} accediste a una clave que aún no existe en el diccionario.`
        : `En la línea ${line} intentas acceder a una posición negativa o mayor/igual que el tamaño del vector.`,
      fixHint: en
        ? isKey
          ? 'Check "key in d" or use d.get(key, default) before reading.'
          : 'Valid indices go from 0 to n - 1 (use i < n instead of i <= n).'
        : isKey
        ? 'Comprueba "clave in d" o usa d.get(clave, valor_defecto).'
        : 'Recuerda que si el tamaño es n, las posiciones válidas van de 0 a n - 1 (usa i < n, no i <= n).',
      line,
      raw: msg,
    };
  }

  // Missing stdin data (Python input() on empty stream, C++ EOF reads)
  if (/EOFError|EOF when reading a line/i.test(msg)) {
    return {
      headline: en ? 'Not enough input data (EOFError)' : 'Faltan datos en la entrada (EOFError)',
      explanation: en
        ? `Line ${line} tried to read more data, but stdin was already empty.`
        : `En la línea ${line} el programa intentó leer más datos, pero la entrada ya estaba vacía.`,
      fixHint: en
        ? 'Open the Testcase tab and add the missing input lines, or guard reads with a check.'
        : 'Abre la pestaña Entrada y añade las líneas que faltan, o comprueba que quede entrada antes de leer.',
      line,
      raw: msg,
    };
  }

  if (/is not callable|not a function/i.test(msg)) {
    return {
      headline: en ? 'Trying to call something that is not a function' : 'Intentas llamar a algo que no es una función',
      explanation: en
        ? `Line ${line} uses parentheses () on a value that is not a function (for example a number, list, or missing method name).`
        : `En la línea ${line} usas paréntesis () sobre un valor que no es una función (por ejemplo un número, una lista o un nombre mal escrito).`,
      fixHint: en
        ? 'Check the spelling and the type of the name before the parentheses.'
        : 'Revisa cómo se escribe el nombre y que sea realmente una función o método antes de los paréntesis.',
      line,
      raw: msg,
    };
  }

  // Python IndentationError / RecursionError / TypeError / ValueError
  if (/IndentationError/i.test(msg)) {
    return {
      headline: en ? 'Indentation error in Python' : 'Error de sangría (indentación) en Python',
      explanation: en
        ? `Python expects consistent spaces at the start of every block near line ${line}.`
        : `Python exige usar la misma cantidad de espacios al inicio de cada bloque cerca de la línea ${line}.`,
      fixHint: en
        ? 'Use 4 spaces consistently and check the line right after def / if / for / while.'
        : 'Usa siempre 4 espacios por nivel y revisa la línea justo después de def / if / for / while.',
      line,
      raw: msg,
    };
  }

  if (/RecursionError|maximum recursion depth|maximum call stack|Recursion depth exceeded/i.test(msg)) {
    return {
      headline: en ? 'Maximum recursion depth exceeded' : 'Demasiadas llamadas recursivas (RecursionError)',
      explanation: en
        ? `A recursive function kept calling itself past the stack limit near line ${line}.`
        : `Una función recursiva se llamó a sí misma demasiadas veces sin parar cerca de la línea ${line}.`,
      fixHint: en
        ? 'Check your base case so every recursive call moves strictly closer to stopping.'
        : 'Revisa el caso base para asegurarte de que cada llamada reduce el problema.',
      line,
      raw: msg,
    };
  }

  if (/TypeError|ValueError/i.test(msg)) {
    return {
      headline: en ? `Incompatible type or value at line ${line}` : `Tipo o valor incompatible en la línea ${line}`,
      explanation: en
        ? `An operation or function call received a value of an unexpected type or format: ${msg}`
        : `Una operación o función recibió un tipo o valor que no esperaba: ${msg}`,
      fixHint: en
        ? 'Check the variable types in the Variables tab right before this step.'
        : 'Revisa el tipo y valor exacto de las variables en el paso anterior.',
      line,
      raw: msg,
    };
  }

  // Empty container .top() / .front() / .back() / .pop()
  const emptyCall = msg.match(/Called \.(\w+)\(\) on empty (\w+) '([^']+)'/i);
  if (emptyCall) {
    return {
      headline: en ? `Container "${emptyCall[3]}" is empty` : `El contenedor "${emptyCall[3]}" está vacío`,
      explanation: en
        ? `Line ${line} called .${emptyCall[1]}() on empty ${emptyCall[2]} "${emptyCall[3]}".`
        : `En la línea ${line} llamaste a .${emptyCall[1]}() sobre ${emptyCall[2]} "${emptyCall[3]}", pero no tiene ningún elemento dentro.`,
      fixHint: en
        ? `Check if (!${emptyCall[3]}.empty()) before reading or popping elements.`
        : `Comprueba siempre if (!${emptyCall[3]}.empty()) antes de consultar o sacar elementos.`,
      line,
      raw: msg,
    };
  }

  // Cannot index into ...
  const badIndex = msg.match(/Cannot index into '([^']+)'/i);
  if (badIndex) {
    return {
      headline: en ? `Cannot use [ ] indexing on "${badIndex[1]}"` : `No puedes usar corchetes [ ] sobre "${badIndex[1]}"`,
      explanation: en
        ? `Line ${line} tried to index "${badIndex[1]}", which is not a vector, string, or map.`
        : `En la línea ${line} intentas indexar "${badIndex[1]}", pero su tipo no es un vector, string ni map.`,
      fixHint: en
        ? `Verify whether "${badIndex[1]}" should be declared as a vector or string.`
        : `Revisa si querías declarar "${badIndex[1]}" como vector<int> o string.`,
      line,
      raw: msg,
    };
  }

  if (/Invalid assignment target/i.test(msg)) {
    return {
      headline: en ? 'Invalid left-hand side of "="' : 'No se puede guardar un valor en la parte izquierda del "="',
      explanation: en
        ? `At line ${line}, the left side of "=" must be a variable or slot like v[i], not a literal or expression.`
        : `En la línea ${line} a la izquierda de "=" debe ir una variable o una casilla como v[i], nunca un número ni una operación.`,
      fixHint: en
        ? 'If you meant to compare two values, use "==" instead of "=".'
        : 'Si querías comparar dos valores en lugar de asignar, usa "==" en vez de "=".',
      line,
      raw: msg,
    };
  }

  if (/overflow/i.test(msg)) {
    return {
      headline: en ? 'Integer overflow' : 'Número demasiado grande (desbordamiento)',
      explanation: en
        ? `An operation at line ${line} exceeded the representable integer range.`
        : `En la línea ${line} una operación produjo un número que supera el límite soportado.`,
      fixHint: en
        ? 'Use long long for 64-bit integers and check for unbounded multiplication.'
        : 'Usa long long para enteros grandes y revisa si algún bucle multiplica sin límite.',
      line,
      raw: msg,
    };
  }

  const unexp = msg.match(/Unexpected token '([^']*)'/i);
  if (unexp) {
    return {
      headline: en
        ? `Unexpected token "${unexp[1]}" at line ${line}`
        : `Símbolo inesperado "${unexp[1]}" en la línea ${line}`,
      explanation: en
        ? `The parser did not expect "${unexp[1]}" here — often caused by a stray brace, missing semicolon, or typo.`
        : `C++ no sabe cómo interpretar "${unexp[1]}" en esa posición. A menudo ocurre por una llave sobrante, una expresión incompleta o una palabra mal escrita.`,
      fixHint: en
        ? `Inspect line ${line} and line ${Math.max(1, line - 1)} for unmatched braces, parens, or semicolons.`
        : `Revisa la línea ${line} y la línea anterior buscando llaves { }, paréntesis o punto y coma fuera de sitio.`,
      line,
      raw: msg,
    };
  }

  return {
    headline: en
      ? kind === 'compile'
        ? `Syntax error at line ${line}`
        : `Runtime error at line ${line}`
      : kind === 'compile'
      ? `Error de sintaxis en la línea ${line}`
      : `Error al ejecutar la línea ${line}`,
    explanation: en
      ? `Execution stopped at line ${line}. Review variable types, delimiters, and operations nearby.`
      : `El programa se detuvo en la línea ${line}. Revisa los tipos de variables, llaves y operaciones en esa zona.`,
    fixHint: en
      ? 'Expand the technical message to inspect the exact interpreter diagnostic.'
      : 'Despliega el mensaje técnico para ver el detalle exacto del intérprete.',
    line,
    raw: msg,
  };
}
