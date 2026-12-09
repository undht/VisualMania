import type { OieExercise } from './types';

export const TEMA_02_EXERCISES: OieExercise[] = [
  {
    "id": "aer_217",
    "lessonId": "oie_02_condicionales",
    "source": "AceptaElReto #217",
    "title": "¿Qué lado de la calle?",
    "statement": "Lee el número de una vivienda. Imprime \"IZQUIERDA\" si es impar o \"DERECHA\" si es par.",
    "hint": "Un número es impar si n % 2 == 1 (o n % 2 != 0).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    if (n % 2 == 1) {\n        cout << \"IZQUIERDA\" << endl;\n    } else {\n        cout << \"DERECHA\" << endl;\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "Impar (3)",
        "stdin": "3",
        "expectedOutput": "IZQUIERDA\n"
      },
      {
        "name": "Par (10)",
        "stdin": "10",
        "expectedOutput": "DERECHA\n"
      },
      {
        "name": "Impar (41)",
        "stdin": "41",
        "expectedOutput": "IZQUIERDA\n"
      }
    ]
  },
  {
    "id": "aer_313",
    "lessonId": "oie_02_condicionales",
    "source": "AceptaElReto #313",
    "title": "Fin de mes",
    "statement": "Lee dos enteros: saldo inicial y cambio estimado. Escribe \"SI\" si acabas el mes con saldo >= 0 o \"NO\" en caso contrario.",
    "hint": "Comprueba if (saldo + cambio >= 0).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int saldo, cambio;\n    cin >> saldo >> cambio;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int saldo, cambio;\n    cin >> saldo >> cambio;\n    if (saldo + cambio >= 0) {\n        cout << \"SI\" << endl;\n    } else {\n        cout << \"NO\" << endl;\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "Positivo",
        "stdin": "100 -10",
        "expectedOutput": "SI\n"
      },
      {
        "name": "Negativo",
        "stdin": "-10 -100",
        "expectedOutput": "NO\n"
      },
      {
        "name": "Justo cero",
        "stdin": "-10 10",
        "expectedOutput": "SI\n"
      },
      {
        "name": "Gran gasto",
        "stdin": "100 -1000",
        "expectedOutput": "NO\n"
      }
    ]
  },
  {
    "id": "aer_355",
    "lessonId": "oie_02_condicionales",
    "source": "AceptaElReto #355",
    "title": "Gregorio XIII",
    "statement": "Dado un año (> 1582), imprime cuántos días tiene su mes de febrero (29 si es bisiesto, 28 si no). Es bisiesto si es múltiplo de 4, salvo múltiplos de 100 que no lo sean de 400.",
    "hint": "Combina operadores lógicos: (anio % 4 == 0 && anio % 100 != 0) || (anio % 400 == 0).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int anio;\n    cin >> anio;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int anio;\n    cin >> anio;\n    if ((anio % 4 == 0 && anio % 100 != 0) || anio % 400 == 0) {\n        cout << 29 << endl;\n    } else {\n        cout << 28 << endl;\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "1584 (bisiesto)",
        "stdin": "1584",
        "expectedOutput": "29\n"
      },
      {
        "name": "1600 (múltiplo 400)",
        "stdin": "1600",
        "expectedOutput": "29\n"
      },
      {
        "name": "1699 (normal)",
        "stdin": "1699",
        "expectedOutput": "28\n"
      },
      {
        "name": "1700 (múltiplo 100)",
        "stdin": "1700",
        "expectedOutput": "28\n"
      }
    ]
  },
  {
    "id": "aer_427",
    "lessonId": "oie_02_condicionales",
    "source": "AceptaElReto #427",
    "title": "Yo soy tu…",
    "statement": "Lee dos palabras: nombre y parentesco. Escribe \"<nombre>, yo soy tu <parentesco>\", salvo si son exactamente \"Luke\" y \"padre\" (en cuyo caso imprime \"TOP SECRET\").",
    "hint": "Comprueba if (nombre == \"Luke\" && parentesco == \"padre\"). Atención a mayúsculas y espacios.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string nombre, parentesco;\n    cin >> nombre >> parentesco;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string nombre, parentesco;\n    cin >> nombre >> parentesco;\n    if (nombre == \"Luke\" && parentesco == \"padre\") {\n        cout << \"TOP SECRET\" << endl;\n    } else {\n        cout << nombre << \", yo soy tu \" << parentesco << endl;\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "Luke padre",
        "stdin": "Luke padre",
        "expectedOutput": "TOP SECRET\n"
      },
      {
        "name": "Princesa",
        "stdin": "Princesa Principe",
        "expectedOutput": "Princesa, yo soy tu Principe\n"
      },
      {
        "name": "Mayúscula Padre",
        "stdin": "Luke Padre",
        "expectedOutput": "Luke, yo soy tu Padre\n"
      }
    ]
  },
  {
    "id": "aer_180",
    "lessonId": "oie_02_condicionales",
    "source": "AceptaElReto #180",
    "title": "Triángulos",
    "statement": "Dadas las longitudes de 3 segmentos, imprime ACUTANGULO, RECTANGULO, OBTUSANGULO o IMPOSIBLE si no pueden formar un triángulo.",
    "hint": "Ordena a <= b <= c intercambiando con if. Si a + b <= c es IMPOSIBLE; si no, compara a*a + b*b con c*c.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int a, b, c;\n    cin >> a >> b >> c;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int a, b, c;\n    cin >> a >> b >> c;\n    if (a > b) swap(a, b);\n    if (a > c) swap(a, c);\n    if (b > c) swap(b, c);\n    if (a + b <= c) {\n        cout << \"IMPOSIBLE\" << endl;\n    } else if (a * a + b * b > c * c) {\n        cout << \"ACUTANGULO\" << endl;\n    } else if (a * a + b * b == c * c) {\n        cout << \"RECTANGULO\" << endl;\n    } else {\n        cout << \"OBTUSANGULO\" << endl;\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "Acutángulo",
        "stdin": "3 4 4",
        "expectedOutput": "ACUTANGULO\n"
      },
      {
        "name": "Rectángulo",
        "stdin": "5 3 4",
        "expectedOutput": "RECTANGULO\n"
      },
      {
        "name": "Obtusángulo",
        "stdin": "3 4 6",
        "expectedOutput": "OBTUSANGULO\n"
      },
      {
        "name": "Imposible",
        "stdin": "3 4 7",
        "expectedOutput": "IMPOSIBLE\n"
      }
    ]
  },
  {
    "id": "aer_304",
    "lessonId": "oie_02_condicionales",
    "source": "AceptaElReto #304",
    "title": "División euclídea",
    "isStar": true,
    "statement": "Lee dividendo a y divisor b. Imprime cociente y resto de la división euclídea (con resto siempre >= 0 y < |b|), o \"DIV0\" si b == 0.",
    "hint": "En C++ a % b puede ser negativo si a < 0. Si r < 0: si b > 0 haz r += b y q--; si b < 0 haz r -= b y q++.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int a, b;\n    cin >> a >> b;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int a, b;\n    cin >> a >> b;\n    if (b == 0) {\n        cout << \"DIV0\" << endl;\n    } else {\n        int q = a / b;\n        int r = a % b;\n        if (r < 0) {\n            if (b > 0) {\n                r = r + b;\n                q = q - 1;\n            } else {\n                r = r - b;\n                q = q + 1;\n            }\n        }\n        cout << q << \" \" << r << endl;\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "7 / 3",
        "stdin": "7 3",
        "expectedOutput": "2 1\n"
      },
      {
        "name": "7 / -3",
        "stdin": "7 -3",
        "expectedOutput": "-2 1\n"
      },
      {
        "name": "-7 / 3",
        "stdin": "-7 3",
        "expectedOutput": "-3 2\n"
      },
      {
        "name": "-7 / -3",
        "stdin": "-7 -3",
        "expectedOutput": "3 2\n"
      },
      {
        "name": "División por 0",
        "stdin": "7 0",
        "expectedOutput": "DIV0\n"
      }
    ]
  },
  {
    "id": "aer_114",
    "lessonId": "oie_02_condicionales",
    "source": "AceptaElReto #114",
    "title": "Último dígito del factorial",
    "isStar": true,
    "statement": "Dado un número natural n, imprime únicamente el último dígito de su factorial n!.",
    "hint": "A partir de 5! = 120, todos los factoriales multiplican por 2 y por 5, así que acaban siempre en 0.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    if (n == 0 || n == 1) cout << 1 << endl;\n    else if (n == 2) cout << 2 << endl;\n    else if (n == 3) cout << 6 << endl;\n    else if (n == 4) cout << 4 << endl;\n    else cout << 0 << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "2!",
        "stdin": "2",
        "expectedOutput": "2\n"
      },
      {
        "name": "3!",
        "stdin": "3",
        "expectedOutput": "6\n"
      },
      {
        "name": "4!",
        "stdin": "4",
        "expectedOutput": "4\n"
      },
      {
        "name": "10!",
        "stdin": "10",
        "expectedOutput": "0\n"
      }
    ]
  },
  {
    "id": "aer_241",
    "lessonId": "oie_02_condicionales",
    "source": "AceptaElReto #241",
    "title": "Me quiere, no me quiere",
    "isStar": true,
    "statement": "Hay n hojas en el suelo procedentes de tréboles de 3 y 4 hojas. Imprime el menor número posible de tréboles de 4 hojas, o \"IMPOSIBLE\" si no se puede formar n.",
    "hint": "Con menos de 3 hojas o con exactamente 5 hojas es IMPOSIBLE. En el resto de casos, la respuesta es n % 3.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    if (n < 3 || n == 5) {\n        cout << \"IMPOSIBLE\" << endl;\n    } else {\n        cout << n % 3 << endl;\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "1 hoja",
        "stdin": "1",
        "expectedOutput": "IMPOSIBLE\n"
      },
      {
        "name": "5 hojas",
        "stdin": "5",
        "expectedOutput": "IMPOSIBLE\n"
      },
      {
        "name": "3 hojas",
        "stdin": "3",
        "expectedOutput": "0\n"
      },
      {
        "name": "7 hojas",
        "stdin": "7",
        "expectedOutput": "1\n"
      }
    ]
  },
  {
    "id": "aer_397",
    "lessonId": "oie_02_condicionales",
    "source": "AceptaElReto #397",
    "title": "¿Es múltiplo de 3?",
    "isStar": true,
    "statement": "Si concatenamos todos los números de 1 hasta n (ej. n=6 -> 123456), di \"SI\" si el número resultante es múltiplo de 3 o \"NO\" si no lo es.",
    "hint": "Observa el resto módulo 3 para n=1,2,3,4,5,6: solo falla cuando n % 3 == 1.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    if (n % 3 == 1) {\n        cout << \"NO\" << endl;\n    } else {\n        cout << \"SI\" << endl;\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "n = 2",
        "stdin": "2",
        "expectedOutput": "SI\n"
      },
      {
        "name": "n = 6",
        "stdin": "6",
        "expectedOutput": "SI\n"
      },
      {
        "name": "n = 130000000",
        "stdin": "130000000",
        "expectedOutput": "NO\n"
      }
    ]
  }
];
