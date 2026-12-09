import type { OieExercise } from './types';

export const TEMA_12_EXERCISES: OieExercise[] = [
  {
    "id": "aer_139",
    "lessonId": "oie_12_set_pair",
    "source": "AceptaElReto #139",
    "title": "Números cubifinitos",
    "statement": "Lee un número positivo n. Reemplázalo por la suma de los cubos de sus dígitos hasta llegar a 1 o repetir un valor ya visto. Muestra la secuencia separada por \" - \" y \" -> cubifinito.\" o \" -> no cubifinito.\".",
    "hint": "Guarda cada valor visitado en un set<int> visto. Mientras n != 1 y !visto.count(n), insértalo, calcula el siguiente y muéstralo.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    set<int> visto;\n    cout << n;\n    while (n != 1 && !visto.count(n)) {\n        visto.insert(n);\n        int suma = 0, tmp = n;\n        while (tmp > 0) {\n            int d = tmp % 10;\n            suma += d * d * d;\n            tmp /= 10;\n        }\n        n = suma;\n        cout << \" - \" << n;\n    }\n    if (n == 1) cout << \" -> cubifinito.\" << endl;\n    else cout << \" -> no cubifinito.\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "1",
        "stdin": "1",
        "expectedOutput": "1 -> cubifinito.\n"
      },
      {
        "name": "10",
        "stdin": "10",
        "expectedOutput": "10 - 1 -> cubifinito.\n"
      },
      {
        "name": "1243",
        "stdin": "1243",
        "expectedOutput": "1243 - 100 - 1 -> cubifinito.\n"
      },
      {
        "name": "513 (ciclo)",
        "stdin": "513",
        "expectedOutput": "513 - 153 - 153 -> no cubifinito.\n"
      }
    ]
  },
  {
    "id": "aer_185",
    "lessonId": "oie_12_set_pair",
    "source": "AceptaElReto #185",
    "title": "Potitos",
    "statement": "Lee n potitos. Cada línea empieza por \"SI:\" o \"NO:\" seguida de ingredientes acabados en \"FIN\". Imprime en orden alfabético los ingredientes que aparecen en potitos \"NO:\" pero nunca en \"SI:\".",
    "hint": "Usa dos conjuntos: set<string> gustan y set<string> sospechosos. Al final recorre sospechosos (ya viene ordenado alfabéticamente) e imprime los que no estén en gustan.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    set<string> gustan, sospechosos;\n    for (int i = 0; i < n; i++) {\n        string tipo, ing;\n        cin >> tipo >> ing;\n        while (ing != \"FIN\") {\n            if (tipo == \"SI:\") gustan.insert(ing);\n            else sospechosos.insert(ing);\n            cin >> ing;\n        }\n    }\n    bool primero = true;\n    for (auto ing : sospechosos) {\n        if (!gustan.count(ing)) {\n            if (!primero) cout << \" \";\n            cout << ing;\n            primero = false;\n        }\n    }\n    cout << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "3\nSI: patata maiz tomate FIN\nNO: patata puerro guisantes pollo FIN\nSI: tomate zanahoria puerro pollo calabacin arroz FIN",
        "expectedOutput": "guisantes\n"
      },
      {
        "name": "Ejemplo 2",
        "stdin": "2\nSI: tomate zanahoria pollo calabacin arroz FIN\nNO: tomate ternera puerro FIN",
        "expectedOutput": "puerro ternera\n"
      }
    ]
  },
  {
    "id": "aer_521",
    "lessonId": "oie_12_set_pair",
    "source": "AceptaElReto #521",
    "title": "¿Podemos empezar?",
    "statement": "Un edificio tiene P pisos y L letras por piso. Llegan A asistentes indicando (piso, letra). Imprime \"EMPEZAMOS\" si hay al menos la mitad (por exceso) de viviendas distintas, o \"ESPERAMOS\".",
    "hint": "Guarda cada pareja make_pair(piso, letra) en un set<pair<int, char>> viviendas. La mitad por exceso es (P * L + 1) / 2.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int P, L, A;\n    cin >> P >> L >> A;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int P, L, A;\n    cin >> P >> L >> A;\n    set<pair<int, char>> viviendas;\n    for (int i = 0; i < A; i++) {\n        int piso;\n        char letra;\n        cin >> piso >> letra;\n        viviendas.insert(make_pair(piso, letra));\n    }\n    int necesario = (P * L + 1) / 2;\n    if ((int)viviendas.size() >= necesario) cout << \"EMPEZAMOS\" << endl;\n    else cout << \"ESPERAMOS\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Hay cuórum",
        "stdin": "4 1 3\n1 A 2 A 1 A",
        "expectedOutput": "EMPEZAMOS\n"
      },
      {
        "name": "Faltan vecinos",
        "stdin": "1 5 3\n1 E 1 E 1 C",
        "expectedOutput": "ESPERAMOS\n"
      }
    ]
  },
  {
    "id": "aer_505",
    "lessonId": "oie_12_set_pair",
    "source": "AceptaElReto #505",
    "title": "Volando drones",
    "isStar": true,
    "statement": "Tienes N drones, A pilas de 9V y B pilas de 1.5V con sus horas de carga. Cada sábado vuelan hasta N drones eligiendo siempre las pilas con mayor carga; cada dron vuela min(a, b) horas y la pila sobrante vuelve a la caja al acabar el sábado. Imprime las horas totales de cada sábado.",
    "hint": "Usa dos priority_queue<int> (para sacar siempre la pila más cargada de 9V y de 1.5V). Guarda las sobrantes del sábado en dos vectores y re-insértalas al terminar el sábado.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n, a, b;\n    cin >> n >> a >> b;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n, a, b;\n    cin >> n >> a >> b;\n    priority_queue<int> pq9, pq15;\n    for (int i = 0; i < a; i++) { int x; cin >> x; pq9.push(x); }\n    for (int i = 0; i < b; i++) { int x; cin >> x; pq15.push(x); }\n    bool primero = true;\n    while (!pq9.empty() && !pq15.empty()) {\n        long long total = 0;\n        vector<int> sob9, sob15;\n        for (int i = 0; i < n && !pq9.empty() && !pq15.empty(); i++) {\n            int x = pq9.top(); pq9.pop();\n            int y = pq15.top(); pq15.pop();\n            int m = min(x, y);\n            total += m;\n            if (x > m) sob9.push_back(x - m);\n            if (y > m) sob15.push_back(y - m);\n        }\n        for (int i = 0; i < (int)sob9.size(); i++) pq9.push(sob9[i]);\n        for (int i = 0; i < (int)sob15.size(); i++) pq15.push(sob15[i]);\n        if (!primero) cout << \" \";\n        cout << total;\n        primero = false;\n    }\n    cout << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "2 4 2\n5 12 7 15\n10 10",
        "expectedOutput": "20\n"
      },
      {
        "name": "Ejemplo 2",
        "stdin": "2 4 2\n5 12 7 15\n20 20",
        "expectedOutput": "27 12\n"
      },
      {
        "name": "Ejemplo 3",
        "stdin": "3 3 3\n25 15 10\n20 20 5",
        "expectedOutput": "40 5\n"
      },
      {
        "name": "Ejemplo 4",
        "stdin": "1 4 6\n5 9 2 6\n7 3 3 1 6 4",
        "expectedOutput": "7 6 4 2 2 1\n"
      }
    ]
  },
  {
    "id": "aer_647",
    "lessonId": "oie_12_set_pair",
    "source": "AceptaElReto #647",
    "title": "Capítulos repetidos",
    "isStar": true,
    "statement": "Lee N y los N capítulos emitidos cada día. Imprime la mayor cantidad de días consecutivos en los que todos los capítulos emitidos fueron diferentes entre sí.",
    "hint": "Ventana deslizante [l..r] con un set<int> ventana: antes de insertar a[r], mientras ventana.count(a[r]) sea cierto, borra a[l] y avanza l++.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    vector<int> a(n);\n    for (int i = 0; i < n; i++) cin >> a[i];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // @viz array(a, pointers=[l, r], window=[l, r])\n    vector<int> a(n);\n    for (int i = 0; i < n; i++) cin >> a[i];\n    set<int> ventana;\n    int l = 0, mejor = 0;\n    for (int r = 0; r < n; r++) {\n        while (ventana.count(a[r])) {\n            ventana.erase(a[l]);\n            l++;\n        }\n        ventana.insert(a[r]);\n        int len = r - l + 1;\n        if (len > mejor) mejor = len;\n    }\n    cout << mejor << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "6\n1 2 3 1 2 3",
        "expectedOutput": "3\n"
      },
      {
        "name": "Todos iguales",
        "stdin": "4\n2 2 2 2",
        "expectedOutput": "1\n"
      },
      {
        "name": "Ejemplo 3",
        "stdin": "7\n2 1 2 3 4 1 5",
        "expectedOutput": "5\n"
      }
    ]
  }
];
