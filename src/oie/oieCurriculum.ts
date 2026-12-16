export type OieBlockId = 'basics' | 'structures' | 'techniques';

export interface OieSyntaxRow {
  code: string;
  meaning: string;
}

export interface OieLesson {
  id: string;
  number: number;
  block: OieBlockId;
  title: string;
  shortTitle: string;
  summary: string;
  syntax: OieSyntaxRow[];
  watchTip: string;
  commonMistake: string;
  challenge: string;
  code: string;
  stdin: string;
  expectedOutput: string;
}

export const OIE_BLOCKS: Record<OieBlockId, string> = {
  basics: 'Bloque 1 · Primeros pasos (Temas 1–4)',
  structures: 'Bloque 2 · Texto, Vectores y Funciones (Temas 5–8)',
  techniques: 'Bloque 3 · Técnicas y STL Inicial (Temas 9–13)',
};

export const OIE_LESSONS: OieLesson[] = [
  {
    id: 'oie_01_expresiones',
    number: 1,
    block: 'basics',
    title: 'Tema 1 · Expresiones, variables y entrada/salida',
    shortTitle: '1. Expresiones y variables',
    summary:
      'Aprende a guardar datos en variables (int, long long, double), leerlos con cin y mostrar resultados con cout.',
    syntax: [
      { code: 'int x = 5;', meaning: 'Entero hasta ~2·10^9 (descarta decimales).' },
      { code: 'long long big = 10000000000LL;', meaning: 'Entero grande hasta ~9·10^18.' },
      { code: 'double media = 7.5;', meaning: 'Número con decimales.' },
      { code: 'cin >> a >> b;', meaning: 'Lee valores desde la entrada estándar.' },
      { code: 'cout << a + b << endl;', meaning: 'Imprime el resultado y salta de línea.' },
    ],
    watchTip:
      'Observa cómo cambian las cajas de variables al leer con cin y fíjate en la diferencia entre división entera (a / b) y resto (a % b).',
    commonMistake:
      'Dividir dos int (por ejemplo 7 / 2) da 3, no 3.5. Si necesitas decimales usa double o 1.0 * a / b.',
    challenge:
      'Cambia los dos números en Entrada (abajo a la derecha) y prueba a imprimir también el producto a * b.',
    stdin: '17 5',
    expectedOutput: 'Suma: 22\nCociente entero: 3\nResto: 2\nMedia decimal: 8.5\n',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int a, b;
    cin >> a >> b;

    int suma = a + b;
    int cociente = a / b;
    int resto = a % b;
    double media = (a + b) / 2.0;

    cout << "Suma: " << suma << endl;
    cout << "Cociente entero: " << cociente << endl;
    cout << "Resto: " << resto << endl;
    cout << "Media decimal: " << media << endl;
    return 0;
}`,
  },
  {
    id: 'oie_02_condicionales',
    number: 2,
    block: 'basics',
    title: 'Tema 2 · Condicionales (if / else) y comparaciones',
    shortTitle: '2. Condicionales',
    summary:
      'Toma decisiones según condiciones lógicas usando ==, !=, <, <=, && (y), || (o) y ! (no).',
    syntax: [
      { code: 'if (nota >= 9) { ... }', meaning: 'Ejecuta el bloque solo si la condición es cierta.' },
      { code: 'else if (nota >= 5) { ... }', meaning: 'Prueba otra condición si la anterior falló.' },
      { code: 'else { ... }', meaning: 'Se ejecuta si ninguna condición anterior se cumplió.' },
      { code: 'a == b && b > 0', meaning: 'Compara igualdad (==) y combina con Y lógico (&&).' },
    ],
    watchTip:
      'Activa el botón "Predice" arriba y avanza paso a paso para adivinar por qué rama entra el programa antes de que salte.',
    commonMistake:
      'Escribir if (x = 5) con un solo "=" asigna 5 en lugar de comparar. Para comparar igualdad usa siempre "==".',
    challenge:
      'Prueba con la entrada "4 1" o "10 0" y observa cómo cambia el camino resaltado en el código.',
    stdin: '8 1',
    expectedOutput: 'Notable\nAcceso permitido\n',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int nota, entrega;
    cin >> nota >> entrega;

    if (nota >= 9) {
        cout << "Sobresaliente" << endl;
    } else if (nota >= 7) {
        cout << "Notable" << endl;
    } else if (nota >= 5) {
        cout << "Aprobado" << endl;
    } else {
        cout << "Suspenso" << endl;
    }

    if (nota >= 5 && entrega == 1) {
        cout << "Acceso permitido" << endl;
    } else {
        cout << "Revisa la entrega" << endl;
    }
    return 0;
}`,
  },
  {
    id: 'oie_03_bucles',
    number: 3,
    block: 'basics',
    title: 'Tema 3 · Bucles simples (for y while)',
    shortTitle: '3. Bucles simples',
    summary:
      'Repite instrucciones un número conocido de veces con for o mientras se cumpla una condición con while.',
    syntax: [
      { code: 'for (int i = 1; i <= n; i++)', meaning: 'Inicializa i, comprueba condición y avanza en cada vuelta.' },
      { code: 'while (x != 0) { ... }', meaning: 'Repite mientras x sea distinto de 0.' },
      { code: 'suma += x;', meaning: 'Acumula el valor de x dentro de suma.' },
    ],
    watchTip:
      'Mira cómo se consume la entrada número a número mientras "suma" y "contador" se actualizan en cada vuelta del bucle.',
    commonMistake:
      'Olvidar leer el siguiente valor al final de un bucle while provoca un bucle infinito.',
    challenge:
      'Añade más números en Entrada antes del 0 final y comprueba cuántos pasos tarda en sumarlos todos.',
    stdin: '4 7 2 9 0',
    expectedOutput: 'Leidos: 4\nSuma total: 22\n',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int v;
    int contador = 0;
    int suma = 0;

    cin >> v;
    while (v != 0) {
        contador = contador + 1;
        suma = suma + v;
        cin >> v;
    }

    cout << "Leidos: " << contador << endl;
    cout << "Suma total: " << suma << endl;
    return 0;
}`,
  },
  {
    id: 'oie_04_anidados',
    number: 4,
    block: 'basics',
    title: 'Tema 4 · Bucles anidados',
    shortTitle: '4. Bucles anidados',
    summary:
      'Un bucle dentro de otro: por cada vuelta del bucle exterior (j), el bucle interior (i) se ejecuta por completo.',
    syntax: [
      { code: 'for (int j = 1; j <= 3; j++)', meaning: 'Bucle exterior: controla la tabla actual.' },
      { code: '  for (int i = 1; i <= 3; i++)', meaning: 'Bucle interior: recorre de 1 a 3 para cada j.' },
    ],
    watchTip:
      'Fíjate en las variables j e i: j se queda quieto en 1 mientras i pasa por 1, 2 y 3; solo entonces j sube a 2.',
    commonMistake:
      'Usar la misma variable "i" en los dos bucles anidados provoca comportamientos inesperados.',
    challenge:
      'Cambia el límite 3 por 4 o modifica el cout para dibujar un triángulo de asteriscos.',
    stdin: '3',
    expectedOutput: '1 x 1 = 1\n1 x 2 = 2\n1 x 3 = 3\n2 x 1 = 2\n2 x 2 = 4\n2 x 3 = 6\n3 x 1 = 3\n3 x 2 = 6\n3 x 3 = 9\n',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n;
    cin >> n;

    for (int j = 1; j <= n; j = j + 1) {
        for (int i = 1; i <= n; i = i + 1) {
            cout << j << " x " << i << " = " << j * i << endl;
        }
    }
    return 0;
}`,
  },
  {
    id: 'oie_05_char_string',
    number: 5,
    block: 'structures',
    title: 'Tema 5 · Caracteres (char) y texto (string)',
    shortTitle: '5. Char y string',
    summary:
      'Un char guarda un único carácter entre comillas simples (\'a\'). Un string es una secuencia de caracteres accesible por índice desde 0.',
    syntax: [
      { code: "char c = 'A';", meaning: 'Un solo carácter con comillas simples.' },
      { code: 'string s = "OIE";', meaning: 'Cadena de texto con comillas dobles.' },
      { code: 's.size()', meaning: 'Número de caracteres de s.' },
      { code: 's[i]', meaning: 'Accede al carácter en la posición i (de 0 a s.size() - 1).' },
    ],
    watchTip:
      'Observa cómo el índice i avanza por cada letra de la palabra y convierte minúsculas a mayúsculas usando código ASCII.',
    commonMistake:
      'Confundir comillas simples (\'a\' es char) con comillas dobles ("a" es string).',
    challenge:
      'Cambia la palabra en Entrada y prueba a contar cuántas vocales contiene.',
    stdin: 'olimpiada',
    expectedOutput: 'Vocales: 5\nMayus: OLIMPIADA\n',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    string s;
    cin >> s;

    int vocales = 0;
    for (int i = 0; i < (int)s.size(); i++) {
        char c = s[i];
        if (c == 'a' || c == 'e' || c == 'i' || c == 'o' || c == 'u') {
            vocales++;
        }
        if (c >= 'a' && c <= 'z') {
            s[i] = char(c - 'a' + 'A');
        }
    }

    cout << "Vocales: " << vocales << endl;
    cout << "Mayus: " << s << endl;
    return 0;
}`,
  },
  {
    id: 'oie_06_vectores',
    number: 6,
    block: 'structures',
    title: 'Tema 6 · Vectores (vector<T>)',
    shortTitle: '6. Vectores',
    summary:
      'Almacena muchos valores del mismo tipo en posiciones numeradas desde 0 hasta n - 1.',
    syntax: [
      { code: 'vector<int> v(n);', meaning: 'Crea un vector de tamaño n inicializado a 0.' },
      { code: 'vector<int> v = {1, 4, 6};', meaning: 'Inicializa un vector con valores concretos.' },
      { code: 'v.push_back(5);', meaning: 'Añade un elemento al final del vector.' },
      { code: 'v[i]', meaning: 'Lee o modifica el elemento en la posición i.' },
    ],
    watchTip:
      'Mira la animación del vector: el puntero i recorre las celdas de 0 a n-1 mientras "maximo" guarda el mayor valor visto.',
    commonMistake:
      'Acceder a v[n] cuando el vector tiene tamaño n. Las posiciones válidas son siempre de 0 a n - 1.',
    challenge:
      'Modifica el bucle para calcular también el valor mínimo del vector.',
    stdin: '6\n4 9 2 15 7 11',
    expectedOutput: 'Maximo: 15\n',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n;
    cin >> n;

    // @viz array(v, pointers=[i])
    vector<int> v(n);
    for (int i = 0; i < n; i++) {
        cin >> v[i];
    }

    int maximo = v[0];
    for (int i = 1; i < n; i++) {
        if (v[i] > maximo) {
            maximo = v[i];
        }
    }

    cout << "Maximo: " << maximo << endl;
    return 0;
}`,
  },
  {
    id: 'oie_07_matrices',
    number: 7,
    block: 'structures',
    title: 'Tema 7 · Matrices (vector de vectores)',
    shortTitle: '7. Matrices',
    summary:
      'Una matriz es una cuadrícula de filas y columnas representada como vector<vector<int>> mapa(F, vector<int>(C)).',
    syntax: [
      { code: 'vector<vector<int>> mapa(F, vector<int>(C, 0));', meaning: 'Matriz de F filas y C columnas llena de ceros.' },
      { code: 'mapa[r][c]', meaning: 'Casilla en la fila r (0..F-1) y columna c (0..C-1).' },
    ],
    watchTip:
      'Observa cómo se rellena la cuadrícula casilla por casilla siguiendo los dos bucles anidados (fila r, columna c).',
    commonMistake:
      'Intercambiar el orden de los índices: el primer corchete es siempre la fila y el segundo la columna.',
    challenge:
      'Calcula la suma de la diagonal principal (casillas donde r == c).',
    stdin: '3 3\n1 2 3\n4 5 6\n7 8 9',
    expectedOutput: 'Suma total: 45\n',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int F, C;
    cin >> F >> C;

    // @viz dp(mapa)
    vector<vector<int>> mapa(F, vector<int>(C, 0));
    int total = 0;

    for (int r = 0; r < F; r++) {
        for (int c = 0; c < C; c++) {
            cin >> mapa[r][c];
            total += mapa[r][c];
        }
    }

    cout << "Suma total: " << total << endl;
    return 0;
}`,
  },
  {
    id: 'oie_08_funciones',
    number: 8,
    block: 'structures',
    title: 'Tema 8 · Funciones, ámbito y return',
    shortTitle: '8. Funciones',
    summary:
      'Divide el código en bloques reutilizables. Entiende la diferencia entre copiar un parámetro (valor), modificarlo con & (referencia) y devolver un resultado con return.',
    syntax: [
      { code: 'void func(int x)', meaning: 'No devuelve nada; recibe una copia de x.' },
      { code: 'void subir(int &x)', meaning: 'El "&" pasa la variable original por referencia.' },
      { code: 'int doble(int x) { return 2 * x; }', meaning: 'Devuelve un entero al lugar de la llamada.' },
    ],
    watchTip:
      'Compara en el visualizador qué ocurre con x en main(): func1 y func2 NO la cambian, subir(&x) SÍ la modifica y func3 devuelve un valor nuevo.',
    commonMistake:
      'Creer que cambiar un parámetro sin "&" modifica la variable original de main().',
    challenge:
      'Crea una función bool es_par(int n) que devuelva true si n % 2 == 0.',
    stdin: '',
    expectedOutput: 'Tras func1: 0\nTras func2: 0\nTras subir(&x): 5\nTras func3: 8\n',
    code: `#include <bits/stdc++.h>
