export interface OieQuickCheck {
  id: string;
  question: string;
  code: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export const OIE_QUICK_CHECKS: Record<string, OieQuickCheck[]> = {
  "oie_01_expresiones": [
    {
      "id": "qc_01_div",
      "question": "¿Qué imprime este programa?",
      "code": "#include <iostream>\nusing namespace std;\n\nint main() {\n    int a = 7, b = 2;\n    cout << a / b << \" \" << a % b << endl;\n    return 0;\n}",
      "options": [
        "3.5 1",
        "3 1",
        "3 0",
        "4 1"
      ],
      "correctIndex": 1,
      "explanation": "Al dividir dos int, C++ descarta la parte decimal (7 / 2 == 3) y % devuelve el resto de la división entera (7 % 2 == 1)."
    },
    {
      "id": "qc_01_assign",
      "question": "¿Qué valor se muestra en pantalla?",
      "code": "#include <iostream>\nusing namespace std;\n\nint main() {\n    int x = 3;\n    x = x + 4;\n    int y = x * 2;\n    cout << y << endl;\n    return 0;\n}",
      "options": [
        "6",
        "10",
        "14",
        "11"
      ],
      "correctIndex": 2,
      "explanation": "Primero x pasa de 3 a 7 (3 + 4). Después y calcula 7 * 2, que es 14."
    }
  ],
  "oie_02_condicionales": [
    {
      "id": "qc_02_and",
      "question": "¿Qué letra se imprime?",
      "code": "#include <iostream>\nusing namespace std;\n\nint main() {\n    int x = 5;\n    if (x > 3 && x < 10) cout << \"A\" << endl;\n    else cout << \"B\" << endl;\n    return 0;\n}",
      "options": [
        "A",
        "B",
        "AB",
        "No imprime nada"
      ],
      "correctIndex": 0,
      "explanation": "Con && deben cumplirse ambas partes: 5 > 3 es cierto y 5 < 10 también, así que entra en el if e imprime A."
    },
    {
      "id": "qc_02_or",
      "question": "¿Cuál es la salida exacta?",
      "code": "#include <iostream>\nusing namespace std;\n\nint main() {\n    int a = 4, b = 9;\n    if (a > 5 || b == 9) cout << \"SI\" << endl;\n    else cout << \"NO\" << endl;\n    return 0;\n}",
      "options": [
        "SI",
        "NO",
        "Error de compilación",
        "9"
      ],
      "correctIndex": 0,
      "explanation": "Con || basta con que una de las dos condiciones sea cierta. Aunque a > 5 es falso, b == 9 es cierto."
    }
  ],
  "oie_03_bucles": [
    {
      "id": "qc_03_for",
      "question": "¿Cuánto vale s al terminar el bucle?",
      "code": "#include <iostream>\nusing namespace std;\n\nint main() {\n    int s = 0;\n    for (int i = 1; i <= 4; i++) {\n        s += i;\n    }\n    cout << s << endl;\n    return 0;\n}",
      "options": [
        "6",
        "10",
        "15",
        "4"
      ],
      "correctIndex": 1,
      "explanation": "Como la condición es i <= 4, suma 1 + 2 + 3 + 4 = 10."
    },
    {
      "id": "qc_03_while",
      "question": "¿Qué número imprime este while?",
      "code": "#include <iostream>\nusing namespace std;\n\nint main() {\n    int n = 123, c = 0;\n    while (n > 0) {\n        n /= 10;\n        c++;\n    }\n    cout << c << endl;\n    return 0;\n}",
      "options": [
        "2",
        "3",
        "4",
        "123"
      ],
      "correctIndex": 1,
      "explanation": "En cada vuelta se quita el último dígito: 123 -> 12 -> 1 -> 0. Da 3 vueltas, contando los dígitos de n."
    }
  ],
  "oie_04_anidados": [
    {
      "id": "qc_04_rect",
      "question": "¿Cuántas veces se ejecuta cnt++?",
      "code": "#include <iostream>\nusing namespace std;\n\nint main() {\n    int cnt = 0;\n    for (int i = 0; i < 3; i++) {\n        for (int j = 0; j < 4; j++) {\n            cnt++;\n        }\n    }\n    cout << cnt << endl;\n    return 0;\n}",
      "options": [
        "7",
        "12",
        "9",
        "16"
      ],
      "correctIndex": 1,
      "explanation": "El bucle exterior da 3 vueltas y, por cada una, el interior da 4 vueltas: 3 * 4 = 12."
    },
    {
      "id": "qc_04_tri",
      "question": "¿Qué imprime este triángulo de bucles?",
      "code": "#include <iostream>\nusing namespace std;\n\nint main() {\n    int s = 0;\n    for (int i = 1; i <= 3; i++) {\n        for (int j = 1; j <= i; j++) {\n            s++;\n        }\n    }\n    cout << s << endl;\n    return 0;\n}",
      "options": [
        "3",
        "6",
        "9",
        "5"
      ],
      "correctIndex": 1,
      "explanation": "El bucle interior da 1 vuelta cuando i=1, 2 cuando i=2 y 3 cuando i=3: 1 + 2 + 3 = 6."
    }
  ],
  "oie_05_char_string": [
    {
      "id": "qc_05_idx",
      "question": "¿Qué aparece en pantalla?",
      "code": "#include <iostream>\n#include <string>\nusing namespace std;\n\nint main() {\n    string s = \"hola\";\n    cout << s[1] << s.size() << endl;\n    return 0;\n}",
      "options": [
        "h4",
        "o4",
        "o3",
        "l4"
      ],
      "correctIndex": 1,
      "explanation": "Las posiciones empiezan en 0 ('h' es s[0], 'o' es s[1]) y \"hola\" tiene longitud 4."
    },
    {
      "id": "qc_05_ascii",
      "question": "¿Qué carácter imprime el código?",
      "code": "#include <iostream>\nusing namespace std;\n\nint main() {\n    char c = 'a' + 2;\n    cout << c << endl;\n    return 0;\n}",
      "options": [
        "a2",
        "b",
        "c",
        "99"
      ],
      "correctIndex": 2,
      "explanation": "En la tabla ASCII las letras minúsculas son consecutivas: avanzar 2 posiciones desde 'a' da 'c', y como c es char imprime la letra."
    }
  ],
  "oie_06_vectores": [
    {
      "id": "qc_06_sum",
      "question": "¿Qué suma imprime este programa?",
      "code": "#include <iostream>\n#include <vector>\nusing namespace std;\n\nint main() {\n    vector<int> v = {4, 7, 2, 9};\n    cout << v[0] + v[3] << endl;\n    return 0;\n}",
      "options": [
        "11",
        "13",
        "6",
        "9"
      ],
      "correctIndex": 1,
      "explanation": "v[0] es el primer elemento (4) y v[3] es el último elemento (9), así que 4 + 9 = 13."
    },
    {
      "id": "qc_06_push",
      "question": "¿Cuál es la salida?",
      "code": "#include <iostream>\n#include <vector>\nusing namespace std;\n\nint main() {\n    vector<int> v(3, 5);\n    v.push_back(1);\n    cout << v.size() << \" \" << v[2] << endl;\n    return 0;\n}",
      "options": [
        "4 5",
        "4 1",
        "3 5",
        "5 1"
      ],
      "correctIndex": 0,
      "explanation": "vector<int> v(3, 5) crea {5, 5, 5}. Tras push_back(1) el tamaño es 4 y v[2] sigue siendo 5 (el 1 está en v[3])."
    }
  ],
  "oie_07_matrices": [
    {
      "id": "qc_07_rc",
      "question": "¿Qué elemento se imprime?",
      "code": "#include <iostream>\n#include <vector>\nusing namespace std;\n\nint main() {\n    vector<vector<int>> m = {{1, 2, 3}, {4, 5, 6}};\n    cout << m[1][0] << endl;\n    return 0;\n}",
      "options": [
        "2",
        "4",
        "1",
        "5"
      ],
      "correctIndex": 1,
      "explanation": "El primer índice es la fila (1 es la segunda fila: {4, 5, 6}) y el segundo es la columna (0 es el primer elemento: 4)."
    },
    {
      "id": "qc_07_init",
      "question": "¿Qué resultado imprime?",
      "code": "#include <iostream>\n#include <vector>\nusing namespace std;\n\nint main() {\n    vector<vector<int>> m(2, vector<int>(3, 0));\n    m[0][2] = 9;\n    cout << m[0][2] + m[1][2] << endl;\n    return 0;\n}",
      "options": [
        "0",
        "9",
        "18",
        "Error fuera de rango"
      ],
      "correctIndex": 1,
      "explanation": "Todas las casillas empiezan en 0. Solo se modifica m[0][2] a 9, mientras m[1][2] sigue siendo 0: 9 + 0 = 9."
    }
  ],
  "oie_08_funciones": [
    {
      "id": "qc_08_val",
      "question": "¿Qué imprime main al final?",
      "code": "#include <iostream>\nusing namespace std;\n\nvoid cambia(int x) {\n    x = 10;\n}\n\nint main() {\n    int x = 3;\n    cambia(x);\n    cout << x << endl;\n    return 0;\n}",
      "options": [
        "10",
        "3",
        "13",
        "0"
      ],
      "correctIndex": 1,
      "explanation": "El parámetro int x se pasa por valor (una copia). Cambiar la copia dentro de cambia() no modifica la variable x de main()."
    },
    {
      "id": "qc_08_ref",
      "question": "¿Y ahora con el símbolo & en el parámetro?",
      "code": "#include <iostream>\nusing namespace std;\n\nvoid doble(int &x) {\n    x *= 2;\n}\n\nint main() {\n    int a = 6;\n    doble(a);\n    cout << a << endl;\n    return 0;\n}",
      "options": [
        "6",
        "12",
        "2",
        "36"
      ],
      "correctIndex": 1,
      "explanation": "Al pasar int &x por referencia, doble() trabaja directamente sobre la variable original a, multiplicándola por 2."
    }
  ],
  "oie_09_ordenacion": [
    {
      "id": "qc_09_sort",
      "question": "¿Qué imprime tras ordenar el vector?",
      "code": "#include <iostream>\n#include <vector>\n#include <algorithm>\nusing namespace std;\n\nint main() {\n    vector<int> v = {5, 1, 4, 2};\n    sort(v.begin(), v.end());\n    cout << v[0] << \" \" << v[3] << endl;\n    return 0;\n}",
      "options": [
        "5 1",
        "1 5",
        "1 4",
        "2 5"
      ],
      "correctIndex": 1,
      "explanation": "sort ordena de menor a mayor: {1, 2, 4, 5}. El mínimo queda en v[0] (1) y el máximo en v[3] (5)."
    },
    {
      "id": "qc_09_pair",
      "question": "¿Qué pareja queda en p[1] tras ordenar?",
      "code": "#include <iostream>\n#include <vector>\n#include <algorithm>\nusing namespace std;\n\nint main() {\n    vector<pair<int, int>> p = {{2, 5}, {1, 9}, {2, 1}};\n    sort(p.begin(), p.end());\n    cout << p[1].first << \" \" << p[1].second << endl;\n    return 0;\n}",
      "options": [
        "1 9",
        "2 5",
        "2 1",
        "1 2"
      ],
      "correctIndex": 2,
      "explanation": "pair ordena primero por .first y empata por .second: {1, 9}, {2, 1}, {2, 5}. Por tanto p[1] es {2, 1}."
    }
  ],
  "oie_10_recursividad": [
    {
      "id": "qc_10_fact",
      "question": "¿Qué devuelve f(4)?",
      "code": "#include <iostream>\nusing namespace std;\n\nint f(int n) {\n    if (n <= 1) return 1;\n    return n * f(n - 1);\n}\n\nint main() {\n    cout << f(4) << endl;\n    return 0;\n}",
      "options": [
        "10",
        "16",
        "24",
        "6"
      ],
      "correctIndex": 2,
      "explanation": "Calcula el factorial: 4 * 3 * 2 * 1 = 24."
    },
    {
      "id": "qc_10_half",
      "question": "¿Qué imprime g(5)?",
      "code": "#include <iostream>\nusing namespace std;\n\nint g(int n) {\n    if (n == 0) return 0;\n    return 1 + g(n / 2);\n}\n\nint main() {\n    cout << g(5) << endl;\n    return 0;\n}",
      "options": [
        "2",
        "3",
        "5",
        "4"
      ],
      "correctIndex": 1,
      "explanation": "Las llamadas son g(5) -> g(2) -> g(1) -> g(0). Suma 1 + 1 + 1 + 0 = 3."
    }
  ],
  "oie_11_busqueda_binaria": [
    {
      "id": "qc_11_mid",
      "question": "¿Qué valor del vector se mira en la primera iteración?",
      "code": "#include <iostream>\n#include <vector>\nusing namespace std;\n\nint main() {\n    vector<int> v = {2, 5, 8, 12, 16};\n    int lo = 0, hi = 4;\n    int mid = lo + (hi - lo) / 2;\n    cout << v[mid] << endl;\n    return 0;\n}",
      "options": [
        "5",
        "8",
        "12",
        "2"
      ],
      "correctIndex": 1,
      "explanation": "mid = 0 + (4 - 0) / 2 = 2, y el elemento en la posición 2 es 8."
    },
    {
      "id": "qc_11_steps",
      "question": "Si buscas un número entre 1 y 1000 dividiendo el rango por la mitad en cada pregunta, ¿cuántas preguntas necesitas como máximo?",
      "code": "#include <iostream>\nusing namespace std;\n\nint main() {\n    int n = 1000, preguntas = 0;\n    while (n > 0) {\n        n /= 2;\n        preguntas++;\n    }\n    cout << preguntas << endl;\n    return 0;\n}",
      "options": [
        "10",
        "50",
        "100",
        "500"
      ],
      "correctIndex": 0,
      "explanation": "Cada pregunta descarta la mitad: como 2^10 = 1024 > 1000, bastan como máximo 10 preguntas."
    }
  ],
  "oie_12_set_pair": [
    {
      "id": "qc_12_size",
      "question": "¿Qué tamaño imprime el set?",
      "code": "#include <iostream>\n#include <set>\nusing namespace std;\n\nint main() {\n    set<int> s;\n    s.insert(5);\n    s.insert(2);\n    s.insert(5);\n    cout << s.size() << endl;\n    return 0;\n}",
      "options": [
        "3",
        "2",
        "1",
        "5"
      ],
      "correctIndex": 1,
      "explanation": "Un set ignora elementos repetidos. Solo guarda {2, 5}, así que s.size() es 2."
    },
    {
      "id": "qc_12_order",
      "question": "¿En qué orden se imprimen los números?",
      "code": "#include <iostream>\n#include <set>\nusing namespace std;\n\nint main() {\n    set<int> s = {9, 3, 6};\n    for (auto x : s) cout << x << \" \";\n    cout << endl;\n    return 0;\n}",
      "options": [
        "9 3 6",
        "3 6 9",
        "6 3 9",
        "9 6 3"
      ],
      "correctIndex": 1,
      "explanation": "set mantiene sus elementos ordenados automáticamente de menor a mayor: 3 6 9."
    }
  ],
  "oie_13_map": [
    {
      "id": "qc_13_acc",
      "question": "¿Qué imprime este map de frecuencias?",
      "code": "#include <iostream>\n#include <map>\n#include <string>\nusing namespace std;\n\nint main() {\n    map<string, int> m;\n    m[\"ana\"] += 2;\n    m[\"ana\"] += 3;\n    cout << m[\"ana\"] << endl;\n    return 0;\n}",
      "options": [
        "3",
        "5",
        "2",
        "Error porque ana no existía"
      ],
      "correctIndex": 1,
      "explanation": "Al acceder por primera vez con m[\"ana\"] se inicializa a 0 y luego suma 2 y después 3, dando 5."
    },
    {
      "id": "qc_13_ghost",
      "question": "Cuidado con el truco de [ ]: ¿qué imprime este código?",
      "code": "#include <iostream>\n#include <map>\n#include <string>\nusing namespace std;\n\nint main() {\n    map<string, int> m;\n    m[\"b\"] = 1;\n    int x = m[\"a\"];\n    cout << m.size() << \" \" << x << endl;\n    return 0;\n}",
      "options": [
        "1 0",
        "2 0",
        "1 1",
        "2 1"
      ],
      "correctIndex": 1,
      "explanation": "Consultar m[\"a\"] crea la clave \"a\" con valor 0 dentro del map, por lo que m.size() sube a 2. Para consultar sin insertar usa m.count(\"a\")."
    }
  ]
};

export function getQuickChecksForLesson(lessonId: string): OieQuickCheck[] {
  return OIE_QUICK_CHECKS[lessonId] ?? [];
}
