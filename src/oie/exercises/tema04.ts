import type { OieExercise } from './types';

export const TEMA_04_EXERCISES: OieExercise[] = [
  {
    "id": "aer_360",
    "lessonId": "oie_04_anidados",
    "source": "AceptaElReto #360",
    "title": "Rellenando el agua de la fuente",
    "statement": "Lee capacidad inicial I, mínimo M y pérdidas diarias acabadas en -1. Si tras una pérdida el agua baja estrictamente de M (< M), se rellena hasta I. Imprime cuántas veces se rellena.",
    "hint": "Simula actual = I. En cada pérdida != -1 haz actual -= perdida; si actual < M suma 1 a rellenados y pon actual = I.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int ini, minimo;\n    cin >> ini >> minimo;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int ini, minimo;\n    cin >> ini >> minimo;\n    int actual = ini, rellenados = 0, perdida;\n    cin >> perdida;\n    while (perdida != -1) {\n        actual -= perdida;\n        if (actual < minimo) {\n            rellenados++;\n            actual = ini;\n        }\n        cin >> perdida;\n    }\n    cout << rellenados << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "1000 900\n80 80 80 80 80 -1",
        "expectedOutput": "2\n"
      },
      {
        "name": "Sin rellenar",
        "stdin": "1000 900\n50 50 0 0 -1",
        "expectedOutput": "0\n"
      }
    ]
  },
  {
    "id": "aer_297",
    "lessonId": "oie_04_anidados",
    "source": "AceptaElReto #297",
    "title": "Resistencias en serie",
    "statement": "Lee pares <valor> <unidad> (o, da, h, k, M, G) hasta leer 0. Suma todo en ohmios e imprime el resultado en la mayor unidad entera posible sin decimales.",
    "hint": "Convierte cada lectura a ohmios (da=10, h=100, k=1000, M=10^6, G=10^9). Al final comprueba divisibilidad de mayor a menor (G -> M -> k -> h -> da -> o).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long val, total = 0;\n    // Lee mientras val != 0\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long val, total = 0;\n    cin >> val;\n    while (val != 0) {\n        string u;\n        cin >> u;\n        if (u == \"o\") total += val;\n        else if (u == \"da\") total += val * 10;\n        else if (u == \"h\") total += val * 100;\n        else if (u == \"k\") total += val * 1000;\n        else if (u == \"M\") total += val * 1000000;\n        else if (u == \"G\") total += val * 1000000000;\n        cin >> val;\n    }\n    if (total % 1000000000 == 0) cout << total / 1000000000 << \" G\" << endl;\n    else if (total % 1000000 == 0) cout << total / 1000000 << \" M\" << endl;\n    else if (total % 1000 == 0) cout << total / 1000 << \" k\" << endl;\n    else if (total % 100 == 0) cout << total / 100 << \" h\" << endl;\n    else if (total % 10 == 0) cout << total / 10 << \" da\" << endl;\n    else cout << total << \" o\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "1 o 1 k 20 da 0",
        "expectedOutput": "1201 o\n"
      },
      {
        "name": "1 M",
        "stdin": "1000 k 0",
        "expectedOutput": "1 M\n"
      },
      {
        "name": "32 k",
        "stdin": "1000 o 31 k 0",
        "expectedOutput": "32 k\n"
      }
    ]
  },
  {
    "id": "aer_265",
    "lessonId": "oie_04_anidados",
    "source": "AceptaElReto #265",
    "title": "Suma descendente",
    "statement": "Calcula la suma descendente de un número n (ej. 4578 -> 4578 + 578 + 78 + 8 = 5242).",
    "hint": "Usa un divisor d = 10 en long long: suma n % d y multiplica d *= 10 mientras n % d != n.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long n;\n    cin >> n;\n    long long suma = 0, div = 10;\n    while (n % div != n) {\n        suma += n % div;\n        div *= 10;\n    }\n    suma += n;\n    cout << suma << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "4578",
        "stdin": "4578",
        "expectedOutput": "5242\n"
      },
      {
        "name": "5083",
        "stdin": "5083",
        "expectedOutput": "5252\n"
      },
      {
        "name": "999",
        "stdin": "999",
        "expectedOutput": "1107\n"
      }
    ]
  },
  {
    "id": "aer_151",
    "lessonId": "oie_04_anidados",
    "source": "AceptaElReto #151",
    "title": "¿Es matriz identidad?",
    "statement": "Lee n y los n×n números de una matriz cuadrada. Imprime \"SI\" si la diagonal principal (r == c) son unos y el resto ceros, o \"NO\" en caso contrario.",
    "hint": "Usa dos bucles anidados (fila r, columna c): comprueba si (r == c && x != 1) || (r != c && x != 0).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    bool ok = true;\n    for (int r = 0; r < n; r++) {\n        for (int c = 0; c < n; c++) {\n            int x;\n            cin >> x;\n            if ((r == c && x != 1) || (r != c && x != 0)) {\n                ok = false;\n            }\n        }\n    }\n    if (ok) cout << \"SI\" << endl;\n    else cout << \"NO\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Identidad 3x3",
        "stdin": "3\n1 0 0\n0 1 0\n0 0 1",
        "expectedOutput": "SI\n"
      },
      {
        "name": "Invertida",
        "stdin": "2\n0 1\n1 0",
        "expectedOutput": "NO\n"
      },
      {
        "name": "Diagonal 5",
        "stdin": "3\n1 0 0\n0 5 0\n0 0 1",
        "expectedOutput": "NO\n"
      }
    ]
  },
  {
    "id": "aer_262",
    "lessonId": "oie_04_anidados",
    "source": "AceptaElReto #262",
    "title": "Ada, Babbage y Bernouilli",
    "statement": "Lee n y p. Calcula (1^p + 2^p + ... + n^p) módulo 46337 usando bucles anidados.",
    "hint": "Bucle exterior para i = 1..n; bucle interior que multiplica pot = (pot * i) % 46337 exactamente p veces, y suma (total + pot) % 46337.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n, p;\n    cin >> n >> p;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n, p;\n    cin >> n >> p;\n    int total = 0;\n    for (int i = 1; i <= n; i++) {\n        int pot = 1;\n        for (int j = 0; j < p; j++) {\n            pot = (pot * i) % 46337;\n        }\n        total = (total + pot) % 46337;\n    }\n    cout << total << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "4 y 3",
        "stdin": "4 3",
        "expectedOutput": "100\n"
      },
      {
        "name": "3 y 2",
        "stdin": "3 2",
        "expectedOutput": "14\n"
      },
      {
        "name": "10 y 2",
        "stdin": "10 2",
        "expectedOutput": "385\n"
      }
    ]
  },
  {
    "id": "aer_150",
    "lessonId": "oie_04_anidados",
    "source": "AceptaElReto #150",
    "title": "¡A dibujar hexágonos!",
    "isStar": true,
    "statement": "Lee un lado n y un carácter c. Dibuja el hexágono regular de lado n usando el carácter c (sin espacios sobrantes a la derecha).",
    "hint": "Mitad superior (f = 0..n-1): imprime n-1-f espacios y n+2*f caracteres c. Mitad inferior: igual con f bajando desde n-2 hasta 0.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    char c;\n    cin >> n >> c;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    char c;\n    cin >> n >> c;\n    for (int f = 0; f < n; f++) {\n        for (int i = 0; i < n - f - 1; i++) cout << ' ';\n        for (int i = 0; i < n + 2 * f; i++) cout << c;\n        cout << endl;\n    }\n    for (int f = n - 2; f >= 0; f--) {\n        for (int i = 0; i < n - f - 1; i++) cout << ' ';\n        for (int i = 0; i < n + 2 * f; i++) cout << c;\n        cout << endl;\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "Lado 3 (*)",
        "stdin": "3 *",
        "expectedOutput": "  ***\n *****\n*******\n *****\n  ***\n"
      },
      {
        "name": "Lado 2 (#)",
        "stdin": "2 #",
        "expectedOutput": " ##\n####\n ##\n"
      }
    ]
  },
  {
    "id": "aer_162",
    "lessonId": "oie_04_anidados",
    "source": "AceptaElReto #162",
    "title": "Tableros de ajedrez",
    "isStar": true,
    "statement": "Lee el tamaño tam de cada casilla y el carácter c para los escaques negros. Dibuja un tablero de 8×8 con bordes |---| y espacios en las casillas blancas.",
    "hint": "Pinta el borde superior, luego 8 filas × tam líneas × 8 columnas × tam caracteres: si (fila + col) % 2 == 0 es espacio, si no es c. Cierra con el borde inferior.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int tam;\n    char c;\n    cin >> tam >> c;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int tam;\n    char c;\n    cin >> tam >> c;\n    cout << '|';\n    for (int i = 0; i < tam * 8; i++) cout << '-';\n    cout << '|' << endl;\n    for (int fila = 0; fila < 8; fila++) {\n        for (int r = 0; r < tam; r++) {\n            cout << '|';\n            for (int col = 0; col < 8; col++) {\n                char ch = ((fila + col) % 2 == 0) ? ' ' : c;\n                for (int k = 0; k < tam; k++) cout << ch;\n            }\n            cout << '|' << endl;\n        }\n    }\n    cout << '|';\n    for (int i = 0; i < tam * 8; i++) cout << '-';\n    cout << '|' << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Escaque 1 (#)",
        "stdin": "1 #",
        "expectedOutput": "|--------|\n| # # # #|\n|# # # # |\n| # # # #|\n|# # # # |\n| # # # #|\n|# # # # |\n| # # # #|\n|# # # # |\n|--------|\n"
      },
      {
        "name": "Escaque 2 (#)",
        "stdin": "2 #",
        "expectedOutput": "|----------------|\n|  ##  ##  ##  ##|\n|  ##  ##  ##  ##|\n|##  ##  ##  ##  |\n|##  ##  ##  ##  |\n|  ##  ##  ##  ##|\n|  ##  ##  ##  ##|\n|##  ##  ##  ##  |\n|##  ##  ##  ##  |\n|  ##  ##  ##  ##|\n|  ##  ##  ##  ##|\n|##  ##  ##  ##  |\n|##  ##  ##  ##  |\n|  ##  ##  ##  ##|\n|  ##  ##  ##  ##|\n|##  ##  ##  ##  |\n|##  ##  ##  ##  |\n|----------------|\n"
      }
    ]
  }
];