using namespace std;

void func1() {
    int x = 1;
}

void func2(int x) {
    x = 2;
}

void subir(int &x) {
    x = x + 5;
}

int func3(int x) {
    return x + 3;
}

int main() {
    int x = 0;
    func1();
    cout << "Tras func1: " << x << endl;
    func2(x);
    cout << "Tras func2: " << x << endl;
    subir(x);
    cout << "Tras subir(&x): " << x << endl;
    x = func3(x);
    cout << "Tras func3: " << x << endl;
    return 0;
}`,
  },
  {
    id: 'oie_09_ordenacion',
    number: 9,
    block: 'techniques',
    title: 'Tema 9 · Ordenación con sort',
    shortTitle: '9. Ordenación (sort)',
    summary:
      'Ordena cualquier vector en tiempo O(N log N) con sort(v.begin(), v.end()). Es la base de muchos problemas de olimpiada.',
    syntax: [
      { code: 'sort(v.begin(), v.end());', meaning: 'Ordena el vector de menor a mayor.' },
      { code: 'reverse(v.begin(), v.end());', meaning: 'Invierte el orden del vector.' },
    ],
    watchTip:
      'Observa las barras del vector reordenarse al instante al ejecutar sort() y luego recorre el vector ordenado para hallar la mediana.',
    commonMistake:
      'Olvidar los paréntesis en v.begin() y v.end().',
    challenge:
      'Después de sort(), llama a reverse(v.begin(), v.end()) para obtenerlo de mayor a menor.',
    stdin: '7\n8 3 12 1 9 4 6',
    expectedOutput: 'Ordenado: 1 3 4 6 8 9 12\nMediana: 6\n',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n;
    cin >> n;

    // @viz array(v, pointers=[i], style="bars")
    vector<int> v(n);
    for (int i = 0; i < n; i++) {
        cin >> v[i];
    }

    sort(v.begin(), v.end());

    cout << "Ordenado:";
    for (int i = 0; i < n; i++) {
        cout << " " << v[i];
    }
    cout << endl;
    cout << "Mediana: " << v[n / 2] << endl;
    return 0;
}`,
  },
  {
    id: 'oie_10_recursividad',
    number: 10,
    block: 'techniques',
    title: 'Tema 10 · Recursividad (árbol de llamadas)',
    shortTitle: '10. Recursividad',
    summary:
      'Una función se llama a sí misma para resolver subproblemas más pequeños hasta llegar a un caso base que detiene las llamadas.',
    syntax: [
      { code: 'if (actual.size() == n) { ... return; }', meaning: 'Caso base: detiene la recursión.' },
      { code: 'generar(n, actual + "a");', meaning: 'Llamada recursiva añadiendo una decisión.' },
    ],
    watchTip:
      'Mira cómo crece el Árbol de Recursión: cada nodo se ramifica en "a" y "b" hasta llegar a las hojas (aaa, aab, aba...).',
    commonMistake:
      'Olvidar el caso base o no acercarse a él provoca recursión infinita.',
    challenge:
      'Cambia la entrada de 3 a 2 o añade una tercera letra "c" para ver cómo se multiplica el árbol.',
    stdin: '3',
    expectedOutput: 'aaa\naab\naba\nabb\nbaa\nbab\nbba\nbbb\n',
    code: `#include <bits/stdc++.h>
using namespace std;

// @viz recursion(generar)
void generar(int n, string actual) {
    if ((int)actual.size() == n) {
        cout << actual << endl;
        return;
    }
    generar(n, actual + "a");
    generar(n, actual + "b");
}

int main() {
    int n;
    cin >> n;
    generar(n, "");
    return 0;
}`,
  },
  {
    id: 'oie_11_busqueda_binaria',
    number: 11,
    block: 'techniques',
    title: 'Tema 11 · Búsqueda binaria',
    shortTitle: '11. Búsqueda binaria',
    summary:
      'En un vector ordenado, descarta la mitad del rango en cada paso comparando con el elemento central mid.',
    syntax: [
      { code: 'int mid = lo + (hi - lo) / 2;', meaning: 'Punto medio seguro sin desbordamiento.' },
      { code: 'if (a[mid] < objetivo) lo = mid + 1;', meaning: 'Descarta la mitad izquierda.' },
      { code: 'else hi = mid - 1;', meaning: 'Descarta la mitad derecha.' },
    ],
    watchTip:
      'Observa cómo las zonas descartadas se atenúan mientras los punteros lo, mid y hi se cierran sobre el objetivo en solo 3 pasos.',
    commonMistake:
      'Aplicar búsqueda binaria sobre un vector que NO está ordenado, o actualizar lo = mid en lugar de mid + 1 creando un bucle infinito.',
    challenge:
      'Cambia el segundo número de Entrada (el objetivo 14) por 23 o por un número que no esté, como 15.',
    stdin: '8 14\n2 5 8 12 14 19 23 30',
    expectedOutput: 'Encontrado en indice: 4\n',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n, objetivo;
    cin >> n >> objetivo;

    // @viz bsearch(a, low=lo, high=hi, mid=mid)
    vector<int> a(n);
    for (int i = 0; i < n; i++) {
        cin >> a[i];
    }

    int lo = 0, hi = n - 1, pos = -1;
    while (lo <= hi) {
        int mid = lo + (hi - lo) / 2;
        if (a[mid] == objetivo) {
            pos = mid;
            break;
        } else if (a[mid] < objetivo) {
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }

    cout << "Encontrado en indice: " << pos << endl;
    return 0;
}`,
  },
  {
    id: 'oie_12_set_pair',
    number: 12,
    block: 'techniques',
    title: 'Tema 12 · Conjuntos (set) y Pares (pair)',
    shortTitle: '12. Set y Pair',
    summary:
      'Un set guarda elementos ordenados y sin duplicados. Un pair agrupa dos valores (first y second) en una sola variable.',
    syntax: [
      { code: 'set<int> s;', meaning: 'Conjunto ordenado sin elementos repetidos.' },
      { code: 's.insert(x);', meaning: 'Inserta x (si ya estaba, no se duplica).' },
      { code: 's.count(x)', meaning: 'Devuelve 1 si x está en el set, 0 si no.' },
      { code: 'pair<int, int> p = {3, 7};', meaning: 'Par de valores: p.first es 3, p.second es 7.' },
    ],
    watchTip:
      'Fíjate en el contenedor "unicos": cuando llega un número repetido (como el 5 o el 2), el set lo ignora y mantiene todo ordenado.',
    commonMistake:
      'Intentar acceder a un set con s[0]. Los sets no tienen índice posicional; se recorren con for (int x : s).',
    challenge:
      'Añade más números repetidos en la Entrada y comprueba el tamaño final unicos.size().',
    stdin: '6\n5 2 8 2 5 1',
    expectedOutput: 'Unicos (4): 1 2 5 8\nMejor par: (8, 1)\n',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n;
    cin >> n;

    set<int> unicos;
    int primero = 0, mayor = -1;
    for (int i = 0; i < n; i++) {
        int x;
        cin >> x;
        unicos.insert(x);
        if (x > mayor) {
            mayor = x;
            primero = i;
        }
    }

    pair<int, int> mejor = {mayor, unicos.count(1)};

    cout << "Unicos (" << unicos.size() << "):";
    for (int x : unicos) {
        cout << " " << x;
    }
    cout << endl;
    cout << "Mejor par: (" << mejor.first << ", " << mejor.second << ")" << endl;
    return 0;
}`,
  },
  {
    id: 'oie_13_map',
    number: 13,
    block: 'techniques',
    title: 'Tema 13 · Diccionarios (map)',
    shortTitle: '13. Map (clave -> valor)',
    summary:
      'Un map asocia cada clave con un valor, manteniéndolas ordenadas. Es ideal para contar frecuencias de palabras o números grandes.',
    syntax: [
      { code: 'map<string, int> freq;', meaning: 'Mapa de clave string a valor int.' },
      { code: 'freq[palabra]++;', meaning: 'Si no existía, empieza en 0 y suma 1.' },
      { code: 'for (auto it : freq)', meaning: 'Recorre pares ordenados: it.first (clave), it.second (valor).' },
    ],
    watchTip:
      'Mira cómo la tabla del map crea nuevas claves automáticamente en orden alfabético y aumenta su contador en vivo.',
    commonMistake:
      'Consultar m[clave] solo para comprobar si existe crea la clave con valor 0. Para comprobar sin insertar usa m.count(clave).',
    challenge:
      'Añade nuevos nombres en la Entrada y comprueba cuál aparece más veces.',
    stdin: '6\nana luis ana eva luis ana',
    expectedOutput: 'ana -> 3\neva -> 1\nluis -> 2\n',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n;
    cin >> n;

    // @viz stl(freq, container="map")
    map<string, int> freq;
    for (int i = 0; i < n; i++) {
        string nombre;
        cin >> nombre;
        freq[nombre]++;
    }

    for (auto it : freq) {
        cout << it.first << " -> " << it.second << endl;
    }
    return 0;
}`,
  },
];

export function getOieLessonById(id: string): OieLesson {
  return OIE_LESSONS.find((l) => l.id === id) ?? OIE_LESSONS[0];
}
