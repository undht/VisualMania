import type { OieExercise } from './types';

export const TEMA_09_EXERCISES: OieExercise[] = [
  {
    "id": "aer_356",
    "lessonId": "oie_09_ordenacion",
    "source": "AceptaElReto #356",
    "title": "Dólar Zimbabuense",
    "statement": "Lee 3 precios enormes en dólares zimbabuenses (hasta 10^18) y escríbelos ordenados de menor a mayor separados por un espacio.",
    "hint": "Guarda los 3 números en un vector<long long> v(3), llama a sort(v.begin(), v.end()) e imprímelos. Recuerda usar long long para evitar overflow.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    vector<long long> v(3);\n    for (int i = 0; i < 3; i++) cin >> v[i];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // @viz array(v, style=\"bars\")\n    vector<long long> v(3);\n    for (int i = 0; i < 3; i++) cin >> v[i];\n    sort(v.begin(), v.end());\n    cout << v[0] << \" \" << v[1] << \" \" << v[2] << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Pequeños",
        "stdin": "10 6 11",
        "expectedOutput": "6 10 11\n"
      },
      {
        "name": "Miles de millones",
        "stdin": "100000000000 20000000000 3000000000",
        "expectedOutput": "3000000000 20000000000 100000000000\n"
      },
      {
        "name": "Con repetidos",
        "stdin": "5555555555 555555555 5555555555",
        "expectedOutput": "555555555 5555555555 5555555555\n"
      }
    ]
  },
  {
    "id": "aer_195",
    "lessonId": "oie_09_ordenacion",
    "source": "AceptaElReto #195",
    "title": "Saltos de trampolín",
    "statement": "Lee las 7 notas decimales de los jueces (de 0 a 10 en pasos de 0.5). Elimina las 2 mayores y las 2 menores, suma las 3 centrales y multiplícalas por 2 (imprime el entero).",
    "hint": "Guarda las 7 notas en vector<double> notas(7), ordénalo con sort y calcula (int)((notas[2] + notas[3] + notas[4]) * 2).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    vector<double> notas(7);\n    for (int i = 0; i < 7; i++) cin >> notas[i];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // @viz array(notas, style=\"bars\")\n    vector<double> notas(7);\n    for (int i = 0; i < 7; i++) cin >> notas[i];\n    sort(notas.begin(), notas.end());\n    int puntos = (int)((notas[2] + notas[3] + notas[4]) * 2.0 + 0.0001);\n    cout << puntos << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "7.5 7.0 7.5 7.5 7.5 8.0 7.5",
        "expectedOutput": "45\n"
      },
      {
        "name": "Ejemplo 2",
        "stdin": "8.0 9.5 7.5 9.0 7.0 8.0 8.5",
        "expectedOutput": "49\n"
      }
    ]
  },
  {
    "id": "aer_579",
    "lessonId": "oie_09_ordenacion",
    "source": "AceptaElReto #579",
    "title": "Felipe y sus tareas",
    "statement": "Lee n y n tareas con (prioridad, duración). Ordénalas de mayor a menor prioridad; en caso de empate, primero la más corta (menor duración). Imprime cada tarea y \"---\" al final.",
    "hint": "Truco clásico con pair<int, int>: guarda {-prioridad, duracion} y usa sort(v.begin(), v.end()). Al imprimir, recuerda quitar el signo menos a .first.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    vector<pair<int, int>> tareas;\n    for (int i = 0; i < n; i++) {\n        int prio, dur;\n        cin >> prio >> dur;\n        tareas.push_back(make_pair(-prio, dur));\n    }\n    sort(tareas.begin(), tareas.end());\n    for (int i = 0; i < n; i++) {\n        cout << -tareas[i].first << \" \" << tareas[i].second << endl;\n    }\n    cout << \"---\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Prioridades distintas",
        "stdin": "3\n1 6\n2 4\n3 5",
        "expectedOutput": "3 5\n2 4\n1 6\n---\n"
      },
      {
        "name": "Desempate por duración",
        "stdin": "2\n30 7\n30 2",
        "expectedOutput": "30 2\n30 7\n---\n"
      }
    ]
  },
  {
    "id": "aer_249",
    "lessonId": "oie_09_ordenacion",
    "source": "AceptaElReto #249",
    "title": "El burro y las alforjas",
    "statement": "Lee B (burros disponibles), S (número de sacos) y los S pesos. Cada burro necesita 2 sacos del mismo peso exacto. Imprime cuántos burros como máximo puedes cargar.",
    "hint": "Ordena los pesos con sort. Recorre con un índice i: si pesos[i] == pesos[i+1], forma pareja (cargados++) y salta i += 2; si no, i += 1. No superes B.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int b, s;\n    cin >> b >> s;\n    vector<int> pesos(s);\n    for (int i = 0; i < s; i++) cin >> pesos[i];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int b, s;\n    cin >> b >> s;\n    // @viz array(pesos, pointers=[i], style=\"bars\")\n    vector<int> pesos(s);\n    for (int i = 0; i < s; i++) cin >> pesos[i];\n    sort(pesos.begin(), pesos.end());\n    int cargados = 0;\n    int i = 0;\n    while (i + 1 < s && cargados < b) {\n        if (pesos[i] == pesos[i + 1]) {\n            cargados++;\n            i += 2;\n        } else {\n            i++;\n        }\n    }\n    cout << cargados << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "6 10\n1 2 3 1 2 3 1 2 3 1",
        "expectedOutput": "4\n"
      },
      {
        "name": "Tope de burros",
        "stdin": "2 6\n3 3 2 2 1 1",
        "expectedOutput": "2\n"
      },
      {
        "name": "Sin parejas",
        "stdin": "3 7\n3 14 15 92 65 35 89",
        "expectedOutput": "0\n"
      }
    ]
  },
  {
    "id": "aer_419",
    "lessonId": "oie_09_ordenacion",
    "source": "AceptaElReto #419",
    "title": "Telesillas",
    "isStar": true,
    "statement": "Lee el peso máximo P que soporta cada silla (de hasta 2 personas), el número de usuarios N y sus pesos. Imprime el mínimo número de viajes para subirlos a todos.",
    "hint": "Ordena los pesos y usa dos punteros l = 0 (más ligero) y r = N - 1 (más pesado). Si pesos[l] + pesos[r] <= P suben juntos (l++, r--); si no, el más pesado sube solo (r--).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int maxPeso, n;\n    cin >> maxPeso >> n;\n    vector<int> w(n);\n    for (int i = 0; i < n; i++) cin >> w[i];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int maxPeso, n;\n    cin >> maxPeso >> n;\n    // @viz array(w, pointers=[l, r], style=\"bars\")\n    vector<int> w(n);\n    for (int i = 0; i < n; i++) cin >> w[i];\n    sort(w.begin(), w.end());\n    int l = 0, r = n - 1, viajes = 0;\n    while (l <= r) {\n        if (l < r && w[l] + w[r] <= maxPeso) {\n            l++;\n        }\n        r--;\n        viajes++;\n    }\n    cout << viajes << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Parejas exactas",
        "stdin": "20 4\n10 10 10 10",
        "expectedOutput": "2\n"
      },
      {
        "name": "Mezclados",
        "stdin": "30 5\n12 20 10 16 8",
        "expectedOutput": "3\n"
      },
      {
        "name": "Todos solos",
        "stdin": "40 6\n30 30 30 30 30 30",
        "expectedOutput": "6\n"
      }
    ]
  }
];
