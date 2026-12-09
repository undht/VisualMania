import type { OieExercise } from './types';

export const TEMA_07_EXERCISES: OieExercise[] = [
  {
    "id": "aer_263",
    "lessonId": "oie_07_matrices",
    "source": "AceptaElReto #263",
    "title": "El cuadrado de Rubik",
    "statement": "Lee n, una matriz n×n de letras y operaciones acabadas en 'x': 'f v' rota la fila |v| (derecha si v>0, izquierda si v<0) y 'c v' rota la columna |v| (abajo si v>0, arriba si v<0). Imprime el cuadrado final.",
    "hint": "Guarda el cuadrado en vector<string> g(n). Para rotar una fila o columna 1 paso, guarda el extremo que se cae en una variable auxiliar y desplaza el resto.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    vector<string> g(n);\n    for (int i = 0; i < n; i++) cin >> g[i];\n    // Lee operaciones 'f'/'c' hasta 'x'\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    vector<string> g(n);\n    for (int i = 0; i < n; i++) cin >> g[i];\n    char op;\n    cin >> op;\n    while (op != 'x') {\n        int v;\n        cin >> v;\n        int idx = (v > 0 ? v : -v) - 1;\n        if (op == 'f') {\n            if (v > 0) {\n                char last = g[idx][n - 1];\n                for (int c = n - 1; c > 0; c--) g[idx][c] = g[idx][c - 1];\n                g[idx][0] = last;\n            } else {\n                char first = g[idx][0];\n                for (int c = 0; c < n - 1; c++) g[idx][c] = g[idx][c + 1];\n                g[idx][n - 1] = first;\n            }\n        } else {\n            if (v > 0) {\n                char last = g[n - 1][idx];\n                for (int r = n - 1; r > 0; r--) g[r][idx] = g[r - 1][idx];\n                g[0][idx] = last;\n            } else {\n                char first = g[0][idx];\n                for (int r = 0; r < n - 1; r++) g[r][idx] = g[r + 1][idx];\n                g[n - 1][idx] = first;\n            }\n        }\n        cin >> op;\n    }\n    for (int i = 0; i < n; i++) cout << g[i] << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Filas",
        "stdin": "3\nabc\nabc\nabc\nf 1 f -2 x",
        "expectedOutput": "cab\nbca\nabc\n"
      },
      {
        "name": "Columnas",
        "stdin": "3\naaa\nbbb\nccc\nc 1 c -2 x",
        "expectedOutput": "cba\nacb\nbac\n"
      }
    ]
  },
  {
    "id": "aer_101",
    "lessonId": "oie_07_matrices",
    "source": "AceptaElReto #101",
    "title": "Cuadrados diabólicos y esotéricos",
    "statement": "Lee n y los n×n enteros de una matriz. Imprime \"ESOTERICO\" si es diabólico + contiene exactamente 1..n² + cumple las sumas CM2 de esquinas, laterales y centro; \"DIABOLICO\" si solo filas, columnas y diagonales suman igual; o \"NO\".",
    "hint": "Primero calcula CM (suma fila 0) y verifica todas las filas, columnas y las 2 diagonales. Luego marca en un vector visto[1..n*n] y comprueba CM2 = 4*CM/n (distinguiendo n par e impar).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    vector<vector<int>> m(n, vector<int>(n));\n    for (int r = 0; r < n; r++)\n        for (int c = 0; c < n; c++) cin >> m[r][c];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // @viz dp(m)\n    vector<vector<int>> m(n, vector<int>(n));\n    for (int r = 0; r < n; r++)\n        for (int c = 0; c < n; c++) cin >> m[r][c];\n    int cm = 0;\n    for (int c = 0; c < n; c++) cm += m[0][c];\n    bool diab = true;\n    for (int r = 0; r < n; r++) {\n        int sr = 0, sc = 0;\n        for (int c = 0; c < n; c++) { sr += m[r][c]; sc += m[c][r]; }\n        if (sr != cm || sc != cm) diab = false;\n    }\n    int d1 = 0, d2 = 0;\n    for (int i = 0; i < n; i++) { d1 += m[i][i]; d2 += m[i][n - 1 - i]; }\n    if (d1 != cm || d2 != cm) diab = false;\n    if (!diab) {\n        cout << \"NO\" << endl;\n        return 0;\n    }\n    vector<int> visto(n * n + 1, 0);\n    bool eso = ((4 * cm) % n == 0);\n    for (int r = 0; r < n; r++) {\n        for (int c = 0; c < n; c++) {\n            int v = m[r][c];\n            if (v < 1 || v > n * n || visto[v]) eso = false;\n            else visto[v] = 1;\n        }\n    }\n    int cm2 = (4 * cm) / n;\n    int esq = m[0][0] + m[0][n - 1] + m[n - 1][0] + m[n - 1][n - 1];\n    if (esq != cm2) eso = false;\n    int mid = n / 2;\n    if (n % 2 == 1) {\n        int lat = m[0][mid] + m[n - 1][mid] + m[mid][0] + m[mid][n - 1];\n        if (lat != cm2 || 4 * m[mid][mid] != cm2) eso = false;\n    } else {\n        int lat = m[0][mid - 1] + m[0][mid] + m[n - 1][mid - 1] + m[n - 1][mid]\n                + m[mid - 1][0] + m[mid][0] + m[mid - 1][n - 1] + m[mid][n - 1];\n        int cen = m[mid - 1][mid - 1] + m[mid - 1][mid] + m[mid][mid - 1] + m[mid][mid];\n        if (lat != 2 * cm2 || cen != cm2) eso = false;\n    }\n    cout << (eso ? \"ESOTERICO\" : \"DIABOLICO\") << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "3x3 Esotérico",
        "stdin": "3\n4 9 2 3 5 7 8 1 6",
        "expectedOutput": "ESOTERICO\n"
      },
      {
        "name": "2x2 No mágico",
        "stdin": "2\n1 2 3 4",
        "expectedOutput": "NO\n"
      },
      {
        "name": "4x4 Esotérico",
        "stdin": "4\n16 3 2 13 5 10 11 8 9 6 7 12 4 15 14 1",
        "expectedOutput": "ESOTERICO\n"
      },
      {
        "name": "3x3 Diabólico",
        "stdin": "3\n28 21 26 23 25 27 24 29 22",
        "expectedOutput": "DIABOLICO\n"
      },
      {
        "name": "3x3 Falla diag",
        "stdin": "3\n2 8 1 6 3 5 7 4 9",
        "expectedOutput": "NO\n"
      }
    ]
  },
  {
    "id": "aer_196",
    "lessonId": "oie_07_matrices",
    "source": "AceptaElReto #196",
    "title": "Sudokus vacíos",
    "statement": "Lee un tablero de sudoku de 9×9 ('-' es vacía, un dígito es rellena). Imprime \"SI\" si tiene como máximo 32 casillas rellenas y simetría rotacional de 180° (casilla (r,c) rellena <-> (8-r,8-c) rellena), o \"NO\".",
    "hint": "Cuenta las casillas con g[r][c] != '-' y verifica en doble bucle que (g[r][c] == '-') == (g[8 - r][8 - c] == '-').",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    vector<string> g(9);\n    for (int i = 0; i < 9; i++) cin >> g[i];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    vector<string> g(9);\n    for (int i = 0; i < 9; i++) cin >> g[i];\n    int rellenas = 0;\n    bool ok = true;\n    for (int r = 0; r < 9; r++) {\n        for (int c = 0; c < 9; c++) {\n            if (g[r][c] != '-') rellenas++;\n            if ((g[r][c] == '-') != (g[8 - r][8 - c] == '-')) ok = false;\n        }\n    }\n    if (ok && rellenas <= 32) cout << \"SI\" << endl;\n    else cout << \"NO\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Simétrico <=32",
        "stdin": "---5-92-7\n67-3----4\n-----2---\n-492---85\n---------\n23---416-\n---1-----\n5----8-91\n8-49-7---",
        "expectedOutput": "SI\n"
      },
      {
        "name": "Asimétrico",
        "stdin": "---5-92-7\n67-3----4\n-----2---\n-492---85\n---------\n23---416-\n---------\n5----8-91\n8-49-7---",
        "expectedOutput": "NO\n"
      }
    ]
  },
  {
    "id": "aer_176",
    "lessonId": "oie_07_matrices",
    "source": "AceptaElReto #176",
    "title": "Campo de minas",
    "statement": "Lee ancho y alto del tablero y luego las filas ('*' = mina, '-' = libre). Imprime cuántas casillas libres ('-') tienen al menos 6 minas en sus 8 casillas vecinas.",
    "hint": "Para cada casilla (r, c) con g[r][c] == '-', recorre dr y dc en {-1, 0, 1} comprobando límites 0 <= nr < alto y 0 <= nc < ancho.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int ancho, alto;\n    cin >> ancho >> alto;\n    vector<string> g(alto);\n    for (int i = 0; i < alto; i++) cin >> g[i];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int ancho, alto;\n    cin >> ancho >> alto;\n    vector<string> g(alto);\n    for (int i = 0; i < alto; i++) cin >> g[i];\n    int ans = 0;\n    for (int r = 0; r < alto; r++) {\n        for (int c = 0; c < ancho; c++) {\n            if (g[r][c] != '-') continue;\n            int minas = 0;\n            for (int dr = -1; dr <= 1; dr++) {\n                for (int dc = -1; dc <= 1; dc++) {\n                    if (dr == 0 && dc == 0) continue;\n                    int nr = r + dr, nc = c + dc;\n                    if (nr >= 0 && nr < alto && nc >= 0 && nc < ancho && g[nr][nc] == '*') {\n                        minas++;\n                    }\n                }\n            }\n            if (minas >= 6) ans++;\n        }\n    }\n    cout << ans << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Sin 6 minas",
        "stdin": "5 4\n*--**\n---*-\n---**\n***--",
        "expectedOutput": "0\n"
      },
      {
        "name": "3 rodeadas",
        "stdin": "4 5\n****\n*-**\n**-*\n*-**\n****",
        "expectedOutput": "3\n"
      }
    ]
  },
  {
    "id": "aer_619",
    "lessonId": "oie_07_matrices",
    "source": "AceptaElReto #619",
    "title": "Pantallas de carga",
    "statement": "Lee ancho y alto (múltiplos de 8) y la matriz de colores (letras A..O). Di \"SI\" si cada bloque de 8×8 píxeles usa como máximo 2 colores distintos, o \"NO\" si algún bloque usa 3 o más.",
    "hint": "Avanza de 8 en 8 (r0 += 8, c0 += 8). En cada bloque 8×8 cuenta cuántas letras distintas aparecen con un vector<int> usado(26, 0).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int ancho, alto;\n    cin >> ancho >> alto;\n    vector<string> img(alto);\n    for (int i = 0; i < alto; i++) cin >> img[i];\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int ancho, alto;\n    cin >> ancho >> alto;\n    vector<string> img(alto);\n    for (int i = 0; i < alto; i++) cin >> img[i];\n    bool ok = true;\n    for (int r0 = 0; r0 < alto; r0 += 8) {\n        for (int c0 = 0; c0 < ancho; c0 += 8) {\n            vector<int> usado(26, 0);\n            int distintos = 0;\n            for (int r = r0; r < r0 + 8; r++) {\n                for (int c = c0; c < c0 + 8; c++) {\n                    int id = img[r][c] - 'A';\n                    if (!usado[id]) {\n                        usado[id] = 1;\n                        distintos++;\n                    }\n                }\n            }\n            if (distintos > 2) ok = false;\n        }\n    }\n    cout << (ok ? \"SI\" : \"NO\") << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "ZX Spectrum válido",
        "stdin": "16 8\nAAAAAAAIBBCCCBBC\nAAIIIAAICBBCBBCC\nAIIIAAIICCBBBCCC\nIIIAAIIICCBBBCCC\nIIAAIIAICBBCBBCC\nIAAIIAAIBBCCCBBC\nAAAAAAAIBBCCCBBC\nIIIIIIIICCCCCCCC",
        "expectedOutput": "SI\n"
      },
      {
        "name": "3 colores en 8x8",
        "stdin": "8 8\nAAAAAAAA\nAABBBBAA\nAABCCBAA\nAABCCBAA\nAABBBBAA\nAAAAAAAA\nAAAAAAAA\nAAAAAAAA",
        "expectedOutput": "NO\n"
      }
    ]
  }
];
