import type { OieExercise } from './types';

export const TEMA_01_EXERCISES: OieExercise[] = [
  {
    "id": "aer_293",
    "lessonId": "oie_01_expresiones",
    "source": "AceptaElReto #293",
    "title": "Artrópodos",
    "statement": "Lee 5 enteros: insectos (6 patas), arácnidos (8), crustáceos (10), escolopendras y anillos por escolopendra (2 patas por anillo). Imprime el total de patas.",
    "hint": "Multiplica cada cantidad por sus patas y suma: ins*6 + ara*8 + cru*10 + esc*ani*2.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int ins, ara, cru, esc, ani;\n    cin >> ins >> ara >> cru >> esc >> ani;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int ins, ara, cru, esc, ani;\n    cin >> ins >> ara >> cru >> esc >> ani;\n    int patas = ins * 6 + ara * 8 + cru * 10 + esc * ani * 2;\n    cout << patas << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "1 1 1 1 15",
        "expectedOutput": "54\n"
      },
      {
        "name": "Ejemplo 2",
        "stdin": "2 3 1 4 52",
        "expectedOutput": "462\n"
      }
    ]
  },
  {
    "id": "aer_340",
    "lessonId": "oie_01_expresiones",
    "source": "AceptaElReto #340",
    "title": "Cuadrados con cerillas",
    "statement": "Lee dos enteros N y M (cuadrados en horizontal y vertical). Calcula cuántas cerillas hacen falta para formar la cuadrícula completa de N×M cuadrados.",
    "hint": "Hay (M + 1) filas de N cerillas horizontales y (N + 1) columnas de M cerillas verticales: N*(M + 1) + M*(N + 1).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n, m;\n    cin >> n >> m;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n, m;\n    cin >> n >> m;\n    int cerillas = n * (m + 1) + m * (n + 1);\n    cout << cerillas << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "1 x 1",
        "stdin": "1 1",
        "expectedOutput": "4\n"
      },
      {
        "name": "3 x 3",
        "stdin": "3 3",
        "expectedOutput": "24\n"
      },
      {
        "name": "2 x 4",
        "stdin": "2 4",
        "expectedOutput": "22\n"
      }
    ]
  },
  {
    "id": "aer_117",
    "lessonId": "oie_01_expresiones",
    "source": "AceptaElReto #117",
    "title": "La fiesta aburrida",
    "statement": "Un invitado se presenta diciendo \"Soy <nombre>\". Escribe el saludo exacto \"Hola, <nombre>.\".",
    "hint": "Lee dos palabras con cin >> soy >> nombre; ignora la primera e imprime \"Hola, \" << nombre << \".\".",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string soy, nombre;\n    cin >> soy >> nombre;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string soy, nombre;\n    cin >> soy >> nombre;\n    cout << \"Hola, \" << nombre << \".\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "Soy Lotario",
        "expectedOutput": "Hola, Lotario.\n"
      },
      {
        "name": "Ejemplo 2",
        "stdin": "Soy Aldonza",
        "expectedOutput": "Hola, Aldonza.\n"
      },
      {
        "name": "Ejemplo 3",
        "stdin": "Soy Ender",
        "expectedOutput": "Hola, Ender.\n"
      }
    ]
  },
  {
    "id": "aer_191",
    "lessonId": "oie_01_expresiones",
    "source": "AceptaElReto #191",
    "title": "Los problemas de ser rico",
    "statement": "Un acuario tiene N compartimentos: el mayor tiene L litros y cada siguiente tiene D litros menos. Lee N, L y D e imprime la capacidad total en litros.",
    "hint": "Usa la suma de progresión aritmética: el menor tiene L - (N-1)*D. Total = N * (2*L - (N - 1)*D) / 2 (usa long long).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long n, l, d;\n    cin >> n >> l >> d;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long n, l, d;\n    cin >> n >> l >> d;\n    long long total = n * (2 * l - (n - 1) * d) / 2;\n    cout << total << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "5 300 10",
        "expectedOutput": "1400\n"
      },
      {
        "name": "Ejemplo 2",
        "stdin": "3 500 30",
        "expectedOutput": "1410\n"
      },
      {
        "name": "1 compartimento",
        "stdin": "1 250 15",
        "expectedOutput": "250\n"
      }
    ]
  },
  {
    "id": "aer_216",
    "lessonId": "oie_01_expresiones",
    "source": "AceptaElReto #216",
    "title": "Goteras",
    "statement": "Cae 1 gota por segundo. Dado el número total de gotas que caben en el cubo, imprime el tiempo máximo en formato HH:MM:SS (siempre con 2 dígitos).",
    "hint": "h = g / 3600, m = (g % 3600) / 60, s = g % 60. Si algún valor es < 10, imprime un '0' delante.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int gotas;\n    cin >> gotas;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int gotas;\n    cin >> gotas;\n    int h = gotas / 3600;\n    int m = (gotas % 3600) / 60;\n    int s = gotas % 60;\n    if (h < 10) cout << \"0\";\n    cout << h << \":\";\n    if (m < 10) cout << \"0\";\n    cout << m << \":\";\n    if (s < 10) cout << \"0\";\n    cout << s << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "70 segundos",
        "stdin": "70",
        "expectedOutput": "00:01:10\n"
      },
      {
        "name": "3600 segundos",
        "stdin": "3600",
        "expectedOutput": "01:00:00\n"
      },
      {
        "name": "3661 segundos",
        "stdin": "3661",
        "expectedOutput": "01:01:01\n"
      }
    ]
  },
  {
    "id": "aer_274",
    "lessonId": "oie_01_expresiones",
    "source": "AceptaElReto #274",
    "title": "Semanas",
    "isStar": true,
    "statement": "Lee A (días del año), S (días de una semana) e I (día de la semana del 1 de enero, entre 1 y S). Imprime cuántas semanas completas tiene ese año.",
    "hint": "Si I == 1 no pierdes días al principio; si I > 1, los primeros (S - I + 1) días forman una semana incompleta. Usa (S - I + 1) % S.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int a, s, ini;\n    cin >> a >> s >> ini;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int a, s, ini;\n    cin >> a >> s >> ini;\n    int perdidos = (s - ini + 1) % s;\n    int dias = a - perdidos;\n    if (dias < 0) dias = 0;\n    cout << dias / s << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Empieza lunes",
        "stdin": "365 7 1",
        "expectedOutput": "52\n"
      },
      {
        "name": "Empieza martes",
        "stdin": "365 7 2",
        "expectedOutput": "51\n"
      },
      {
        "name": "Empieza domingo",
        "stdin": "365 7 7",
        "expectedOutput": "52\n"
      }
    ]
  },
  {
    "id": "aer_332",
    "lessonId": "oie_01_expresiones",
    "source": "AceptaElReto #332",
    "title": "Pesando carretas",
    "isStar": true,
    "statement": "Lee los 10 pesos de todas las parejas posibles de 5 carretas (ordenados de menor a mayor). Imprime los 5 pesos individuales ordenados de mayor a menor.",
    "hint": "Cada carreta aparece 4 veces: total = suma(s0..s9)/4. Además s0 = p0+p1 y s9 = p3+p4, así que p2 = total - s0 - s9. Luego p0 = s1 - p2 y p4 = s8 - p2.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int s0, s1, s2, s3, s4, s5, s6, s7, s8, s9;\n    cin >> s0 >> s1 >> s2 >> s3 >> s4 >> s5 >> s6 >> s7 >> s8 >> s9;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int s0, s1, s2, s3, s4, s5, s6, s7, s8, s9;\n    cin >> s0 >> s1 >> s2 >> s3 >> s4 >> s5 >> s6 >> s7 >> s8 >> s9;\n    int total = (s0 + s1 + s2 + s3 + s4 + s5 + s6 + s7 + s8 + s9) / 4;\n    int p2 = total - s0 - s9;\n    int p0 = s1 - p2;\n    int p4 = s8 - p2;\n    int p1 = s0 - p0;\n    int p3 = s9 - p4;\n    cout << p4 << \" \" << p3 << \" \" << p2 << \" \" << p1 << \" \" << p0 << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Iguales",
        "stdin": "10 10 10 10 10 10 10 10 10 10",
        "expectedOutput": "5 5 5 5 5\n"
      },
      {
        "name": "Ejemplo 2",
        "stdin": "4 4 4 7 7 7 7 7 7 10",
        "expectedOutput": "5 5 2 2 2\n"
      },
      {
        "name": "Ejemplo 3",
        "stdin": "3 4 5 5 6 6 7 7 8 9",
        "expectedOutput": "5 4 3 2 1\n"
      }
    ]
  },
  {
    "id": "aer_583",
    "lessonId": "oie_01_expresiones",
    "source": "AceptaElReto #583",
    "title": "Encuesta comprometedora",
    "isStar": true,
    "statement": "Lee c (respuestas comprometedoras) y a (aceptadas). La mitad de los encuestados respondió c por obligación de una moneda. Imprime el porcentaje entero real de c.",
    "hint": "Total t = c + a. Las respuestas sinceras son t/2 y las comprometedoras sinceras c - t/2. Simplificando con long long: (c - a) * 100 / (c + a).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long c, a;\n    cin >> c >> a;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long c, a;\n    cin >> c >> a;\n    long long pct = (c - a) * 100 / (c + a);\n    cout << pct << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "100%",
        "stdin": "100 0",
        "expectedOutput": "100\n"
      },
      {
        "name": "0%",
        "stdin": "50 50",
        "expectedOutput": "0\n"
      },
      {
        "name": "50%",
        "stdin": "75 25",
        "expectedOutput": "50\n"
      }
    ]
  }
];
