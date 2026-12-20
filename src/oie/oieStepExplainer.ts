import type { Locale } from '../types/trace';

export { explainCurrentStep, type StepExplanation } from '../utils/stepExplainer';

const TOPIC_TIPS: Record<string, { es: string[]; en: string[] }> = {
  oie_01_expresiones: {
    es: [
      'División entera: 7 / 2 en int da 3. Si necesitas decimales, usa double o escribe 7.0 / 2.',
      'Si un cálculo puede superar 2 * 10^9, declara la variable como long long para evitar overflow.',
      'El operador % devuelve el resto de la división: n % 2 == 0 comprueba si n es par.',
    ],
    en: [
      'Integer division: 7 / 2 in int gives 3. If you need decimals, use double or write 7.0 / 2.',
      'If a calculation can exceed 2 * 10^9, declare the variable as long long to avoid overflow.',
      'The % operator gives the remainder: n % 2 == 0 checks whether n is even.',
    ],
  },
  oie_02_condicionales: {
    es: [
      'No confundas = (asignar) con == (comparar). En un if escribe siempre ==.',
      'Con && deben cumplirse las dos condiciones; con || basta con que se cumpla una.',
      'Encadena casos excluyentes con else if para evitar evaluar ramas innecesarias.',
    ],
    en: [
      'Do not confuse = (assign) with == (compare). Always write == inside an if.',
      'With && both conditions must be true; with || one true condition is enough.',
      'Chain exclusive cases with else if to avoid evaluating unnecessary branches.',
    ],
  },
  oie_03_bucles: {
    es: [
      'Usa for cuando sepas cuántas vueltas dar y while cuando pares al cumplirse una condición o centinela.',
      'Para recorrer los dígitos de un número: último dígito = n % 10, quitar último dígito = n /= 10.',
      'Comprueba siempre que la variable de control avanza en cada vuelta para evitar bucles infinitos.',
    ],
    en: [
      'Use for when you know how many iterations you need, and while when you stop on a condition or sentinel.',
      'To walk the digits of a number: last digit = n % 10, remove last digit = n /= 10.',
      'Always check that the control variable advances each iteration to avoid infinite loops.',
    ],
  },
  oie_04_anidados: {
    es: [
      'Usa nombres distintos en bucles anidados (por ejemplo i fuera y j dentro) para no pisarte el índice.',
      'Un bucle de N vueltas dentro de otro de M vueltas ejecuta el interior N * M veces.',
      'Si N es grande, un doble bucle O(N²) puede superar el tiempo límite; busca una solución lineal.',
    ],
    en: [
      'Use different names in nested loops (for example i outside and j inside) so indices do not clash.',
      'A loop of N iterations inside a loop of M iterations runs the inner body N * M times.',
      'If N is large, an O(N²) double loop can exceed the time limit; look for a linear solution.',
    ],
  },
  oie_05_char_string: {
    es: [
      'Las letras en un string empiezan en la posición 0 y terminan en s.size() - 1.',
      'cin >> s se detiene al primer espacio; para leer una línea entera usa getline(cin, s) (y cin.ignore() tras un >>).',
      "Para convertir un dígito char a int resta '0': int d = c - '0'.",
    ],
    en: [
      'Characters in a string start at position 0 and end at s.size() - 1.',
      'cin >> s stops at the first space; to read a whole line use getline(cin, s) (and cin.ignore() after a >>).',
      "To convert a digit char to int subtract '0': int d = c - '0'.",
    ],
  },
  oie_06_vectores: {
    es: [
      'Declara tamaño y valor inicial a la vez con vector<int> v(n, 0).',
      'Las posiciones válidas van de 0 a v.size() - 1: usa i < n en el for, nunca i <= n.',
    ],
    en: [
      'Declare the size and initial value together with vector<int> v(n, 0).',
      'Valid positions go from 0 to v.size() - 1: use i < n in the for loop, never i <= n.',
    ],
  },
  oie_07_matrices: {
    es: [
      'En vector<vector<int>> m(F, vector<int>(C, 0)), el primer índice es la fila y el segundo la columna: m[f][c].',
      'Antes de mirar vecinos (f + df, c + dc), comprueba siempre que sigues dentro de 0..F-1 y 0..C-1.',
    ],
    en: [
      'In vector<vector<int>> m(F, vector<int>(C, 0)), the first index is the row and the second is the column: m[f][c].',
      'Before checking neighbors (f + df, c + dc), always check that you stay inside 0..F-1 and 0..C-1.',
    ],
  },
  oie_08_funciones: {
    es: [
      'Por defecto los parámetros se pasan por valor (copia). Añade & (como vector<int> &v) para modificarlos o evitar copiarlos.',
      'Una función void no devuelve nada; una función int/bool/string debe terminar devolviendo un valor con return.',
    ],
    en: [
      'Parameters are passed by value (copy) by default. Add & (like vector<int> &v) to modify them or avoid copies.',
      'A void function returns nothing; an int/bool/string function must end with a return statement.',
    ],
  },
  oie_09_ordenacion: {
    es: [
      'sort(v.begin(), v.end()) ordena de menor a mayor; añade greater<int>() para ordenar de mayor a menor.',
      'Si ordenas un vector<pair<int, int>>, C++ ordena por .first y desempata por .second automáticamente.',
    ],
    en: [
      'sort(v.begin(), v.end()) sorts from lowest to highest; add greater<int>() to sort from highest to lowest.',
      'When sorting a vector<pair<int, int>>, C++ sorts by .first and breaks ties by .second automatically.',
    ],
  },
  oie_10_recursividad: {
    es: [
      'Toda función recursiva necesita dos piezas: un caso base para parar y una llamada hacia un problema más pequeño.',
      'Usa el árbol del visualizador para comprobar que las llamadas se acercan al caso base.',
    ],
    en: [
      'Every recursive function needs two parts: a base case to stop and a call that moves toward a smaller problem.',
      'Use the visualizer tree to check that each call moves closer to the base case.',
    ],
  },
  oie_11_busqueda_binaria: {
    es: [
      'Para evitar overflow al calcular el punto medio usa mid = lo + (hi - lo) / 2.',
      'En ejercicios interactivos usa endl (o cout.flush()) para que tu pregunta llegue al juez al instante.',
    ],
    en: [
      'To avoid overflow when computing the midpoint use mid = lo + (hi - lo) / 2.',
      'In interactive tasks use endl (or cout.flush()) so your question reaches the judge at once.',
    ],
  },
  oie_12_set_pair: {
    es: [
      'set guarda elementos ordenados y sin duplicados; .count(x) te dice en O(log N) si x está dentro.',
      'Accede a los campos de un pair con p.first y p.second.',
    ],
    en: [
      'set stores sorted elements without duplicates; .count(x) tells you in O(log N) whether x is inside.',
      'Access pair fields with p.first and p.second.',
    ],
  },
  oie_13_map: {
    es: [
      'Cuidado: consultar m[clave] cuando clave no existe la crea con valor 0. Usa m.count(clave) si solo quieres comprobar.',
      'Recorre un map ordenado por clave con for (auto p : m) usando p.first y p.second.',
    ],
    en: [
      'Careful: reading m[key] when key does not exist creates it with value 0. Use m.count(key) to only check.',
      'Walk a map in key order with for (auto p : m) using p.first and p.second.',
    ],
  },
};

export function getTopicTips(lessonId: string, locale: Locale = 'es'): string[] {
  const topic = TOPIC_TIPS[lessonId] ?? TOPIC_TIPS.oie_01_expresiones;
  return topic[locale] ?? topic.es;
}
