export { explainCurrentStep, type StepExplanation } from '../utils/stepExplainer';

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
