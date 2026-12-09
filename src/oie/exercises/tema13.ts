import type { OieExercise } from './types';

export const TEMA_13_EXERCISES: OieExercise[] = [
  {
    "id": "aer_270",
    "lessonId": "oie_13_map",
    "source": "AceptaElReto #270",
    "title": "Me pilló el toro",
    "statement": "Lee n ejercicios: cada uno ocupa 2 líneas (nombre completo del alumno con posibles espacios, y CORRECTO o INCORRECTO). Muestra en orden alfabético \"nombre, nota\" solo si nota != 0, y termina con \"---\".",
    "hint": "Después de cin >> n usa cin.ignore() para saltar el salto de línea y lee cada par con getline(cin, nombre) y getline(cin, estado). Acumula +1/-1 en map<string, int>.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    cin.ignore();\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    cin.ignore();\n    map<string, int> notas;\n    for (int i = 0; i < n; i++) {\n        string nombre, estado;\n        getline(cin, nombre);\n        getline(cin, estado);\n        if (estado == \"CORRECTO\") notas[nombre]++;\n        else notas[nombre]--;\n    }\n    for (auto it : notas) {\n        if (it.second != 0) {\n            cout << it.first << \", \" << it.second << endl;\n        }\n    }\n    cout << \"---\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "2\nLaureano\nINCORRECTO\nAldonza\nCORRECTO",
        "expectedOutput": "Aldonza, 1\nLaureano, -1\n---\n"
      },
      {
        "name": "Anulado a 0",
        "stdin": "3\nAldonza\nCORRECTO\nAldonza\nINCORRECTO\nLaureano\nCORRECTO",
        "expectedOutput": "Laureano, 1\n---\n"
      },
      {
        "name": "Nombre con espacio",
        "stdin": "1\nAldonza Lorenzo\nCORRECTO",
        "expectedOutput": "Aldonza Lorenzo, 1\n---\n"
      }
    ]
  },
  {
    "id": "aer_338",
    "lessonId": "oie_13_map",
    "source": "AceptaElReto #338",
    "title": "Detectando copiones",
    "statement": "Lee N (exámenes), K (memoria del profesor) y los N códigos de examen. Imprime dos enteros: total de exámenes repetidos y cuántos detecta el profesor (si vio el mismo examen entre los últimos K).",
    "hint": "Guarda en map<int, int> ultimo la última posición i donde apareció cada examen x. Si ultimo.count(x): total++ y, si i - ultimo[x] <= K, detectados++. Luego actualiza ultimo[x] = i.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n, k;\n    cin >> n >> k;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n, k;\n    cin >> n >> k;\n    map<int, int> ultimo;\n    int copias = 0, detectadas = 0;\n    for (int i = 0; i < n; i++) {\n        int x;\n        cin >> x;\n        if (ultimo.count(x)) {\n            copias++;\n            if (i - ultimo[x] <= k) detectadas++;\n        }\n        ultimo[x] = i;\n    }\n    cout << copias << \" \" << detectadas << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Memoria K=1",
        "stdin": "5 1\n1 2 1 2 1",
        "expectedOutput": "3 0\n"
      },
      {
        "name": "Memoria K=2",
        "stdin": "5 2\n1 2 1 2 1",
        "expectedOutput": "3 3\n"
      },
      {
        "name": "Parcial",
        "stdin": "6 2\n1 2 3 1 2 1",
        "expectedOutput": "3 1\n"
      }
    ]
  },
  {
    "id": "aer_700",
    "lessonId": "oie_13_map",
    "source": "AceptaElReto #700",
    "title": "Las series más vistas",
    "isStar": true,
    "statement": "Lee n sesiones con <minutos> <nombre de serie>. Suma minutos por serie en un map, descarta las de < 30 minutos e imprime hasta las 3 más vistas (empate: orden alfabético) seguidas de \"---\".",
    "hint": "Lee con cin >> mins; getline(cin, nombre); quitando el espacio inicial. Acumula en map<string, int>, pasa las >= 30 a vector<pair<int, string>> con {-mins, nombre}, ordena con sort e imprime hasta 3.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    map<string, int> total;\n    for (int i = 0; i < n; i++) {\n        int mins;\n        string nombre;\n        cin >> mins;\n        getline(cin, nombre);\n        if (!nombre.empty() && nombre[0] == ' ') {\n            nombre = nombre.substr(1, (int)nombre.size() - 1);\n        }\n        total[nombre] += mins;\n    }\n    vector<pair<int, string>> ranking;\n    for (auto it : total) {\n        if (it.second >= 30) {\n            ranking.push_back(make_pair(-it.second, it.first));\n        }\n    }\n    sort(ranking.begin(), ranking.end());\n    int lim = min(3, (int)ranking.size());\n    for (int i = 0; i < lim; i++) {\n        cout << ranking[i].second << endl;\n    }\n    cout << \"---\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1 (Top 3)",
        "stdin": "5\n20 Dexter\n35 The Wire\n40 Dexter\n20 Juego de Tronos\n100 Black Mirror",
        "expectedOutput": "Black Mirror\nDexter\nThe Wire\n---\n"
      },
      {
        "name": "Empate y filtro <30",
        "stdin": "4\n45 aqui no hay quien viva\n30 Erase una vez la vida\n29 Stranger Things\n15 Erase una vez la vida",
        "expectedOutput": "Erase una vez la vida\naqui no hay quien viva\n---\n"
      }
    ]
  }
];
