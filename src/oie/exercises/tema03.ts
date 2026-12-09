import type { OieExercise } from './types';

export const TEMA_03_EXERCISES: OieExercise[] = [
  {
    "id": "aer_369",
    "lessonId": "oie_03_bucles",
    "source": "AceptaElReto #369",
    "title": "Contando en la arena",
    "statement": "Lee un entero n (> 0) y escribe su representación en base 1 (es decir, n dígitos '1' seguidos).",
    "hint": "Usa un bucle for de 0 a n-1 imprimiendo '1' sin salto de línea y pon endl al final.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    for (int i = 0; i < n; i++) {\n        cout << \"1\";\n    }\n    cout << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "n = 1",
        "stdin": "1",
        "expectedOutput": "1\n"
      },
      {
        "name": "n = 4",
        "stdin": "4",
        "expectedOutput": "1111\n"
      },
      {
        "name": "n = 6",
        "stdin": "6",
        "expectedOutput": "111111\n"
      }
    ]
  },
  {
    "id": "aer_158",
    "lessonId": "oie_03_bucles",
    "source": "AceptaElReto #158",
    "title": "Los saltos de Mario",
    "statement": "Lee n y las alturas de n muros. Mario empieza sobre el primero y salta al siguiente hasta el último. Imprime cuántos saltos hace hacia arriba y cuántos hacia abajo.",
    "hint": "Lee la primera altura en 'anterior'. En un bucle de 1 a n-1 lee 'actual', compara con 'anterior' y al final actualiza anterior = actual.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    int anterior, actual;\n    int arriba = 0, abajo = 0;\n    cin >> anterior;\n    for (int i = 1; i < n; i++) {\n        cin >> actual;\n        if (actual > anterior) arriba++;\n        else if (actual < anterior) abajo++;\n        anterior = actual;\n    }\n    cout << arriba << \" \" << abajo << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Ejemplo 1",
        "stdin": "8\n1 4 2 2 3 5 3 4",
        "expectedOutput": "4 2\n"
      },
      {
        "name": "Iguales",
        "stdin": "2\n9 9",
        "expectedOutput": "0 0\n"
      },
      {
        "name": "Solo subidas",
        "stdin": "5\n1 2 3 4 5",
        "expectedOutput": "4 0\n"
      }
    ]
  },
  {
    "id": "aer_359",
    "lessonId": "oie_03_bucles",
    "source": "AceptaElReto #359",
    "title": "Timo en el cocedero de mariscos",
    "statement": "Lee una secuencia de enteros acabada en -1 (sin contarlo). Imprime \"Suerte\" si la suma es mayor que la cantidad de números, \"Justo\" si es igual o \"Timo\" si es menor.",
    "hint": "Lee el primer valor antes del while (v != -1) y vuelve a leer al final de cada iteración.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int v, suma = 0, n = 0;\n    cin >> v;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int v, suma = 0, n = 0;\n    cin >> v;\n    while (v != -1) {\n        suma += v;\n        n++;\n        cin >> v;\n    }\n    if (suma == n) cout << \"Justo\" << endl;\n    else if (suma > n) cout << \"Suerte\" << endl;\n    else cout << \"Timo\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Timo",
        "stdin": "0 1 -1",
        "expectedOutput": "Timo\n"
      },
      {
        "name": "Justo",
        "stdin": "1 1 -1",
        "expectedOutput": "Justo\n"
      },
      {
        "name": "Suerte",
        "stdin": "2 1 -1",
        "expectedOutput": "Suerte\n"
      }
    ]
  },
  {
    "id": "aer_165",
    "lessonId": "oie_03_bucles",
    "source": "AceptaElReto #165",
    "title": "Número hyperpar",
    "statement": "Lee un número entero no negativo. Imprime \"SI\" si todos sus dígitos son pares (hyperpar) o \"NO\" si tiene algún dígito impar.",
    "hint": "Mientras n != 0 y el último dígito (n % 10) sea par, haz n = n / 10. Si acabas con n == 0 es SI.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    while (n != 0 && (n % 10) % 2 == 0) {\n        n = n / 10;\n    }\n    if (n == 0) cout << \"SI\" << endl;\n    else cout << \"NO\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "2460",
        "stdin": "2460",
        "expectedOutput": "SI\n"
      },
      {
        "name": "1234",
        "stdin": "1234",
        "expectedOutput": "NO\n"
      },
      {
        "name": "2",
        "stdin": "2",
        "expectedOutput": "SI\n"
      },
      {
        "name": "0",
        "stdin": "0",
        "expectedOutput": "SI\n"
      }
    ]
  },
  {
    "id": "aer_170",
    "lessonId": "oie_03_bucles",
    "source": "AceptaElReto #170",
    "title": "Triángulos con piedras",
    "statement": "Con P piedras formas filas de 1, 2, 3, ... piedras. Imprime el tamaño del lado del mayor triángulo posible y cuántas piedras sobran.",
    "hint": "Usa un while (piedras >= fila): resta fila a piedras y aumenta fila en 1. Al salir, el lado completado es fila - 1.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int piedras;\n    cin >> piedras;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int piedras;\n    cin >> piedras;\n    int fila = 1;\n    while (piedras >= fila) {\n        piedras -= fila;\n        fila++;\n    }\n    cout << fila - 1 << \" \" << piedras << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "1 piedra",
        "stdin": "1",
        "expectedOutput": "1 0\n"
      },
      {
        "name": "6 piedras",
        "stdin": "6",
        "expectedOutput": "3 0\n"
      },
      {
        "name": "13 piedras",
        "stdin": "13",
        "expectedOutput": "4 3\n"
      }
    ]
  },
  {
    "id": "aer_119",
    "lessonId": "oie_03_bucles",
    "source": "AceptaElReto #119",
    "title": "Escudos del ejército romano",
    "statement": "Agrupa n legionarios formando siempre el mayor cuadrado s×s posible hasta no dejar ninguno. Cada cuadrado s×s usa s*s + 4*s escudos. Imprime el total de escudos.",
    "hint": "Mientras n > 0, halla el mayor s con s*s <= n (con sqrt o un bucle), resta s*s a n y suma s*s + 4*s escudos.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    int escudos = 0;\n    while (n > 0) {\n        int s = 1;\n        while ((s + 1) * (s + 1) <= n) {\n            s++;\n        }\n        n -= s * s;\n        escudos += s * s + 4 * s;\n    }\n    cout << escudos << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "35 legionarios",
        "stdin": "35",
        "expectedOutput": "71\n"
      },
      {
        "name": "20 legionarios",
        "stdin": "20",
        "expectedOutput": "44\n"
      },
      {
        "name": "10 legionarios",
        "stdin": "10",
        "expectedOutput": "26\n"
      }
    ]
  },
  {
    "id": "aer_205",
    "lessonId": "oie_03_bucles",
    "source": "AceptaElReto #205",
    "title": "Números de Lychrel",
    "isStar": true,
    "statement": "Invierte n y súmalo a sí mismo (al menos 1 vez) hasta obtener un capicúa. Imprime \"<vueltas> <capicúa>\", o \"Lychrel?\" si supera 1.000.000.000.",
    "hint": "Usa un do-while: invierte con un bucle auxiliar (rev = rev*10 + copia%10), suma, cuenta vuelta y comprueba si ya es capicúa o supera 10^9.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long num;\n    cin >> num;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long num;\n    cin >> num;\n    int vueltas = 0;\n    long long rev = 0;\n    do {\n        rev = 0;\n        long long copia = num;\n        while (copia > 0) {\n            rev = rev * 10 + copia % 10;\n            copia /= 10;\n        }\n        num += rev;\n        vueltas++;\n        rev = 0;\n        copia = num;\n        while (copia > 0) {\n            rev = rev * 10 + copia % 10;\n            copia /= 10;\n        }\n    } while (num <= 1000000000LL && num != rev);\n    if (num > 1000000000LL) cout << \"Lychrel?\" << endl;\n    else cout << vueltas << \" \" << num << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "91",
        "stdin": "91",
        "expectedOutput": "2 121\n"
      },
      {
        "name": "196",
        "stdin": "196",
        "expectedOutput": "Lychrel?\n"
      },
      {
        "name": "5445",
        "stdin": "5445",
        "expectedOutput": "4 79497\n"
      }
    ]
  },
  {
    "id": "aer_190",
    "lessonId": "oie_03_bucles",
    "source": "AceptaElReto #190",
    "title": "Dividir factoriales",
    "isStar": true,
    "statement": "Lee dos enteros num y den (num >= den). Calcula e imprime num! / den! sin desbordar.",
    "hint": "Simplifica la fracción: solo necesitas multiplicar los enteros desde den + 1 hasta num usando long long.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long num, den;\n    cin >> num >> den;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    long long num, den;\n    cin >> num >> den;\n    long long res = 1;\n    for (long long i = den + 1; i <= num; i++) {\n        res *= i;\n    }\n    cout << res << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "5! / 2!",
        "stdin": "5 2",
        "expectedOutput": "60\n"
      },
      {
        "name": "6! / 5!",
        "stdin": "6 5",
        "expectedOutput": "6\n"
      },
      {
        "name": "8! / 3!",
        "stdin": "8 3",
        "expectedOutput": "6720\n"
      },
      {
        "name": "17! / 8!",
        "stdin": "17 8",
        "expectedOutput": "8821612800\n"
      }
    ]
  },
  {
    "id": "aer_221",
    "lessonId": "oie_03_bucles",
    "source": "AceptaElReto #221",
    "title": "Entrando al cine",
    "isStar": true,
    "statement": "Lee n y n números de butaca. Imprime \"SI <pares>\" si todos los pares van al principio y todos los impares al final, o \"NO\" si algún par aparece detrás de un impar.",
    "hint": "Lleva un bool imparVisto = false. Si aparece un impar, márcalo true; si ya era true y llega un par, la fila falla (ok = false).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    int n;\n    cin >> n;\n    int pares = 0;\n    bool imparVisto = false;\n    bool ok = true;\n    for (int i = 0; i < n; i++) {\n        int v;\n        cin >> v;\n        if (imparVisto) {\n            if (v % 2 == 0) ok = false;\n        } else {\n            if (v % 2 == 0) pares++;\n            else imparVisto = true;\n        }\n    }\n    if (ok) cout << \"SI \" << pares << endl;\n    else cout << \"NO\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Válida",
        "stdin": "10\n2 4 6 8 10 1 3 5 7 9",
        "expectedOutput": "SI 5\n"
      },
      {
        "name": "Inválida",
        "stdin": "5\n6 2 3 0 1",
        "expectedOutput": "NO\n"
      },
      {
        "name": "Solo impares",
        "stdin": "3\n1 3 5",
        "expectedOutput": "SI 0\n"
      }
    ]
  }
];
