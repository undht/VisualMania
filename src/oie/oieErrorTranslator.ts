export interface FriendlyCppError {
  headline: string;
  explanation: string;
  fixHint: string;
  line: number;
  raw: string;
}

export function translateCppError(
  kind: 'compile' | 'runtime' | 'step_limit' | 'memory_limit' | 'timeout',
  rawMessage: string,
  line = 1
): FriendlyCppError {
  const msg = rawMessage.trim();

  if (kind === 'step_limit') {
    return {
      headline: 'Tu programa dio demasiados pasos (posible bucle infinito)',
      explanation:
        'Se alcanzó el límite máximo de pasos sin terminar. Suele pasar cuando la condición de un while o for nunca deja de cumplirse, o cuando una función recursiva no llega a su caso base.',
      fixHint:
        'Comprueba que la variable del bucle avanza en cada vuelta (i++, n /= 10, etc.) o revisa el if del caso base.',
      line,
      raw: msg,
    };
  }

  if (kind === 'memory_limit') {
    return {
      headline: 'Se superó la memoria disponible',
      explanation:
        'Algún vector, matriz o cadena creció demasiado para la memoria del navegador.',
      fixHint:
        'Revisa el tamaño que pasas a vector<int>(n) y evita crear vectores enormes dentro de bucles.',
      line,
      raw: msg,
    };
  }

  if (kind === 'timeout') {
    return {
      headline: 'Tiempo de ejecución agotado',
      explanation:
        'El programa tardó demasiado en terminar. Normalmente indica un bucle infinito o demasiadas operaciones.',
      fixHint:
        'Prueba con una entrada más pequeña o revisa las condiciones de salida de tus bucles.',
      line,
      raw: msg,
    };
  }

  // 1. Missing int main()
  if (/Missing 'int main\(\)'/i.test(msg)) {
    return {
      headline: 'Falta la función principal int main()',
      explanation:
        'Todo programa en C++ necesita un bloque int main() { ... } para saber por dónde empezar.',
      fixHint:
        'Envuelve tus instrucciones dentro de int main() { ... return 0; } o pulsa Plantilla en el editor.',
      line: 1,
      raw: msg,
    };
  }

  // 2. Expected ';'
  const expSemi = msg.match(/Expected ';'\s+but found '([^']*)'/i);
  if (expSemi) {
    return {
      headline: `Falta un punto y coma (;) antes de "${expSemi[1]}"`,
      explanation: `En la línea ${line} (o justo al final de la línea anterior) falta cerrar una instrucción con ';'.`,
      fixHint: `Mira el final de la línea ${Math.max(1, line - 1)} y añade ';' si te lo dejaste.`,
      line,
      raw: msg,
    };
  }

  // 3. Expected closing delimiter ), }, ], >
  const expDelim = msg.match(/Expected '([)}\]>])'(?: in template type)? but found '([^']*)'/i);
  if (expDelim) {
    const names: Record<string, string> = {
      ')': 'un paréntesis de cierre ")"',
      '}': 'una llave de cierre "}"',
      ']': 'un corchete de cierre "]"',
      '>': 'un cierre de plantilla ">"',
    };
    const label = names[expDelim[1]] ?? `"${expDelim[1]}"`;
    return {
      headline: `Falta ${label}`,
      explanation: `Abriste un bloque o expresión cerca de la línea ${line}, pero antes de "${expDelim[2]}" no se cerró correctamente.`,
      fixHint: `Cuenta que cada apertura tenga su pareja correspondiente antes de la línea ${line}.`,
      line,
      raw: msg,
    };
  }

  // 4. Expected other token
  const expOther = msg.match(/Expected '([^']*)' but found '([^']*)'/i);
  if (expOther) {
    return {
      headline: `Se esperaba "${expOther[1]}" pero apareció "${expOther[2]}"`,
      explanation: `La sintaxis en la línea ${line} no encaja con lo que C++ esperaba en ese punto.`,
      fixHint: `Revisa los signos, comillas y palabras clave alrededor de la línea ${line}.`,
      line,
      raw: msg,
    };
  }

  // 5. Undeclared identifier
  const undecl = msg.match(/Undeclared identifier '([^']+)'/i);
  if (undecl) {
    return {
      headline: `No conozco la variable o función "${undecl[1]}"`,
      explanation: `En la línea ${line} usas "${undecl[1]}", pero todavía no la has declarado (o la escribiste con alguna letra o mayúscula distinta).`,
      fixHint: `Declárala antes con su tipo (por ejemplo, int ${undecl[1]};) o comprueba que esté bien escrita y dentro de las mismas llaves { }.`,
      line,
      raw: msg,
    };
  }

  // 6. Division or modulo by zero
  if (/Division or modulo by zero/i.test(msg)) {
    return {
      headline: 'División o resto (%) entre cero',
      explanation: `En la línea ${line} intentas dividir o calcular el resto usando un divisor que vale 0.`,
      fixHint: 'Comprueba con un if (divisor != 0) antes de dividir o revisa el valor inicial de la variable.',
      line,
      raw: msg,
    };
  }

  // 7. Out of bounds
  if (/out of bounds|out of range/i.test(msg)) {
    return {
      headline: 'Índice fuera de rango en un vector o string',
      explanation: `En la línea ${line} intentas acceder a una posición negativa o mayor/igual que el tamaño del vector.`,
      fixHint: 'Recuerda que si el tamaño es n, las posiciones válidas van de 0 a n - 1 (usa i < n, no i <= n).',
      line,
      raw: msg,
    };
  }

  // 8. Empty container .top() / .front() / .back() / .pop()
  const emptyCall = msg.match(/Called \.(\w+)\(\) on empty (\w+) '([^']+)'/i);
  if (emptyCall) {
    return {
      headline: `El contenedor "${emptyCall[3]}" está vacío`,
      explanation: `En la línea ${line} llamaste a .${emptyCall[1]}() sobre ${emptyCall[2]} "${emptyCall[3]}", pero no tiene ningún elemento dentro.`,
      fixHint: `Comprueba siempre if (!${emptyCall[3]}.empty()) antes de consultar o sacar elementos.`,
      line,
      raw: msg,
    };
  }

  // 9. Cannot index into ...
  const badIndex = msg.match(/Cannot index into '([^']+)'/i);
  if (badIndex) {
    return {
      headline: `No puedes usar corchetes [ ] sobre "${badIndex[1]}"`,
      explanation: `En la línea ${line} intentas indexar "${badIndex[1]}", pero su tipo no es un vector, string ni map.`,
      fixHint: `Revisa si querías declarar "${badIndex[1]}" como vector<int> o string.`,
      line,
      raw: msg,
    };
  }

  // 10. Invalid assignment target
  if (/Invalid assignment target/i.test(msg)) {
    return {
      headline: 'No se puede guardar un valor en la parte izquierda del "="',
      explanation: `En la línea ${line} a la izquierda de "=" debe ir una variable o una casilla como v[i], nunca un número ni una operación.`,
      fixHint: 'Si querías comparar dos valores en lugar de asignar, usa "==" en vez de "=".',
      line,
      raw: msg,
    };
  }

  // 11. Integer overflow
  if (/overflow/i.test(msg)) {
    return {
      headline: 'Número demasiado grande (desbordamiento)',
      explanation: `En la línea ${line} una operación produjo un número que supera el límite soportado.`,
      fixHint: 'Usa long long para enteros grandes y revisa si algún bucle multiplica sin límite.',
      line,
      raw: msg,
    };
  }

  // 12. Unexpected token
  const unexp = msg.match(/Unexpected token '([^']*)'/i);
  if (unexp) {
    return {
      headline: `Símbolo inesperado "${unexp[1]}" en la línea ${line}`,
      explanation: `C++ no sabe cómo interpretar "${unexp[1]}" en esa posición. A menudo ocurre por una llave sobrante, una expresión incompleta o una palabra mal escrita.`,
      fixHint: `Revisa la línea ${line} y la línea anterior buscando llaves { }, paréntesis o punto y coma fuera de sitio.`,
      line,
      raw: msg,
    };
  }

  return {
    headline: kind === 'compile' ? `Error de sintaxis en la línea ${line}` : `Error al ejecutar la línea ${line}`,
    explanation: `El programa se detuvo en la línea ${line}. Revisa los tipos de variables, llaves y operaciones en esa zona.`,
    fixHint: 'Despliega el mensaje técnico para ver el detalle exacto del intérprete.',
    line,
    raw: msg,
  };
}
