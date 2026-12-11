import type { OieExercise } from './types';

export const TEMA_11_EXERCISES: OieExercise[] = [
  {
    "id": "aer_502",
    "lessonId": "oie_11_busqueda_binaria",
    "source": "AceptaElReto #502",
    "title": "Hoy comemos mejillones",
    "statement": "Lee N y N tamaños de conchas en el orden en que las comes. Solo puedes apilar una concha sobre otra estrictamente mayor (cima > nueva). Imprime el mínimo número de montones.",
    "hint": "Mantén un vector ordenado con la cima de cada montón. Para cada concha x, busca con búsqueda binaria la primera cima > x; si existe, reemplázala por x, si no haz push_back(x).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // @viz array(cimas, pointers=[lo, hi, mid])\n    vector<int> cimas;\n    for (int i = 0; i < n; i++) {\n        int x;\n        cin >> x;\n        int lo = 0, hi = (int)cimas.size();\n        while (lo < hi) {\n            int mid = (lo + hi) / 2;\n            if (cimas[mid] > x) hi = mid;\n            else lo = mid + 1;\n        }\n        if (lo == (int)cimas.size()) cimas.push_back(x);\n        else cimas[lo] = x;\n    }\n    cout << cimas.size() << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Decreciente",
        "stdin": "4\n6 5 4 3",
        "expectedOutput": "1\n"
      },
      {
        "name": "Creciente e iguales",
        "stdin": "5\n3 4 5 5 5",
        "expectedOutput": "5\n"
      },
      {
        "name": "Ejemplo 3",
        "stdin": "8\n7 7 7 5 2 5 2 2",
        "expectedOutput": "3\n"
      }
    ]
  },
  {
    "id": "aer_548",
    "lessonId": "oie_11_busqueda_binaria",
    "source": "AceptaElReto #548",
    "title": "Viajando con el abuelo",
    "statement": "Lee n tramos, un máximo de p paradas y la duración de los n tramos. Halla el menor tiempo máximo posible que el abuelo debe aguantar entre paradas.",
    "hint": "Búsqueda binaria sobre la respuesta mid (entre max(tramos) y sum(tramos)): simula el viaje parando solo cuando acumulado + tramo > mid y comprueba si paradas <= p.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n, p;\n    cin >> n >> p;\n    vector<int> t(n);\n    for (int i = 0; i < n; i++) cin >> t[i];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n, p;\n    cin >> n >> p;\n    vector<int> t(n);\n    int lo = 0, hi = 0;\n    for (int i = 0; i < n; i++) {\n        cin >> t[i];\n        if (t[i] > lo) lo = t[i];\n        hi += t[i];\n    }\n    while (lo < hi) {\n        int mid = lo + (hi - lo) / 2;\n        int paradas = 0, cur = 0;\n        for (int i = 0; i < n; i++) {\n            if (cur + t[i] > mid) {\n                paradas++;\n                cur = t[i];\n            } else {\n                cur += t[i];\n            }\n        }\n        if (paradas <= p) hi = mid;\n        else lo = mid + 1;\n    }\n    cout << lo << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "2 tramos, 1 parada",
        "stdin": "2 1\n6 4",
        "expectedOutput": "6\n"
      },
      {
        "name": "Sin paradas",
        "stdin": "3 0\n3 6 5",
        "expectedOutput": "14\n"
      },
      {
        "name": "3 tramos, 1 parada",
        "stdin": "3 1\n3 6 5",
        "expectedOutput": "9\n"
      }
    ]
  },
  {
    "id": "aer_631",
    "lessonId": "oie_11_busqueda_binaria",
    "source": "AceptaElReto #631",
    "title": "Ascensores con nivel",
    "statement": "Lee N ascensores, cada uno con (planta_baja, planta_alta, nivel_requerido). Halla el nivel mínimo necesario para poder subir desde la planta 0 hasta la planta más alta del edificio.",
    "hint": "Ordena los ascensores por planta_baja. Haz búsqueda binaria sobre el nivel mid: usando solo ascensores con nivel <= mid, comprueba si el alcance acumulado llega desde 0 hasta la última planta.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    vector<pair<int, pair<int, int>>> asc;\n    int top = 0, hi = 0;\n    for (int i = 0; i < n; i++) {\n        int a, b, lvl;\n        cin >> a >> b >> lvl;\n        asc.push_back(make_pair(a, make_pair(b, lvl)));\n        if (b > top) top = b;\n        if (lvl > hi) hi = lvl;\n    }\n    sort(asc.begin(), asc.end());\n    int lo = 1;\n    while (lo < hi) {\n        int mid = lo + (hi - lo) / 2;\n        int alcance = 0;\n        for (int i = 0; i < n; i++) {\n            if (asc[i].second.second <= mid && asc[i].first <= alcance) {\n                if (asc[i].second.first > alcance) alcance = asc[i].second.first;\n            }\n        }\n        if (alcance >= top) hi = mid;\n        else lo = mid + 1;\n    }\n    cout << lo << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo oficial",
        "stdin": "5\n0 3 3\n3 10 11\n0 4 2\n2 8 6\n8 10 8",
        "expectedOutput": "8\n"
      },
      {
        "name": "Directo",
        "stdin": "2\n0 5 4\n5 12 3",
        "expectedOutput": "4\n"
      }
    ]
  },
  {
    "id": "aer_323",
    "lessonId": "oie_11_busqueda_binaria",
    "source": "AceptaElReto #323",
    "title": "El conteo de la rosa",
    "isStar": true,
    "statement": "Lee dos páginas p1 < p2. Halla la mayor página x (entre p1 y p2) tal que los dígitos escritos al numerar de p1 hasta x sean <= que los dígitos de x+1 hasta p2.",
    "hint": "Crea digitos_hasta(n) contando por rangos de potencia de 10 (1..9, 10..99, 100..999...). Luego haz búsqueda binaria sobre x en [p1, p2] buscando el mayor x con izq * 2 <= total.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long digitos_hasta(long long n) {\n    // Tu código aquí\n    return 0;\n}\n\nint main() {\n    long long p1, p2;\n    cin >> p1 >> p2;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long digitos_hasta(long long n) {\n    long long tot = 0, base = 1, d = 1;\n    while (base <= n) {\n        long long fin = base * 10 - 1;\n        if (fin > n) fin = n;\n        tot += (fin - base + 1) * d;\n        base *= 10;\n        d++;\n    }\n    return tot;\n}\n\nint main() {\n    long long p1, p2;\n    cin >> p1 >> p2;\n    long long antes = digitos_hasta(p1 - 1);\n    long long total = digitos_hasta(p2) - antes;\n    long long lo = p1, hi = p2, ans = p1;\n    while (lo <= hi) {\n        long long mid = lo + (hi - lo) / 2;\n        long long izq = digitos_hasta(mid) - antes;\n        if (izq * 2 <= total) {\n            ans = mid;\n            lo = mid + 1;\n        } else {\n            hi = mid - 1;\n        }\n    }\n    cout << ans << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "1 a 200",
        "stdin": "1 200",
        "expectedOutput": "118\n"
      },
      {
        "name": "99 a 100",
        "stdin": "99 100",
        "expectedOutput": "99\n"
      },
      {
        "name": "99 a 101",
        "stdin": "99 101",
        "expectedOutput": "99\n"
      },
      {
        "name": "97 a 103",
        "stdin": "97 103",
        "expectedOutput": "100\n"
      }
    ]
  },
  {
    "id": "oie_interactivo",
    "lessonId": "oie_11_busqueda_binaria",
    "source": "OIE · Juez Interactivo",
    "title": "Adivina el número (con flush)",
    "statement": "El juez piensa un número secreto entre 1 y 100. Pregunta con \"? mid\" + endl y lee la respuesta ('>', '<' o '='). Al acertar, escribe \"! mid\" + endl. Pulsa Ejecutar para ver el diálogo en vivo.",
    "hint": "Usa siempre endl (o flush) después de cout para vaciar el buffer antes de leer con cin.",
    "isJudgeInteractive": true,
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // @viz interactive(judge, secret=42, max_queries=8)\n    int lo = 1, hi = 100;\n    // Pregunta \"? mid\" << endl y lee la respuesta\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // @viz interactive(judge, secret=42, max_queries=8)\n    int lo = 1, hi = 100;\n    while (lo <= hi) {\n        int mid = (lo + hi) / 2;\n        cout << \"? \" << mid << endl;\n        char resp;\n        cin >> resp;\n        if (resp == '=') {\n            cout << \"! \" << mid << endl;\n            break;\n        } else if (resp == '>') {\n            lo = mid + 1;\n        } else {\n            hi = mid - 1;\n        }\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "Juez secreto=42",
        "stdin": "",
        "expectedOutput": ""
      }
    ]
  }
];
