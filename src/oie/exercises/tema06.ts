import type { OieExercise } from './types';

export const TEMA_06_EXERCISES: OieExercise[] = [
  {
    "id": "aer_337",
    "lessonId": "oie_06_vectores",
    "source": "AceptaElReto #337",
    "title": "La abuela María",
    "statement": "Lee 6 alturas de dientes superiores y 6 de dientes inferiores. Imprime \"SI\" si todos los pares encajan exactamente (misma suma arriba[i] + abajo[i] en las 6 posiciones) o \"NO\" si quedan huecos.",
    "hint": "Guarda ambos vectores de tamaño 6, calcula suma = arriba[0] + abajo[0] y comprueba que los otros 5 pares sumen igual.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    vector<int> arriba(6), abajo(6);\n    for (int i = 0; i < 6; i++) cin >> arriba[i];\n    for (int i = 0; i < 6; i++) cin >> abajo[i];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // @viz array(arriba, pointers=[i])\n    vector<int> arriba(6), abajo(6);\n    for (int i = 0; i < 6; i++) cin >> arriba[i];\n    for (int i = 0; i < 6; i++) cin >> abajo[i];\n    int objetivo = arriba[0] + abajo[0];\n    bool ok = true;\n    for (int i = 1; i < 6; i++) {\n        if (arriba[i] + abajo[i] != objetivo) ok = false;\n    }\n    cout << (ok ? \"SI\" : \"NO\") << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Encajan",
        "stdin": "1 3 1 3 1 3\n3 1 3 1 3 1",
        "expectedOutput": "SI\n"
      },
      {
        "name": "Queda hueco",
        "stdin": "1 1 1 1 1 1\n1 2 1 1 1 1",
        "expectedOutput": "NO\n"
      }
    ]
  },
  {
    "id": "aer_168",
    "lessonId": "oie_06_vectores",
    "source": "AceptaElReto #168",
    "title": "La pieza perdida",
    "statement": "Un puzle tiene n piezas numeradas de 1 a n, pero falta una. Lee n y las n-1 piezas que tienes, e imprime cuál falta.",
    "hint": "Crea vector<int> visto(n + 1, 0), marca visto[x] = 1 para cada pieza leída y busca qué índice de 1..n sigue en 0.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // @viz array(visto, pointers=[i])\n    vector<int> visto(n + 1, 0);\n    for (int i = 0; i < n - 1; i++) {\n        int x;\n        cin >> x;\n        visto[x] = 1;\n    }\n    for (int i = 1; i <= n; i++) {\n        if (visto[i] == 0) cout << i << endl;\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "10\n1 2 3 5 6 7 8 9 10",
        "expectedOutput": "4\n"
      },
      {
        "name": "Ejemplo 2",
        "stdin": "8\n6 4 3 2 1 8 7",
        "expectedOutput": "5\n"
      }
    ]
  },
  {
    "id": "aer_172",
    "lessonId": "oie_06_vectores",
    "source": "AceptaElReto #172",
    "title": "El pan en las bodas",
    "statement": "En una mesa circular de n sillas, 'I' indica que alguien comió el pan de su izquierda, 'D' el de su derecha y '.' aún ninguno. Imprime \"TODOS COMEN\" si todos podrán comer o \"ALGUNO NO COME\" si ya es imposible.",
    "hint": "Piensa en el principio del palomar en una mesa redonda: si alguien ya eligió 'I' y otro eligió 'D', entre ellos quedará gente con menos panes que personas.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    string mesa;\n    cin >> n >> mesa;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    string mesa;\n    cin >> n >> mesa;\n    bool hayI = false, hayD = false;\n    for (int i = 0; i < n; i++) {\n        if (mesa[i] == 'I') hayI = true;\n        if (mesa[i] == 'D') hayD = true;\n    }\n    if (hayI && hayD) cout << \"ALGUNO NO COME\" << endl;\n    else cout << \"TODOS COMEN\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Solo I",
        "stdin": "6 .I....",
        "expectedOutput": "TODOS COMEN\n"
      },
      {
        "name": "D e I",
        "stdin": "6 .D.I..",
        "expectedOutput": "ALGUNO NO COME\n"
      },
      {
        "name": "Vacía",
        "stdin": "4 ....",
        "expectedOutput": "TODOS COMEN\n"
      }
    ]
  },
  {
    "id": "aer_194",
    "lessonId": "oie_06_vectores",
    "source": "AceptaElReto #194",
    "title": "Salvemos al lince ibérico",
    "statement": "Lee una carretera hecha de '.' (sin valla) y 'X' (vallado). Cada túnel cubre su tramo y los dos adyacentes (3 tramos seguidos). Imprime el mínimo de túneles necesarios para proteger todos los '.'.",
    "hint": "Recorre de izquierda a derecha: al encontrar un '.', pon un túnel en i+1 (cubre i, i+1 e i+2), suma 1 y salta i += 3.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string s;\n    cin >> s;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string s;\n    cin >> s;\n    int tuneles = 0;\n    int i = 0;\n    while (i < (int)s.size()) {\n        if (s[i] == '.') {\n            tuneles++;\n            i += 3;\n        } else {\n            i++;\n        }\n    }\n    cout << tuneles << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "...",
        "expectedOutput": "1\n"
      },
      {
        "name": "Ejemplo 2",
        "stdin": "...X.",
        "expectedOutput": "2\n"
      },
      {
        "name": "Ejemplo 3",
        "stdin": "XXX.X.",
        "expectedOutput": "1\n"
      }
    ]
  },
  {
    "id": "aer_171",
    "lessonId": "oie_06_vectores",
    "source": "AceptaElReto #171",
    "title": "Abadías pirenáicas",
    "statement": "Lee n y las alturas de n montañas ordenadas de Oeste a Este. Solo se puede construir una abadía en una montaña si es estrictamente más alta que TODAS las que tiene al Este (a su derecha). ¿Cuántas caben?",
    "hint": "Guarda las alturas en un vector y recórrelo de derecha a izquierda (desde n-1 hasta 0) guardando el máximo visto hasta el momento.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    vector<int> h(n);\n    for (int i = 0; i < n; i++) cin >> h[i];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // @viz array(h, pointers=[i], style=\"bars\")\n    vector<int> h(n);\n    for (int i = 0; i < n; i++) cin >> h[i];\n    int maxEste = -1;\n    int abadias = 0;\n    for (int i = n - 1; i >= 0; i--) {\n        if (h[i] > maxEste) {\n            abadias++;\n            maxEste = h[i];\n        }\n    }\n    cout << abadias << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "5 3000 3500 3200 3400 3200",
        "expectedOutput": "3\n"
      },
      {
        "name": "Ejemplo 2",
        "stdin": "4 4000 3500 3500 3200",
        "expectedOutput": "3\n"
      }
    ]
  },
  {
    "id": "aer_212",
    "lessonId": "oie_06_vectores",
    "source": "AceptaElReto #212",
    "title": "Operación asfalto",
    "statement": "Lee el número de calles C, el de intersecciones I (1..I) y los C pares (u, v) de cada calle. Imprime \"SI\" si se pueden asfaltar todas sin repetir ninguna calle (camino euleriano) o \"NO\" si es imposible.",
    "hint": "Cuenta el grado (número de calles conectadas) de cada intersección en vector<int> grado(I + 1, 0). Existe recorrido si hay 0 o 2 intersecciones con grado impar.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int calles, inter;\n    cin >> calles >> inter;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int calles, inter;\n    cin >> calles >> inter;\n    // @viz array(grado, pointers=[i])\n    vector<int> grado(inter + 1, 0);\n    for (int i = 0; i < calles; i++) {\n        int u, v;\n        cin >> u >> v;\n        grado[u]++;\n        grado[v]++;\n    }\n    int impares = 0;\n    for (int i = 1; i <= inter; i++) {\n        if (grado[i] % 2 == 1) impares++;\n    }\n    if (impares == 0 || impares == 2) cout << \"SI\" << endl;\n    else cout << \"NO\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ciudad 1 (ciclo)",
        "stdin": "6\n5\n1 2\n1 3\n2 3\n3 4\n4 5\n3 5",
        "expectedOutput": "SI\n"
      },
      {
        "name": "Ciudad 2 (camino)",
        "stdin": "7\n5\n1 2\n1 3\n2 3\n3 5\n2 1\n3 4\n4 5",
        "expectedOutput": "SI\n"
      },
      {
        "name": "Ciudad 3 (imposible)",
        "stdin": "8\n5\n1 2\n1 3\n2 3\n1 4\n2 5\n3 5\n3 4\n4 5",
        "expectedOutput": "NO\n"
      }
    ]
  }
];
