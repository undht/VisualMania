import type { OieExercise } from './types';

export const TEMA_08_EXERCISES: OieExercise[] = [
  {
    "id": "euler_01",
    "lessonId": "oie_08_funciones",
    "source": "ProjectEuler #1 · OIE",
    "title": "Múltiplos de 3 o 5",
    "statement": "Crea una función bool es_multiplo(int x) que indique si x es múltiplo de 3 o 5. Lee n y suma todos los naturales menores que n que cumplan la función.",
    "hint": "es_multiplo(x) devuelve (x % 3 == 0 || x % 5 == 0). Recorre i desde 1 hasta n - 1.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nbool es_multiplo(int x) {\n    // Tu código aquí\n    return false;\n}\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nbool es_multiplo(int x) {\n    return x % 3 == 0 || x % 5 == 0;\n}\n\nint main() {\n    int n;\n    cin >> n;\n    long long suma = 0;\n    for (int i = 1; i < n; i++) {\n        if (es_multiplo(i)) suma += i;\n    }\n    cout << suma << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "n = 10",
        "stdin": "10",
        "expectedOutput": "23\n"
      },
      {
        "name": "n = 100",
        "stdin": "100",
        "expectedOutput": "2318\n"
      }
    ]
  },
  {
    "id": "euler_02",
    "lessonId": "oie_08_funciones",
    "source": "ProjectEuler #2 · OIE",
    "title": "Números de Fibonacci pares",
    "statement": "Crea una función suma_fibo_pares(long long limite) que genere Fibonacci empezando en 1, 2 y sume los términos pares menores o iguales a limite (el reto oficial usa 4.000.000).",
    "hint": "Mantén a = 1, b = 2. Mientras b <= limite, si b % 2 == 0 súmalo; luego sig = a + b, a = b, b = sig.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long suma_fibo_pares(long long limite) {\n    // Tu código aquí\n    return 0;\n}\n\nint main() {\n    long long limite;\n    cin >> limite;\n    cout << suma_fibo_pares(limite) << endl;\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long suma_fibo_pares(long long limite) {\n    long long a = 1, b = 2, suma = 0;\n    while (b <= limite) {\n        if (b % 2 == 0) suma += b;\n        long long sig = a + b;\n        a = b;\n        b = sig;\n    }\n    return suma;\n}\n\nint main() {\n    long long limite;\n    cin >> limite;\n    cout << suma_fibo_pares(limite) << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Hasta 10",
        "stdin": "10",
        "expectedOutput": "10\n"
      },
      {
        "name": "Hasta 100",
        "stdin": "100",
        "expectedOutput": "44\n"
      },
      {
        "name": "Oficial (4.000.000)",
        "stdin": "4000000",
        "expectedOutput": "4613732\n"
      }
    ]
  },
  {
    "id": "euler_03",
    "lessonId": "oie_08_funciones",
    "source": "ProjectEuler #3 · OIE",
    "title": "Mayor factor primo",
    "statement": "Implementa una función long long mayor_factor_primo(long long n) que devuelva el mayor divisor primo de n (ej. para 13195 los factores son 5, 7, 13 y 29 -> 29).",
    "hint": "Prueba divisores d desde 2 mientras d * d <= n: cada vez que n % d == 0, guarda ans = d y divide n /= d. Si al salir n > 1, ese n es el mayor factor primo.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long mayor_factor_primo(long long n) {\n    // Tu código aquí\n    return n;\n}\n\nint main() {\n    long long n;\n    cin >> n;\n    cout << mayor_factor_primo(n) << endl;\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long mayor_factor_primo(long long n) {\n    long long ans = 1;\n    for (long long d = 2; d * d <= n; d++) {\n        while (n % d == 0) {\n            ans = d;\n            n /= d;\n        }\n    }\n    if (n > 1) ans = n;\n    return ans;\n}\n\nint main() {\n    long long n;\n    cin >> n;\n    cout << mayor_factor_primo(n) << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "60",
        "stdin": "60",
        "expectedOutput": "5\n"
      },
      {
        "name": "13195",
        "stdin": "13195",
        "expectedOutput": "29\n"
      },
      {
        "name": "30030",
        "stdin": "30030",
        "expectedOutput": "13\n"
      }
    ]
  },
  {
    "id": "euler_04",
    "lessonId": "oie_08_funciones",
    "source": "ProjectEuler #4 · OIE",
    "title": "Mayor producto capicúa",
    "statement": "Crea una función bool es_capicua(int x). Lee dos límites a y b, y halla el mayor número capicúa que sea producto de dos enteros entre a y b (ej. 10..99 -> 9009 = 91×99).",
    "hint": "En es_capicua(x) invierte los dígitos y compara con x. Busca descendiendo desde b hasta a y corta el bucle interior si a*b <= mejor.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nbool es_capicua(int x) {\n    // Tu código aquí\n    return false;\n}\n\nint main() {\n    int lo, hi;\n    cin >> lo >> hi;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nbool es_capicua(int x) {\n    int orig = x, rev = 0;\n    while (x > 0) {\n        rev = rev * 10 + x % 10;\n        x /= 10;\n    }\n    return orig == rev;\n}\n\nint main() {\n    int lo, hi;\n    cin >> lo >> hi;\n    int mejor = 0;\n    for (int a = hi; a >= lo; a--) {\n        if (a * a <= mejor) break;\n        for (int b = a; b >= lo; b--) {\n            int prod = a * b;\n            if (prod <= mejor) break;\n            if (es_capicua(prod)) {\n                mejor = prod;\n                break;\n            }\n        }\n    }\n    cout << mejor << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Rango 10..30",
        "stdin": "10 30",
        "expectedOutput": "696\n"
      },
      {
        "name": "2 dígitos (10..99)",
        "stdin": "10 99",
        "expectedOutput": "9009\n"
      }
    ]
  },
  {
    "id": "euler_05",
    "lessonId": "oie_08_funciones",
    "source": "ProjectEuler #5 · OIE",
    "title": "Múltiplo menor",
    "statement": "Implementa las funciones mcd(a, b) y mcm(a, b). Lee n y calcula el menor entero positivo divisible por todos los números de 1 hasta n (para 10 es 2520; el reto oficial es 20).",
    "hint": "mcm(a, b) = (a / mcd(a, b)) * b. Empieza con res = 1 y haz res = mcm(res, i) para i = 2..n.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long mcd(long long a, long long b) {\n    // Tu código aquí\n    return 1;\n}\n\nlong long mcm(long long a, long long b) {\n    return (a / mcd(a, b)) * b;\n}\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long mcd(long long a, long long b) {\n    while (b != 0) {\n        long long r = a % b;\n        a = b;\n        b = r;\n    }\n    return a;\n}\n\nlong long mcm(long long a, long long b) {\n    return (a / mcd(a, b)) * b;\n}\n\nint main() {\n    int n;\n    cin >> n;\n    long long res = 1;\n    for (int i = 2; i <= n; i++) {\n        res = mcm(res, i);\n    }\n    cout << res << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "1..10",
        "stdin": "10",
        "expectedOutput": "2520\n"
      },
      {
        "name": "1..15",
        "stdin": "15",
        "expectedOutput": "360360\n"
      },
      {
        "name": "Oficial (1..20)",
        "stdin": "20",
        "expectedOutput": "232792560\n"
      }
    ]
  },
  {
    "id": "euler_06",
    "lessonId": "oie_08_funciones",
    "source": "ProjectEuler #6 · OIE",
    "title": "Suma de diferencia de cuadrados",
    "statement": "Crea las funciones suma_cuadrados(n) y cuadrado_de_la_suma(n). Lee n e imprime la diferencia (1+2+...+n)² - (1²+2²+...+n²).",
    "hint": "Suma i desde 1 hasta n y elévalo al cuadrado por un lado; suma i*i por otro y réstalos con long long.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long suma_cuadrados(int n) {\n    // Tu código aquí\n    return 0;\n}\n\nlong long cuadrado_de_la_suma(int n) {\n    // Tu código aquí\n    return 0;\n}\n\nint main() {\n    int n;\n    cin >> n;\n    cout << cuadrado_de_la_suma(n) - suma_cuadrados(n) << endl;\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long suma_cuadrados(int n) {\n    long long s = 0;\n    for (int i = 1; i <= n; i++) s += (long long)i * i;\n    return s;\n}\n\nlong long cuadrado_de_la_suma(int n) {\n    long long s = 0;\n    for (int i = 1; i <= n; i++) s += i;\n    return s * s;\n}\n\nint main() {\n    int n;\n    cin >> n;\n    cout << cuadrado_de_la_suma(n) - suma_cuadrados(n) << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "n = 10",
        "stdin": "10",
        "expectedOutput": "2640\n"
      },
      {
        "name": "Oficial (n = 100)",
        "stdin": "100",
        "expectedOutput": "25164150\n"
      }
    ]
  },
  {
    "id": "euler_07",
    "lessonId": "oie_08_funciones",
    "source": "ProjectEuler #7 · OIE",
    "title": "N-ésimo número primo",
    "statement": "Implementa bool es_primo(int x). Lee k e imprime el k-ésimo número primo (el 6º primo es 13).",
    "hint": "En es_primo(x) comprueba divisores d desde 2 hasta d * d <= x. Avanza un candidato contando cuántos primos llevas hasta llegar a k.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nbool es_primo(int x) {\n    // Tu código aquí\n    return false;\n}\n\nint main() {\n    int k;\n    cin >> k;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nbool es_primo(int x) {\n    if (x < 2) return false;\n    for (int d = 2; d * d <= x; d++) {\n        if (x % d == 0) return false;\n    }\n    return true;\n}\n\nint main() {\n    int k;\n    cin >> k;\n    int encontrados = 0, num = 1;\n    while (encontrados < k) {\n        num++;\n        if (es_primo(num)) encontrados++;\n    }\n    cout << num << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "6º primo",
        "stdin": "6",
        "expectedOutput": "13\n"
      },
      {
        "name": "10º primo",
        "stdin": "10",
        "expectedOutput": "29\n"
      },
      {
        "name": "25º primo",
        "stdin": "25",
        "expectedOutput": "97\n"
      }
    ]
  },
  {
    "id": "euler_09",
    "lessonId": "oie_08_funciones",
    "source": "ProjectEuler #9 · OIE",
    "title": "Triplete pitagórico especial",
    "isStar": true,
    "statement": "Dado un perímetro S, encuentra el triplete pitagórico a < b < c tal que a + b + c = S y a² + b² = c², e imprime el producto a * b * c (el reto oficial usa S = 1000).",
    "hint": "Despejando c = S - a - b en a² + b² = c² sale b = S*(S - 2*a) / (2*(S - a)). Comprueba con un solo bucle en a si esa división es exacta y a < b < c.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long producto_triplete(int s) {\n    // Tu código aquí\n    return 0;\n}\n\nint main() {\n    int s;\n    cin >> s;\n    cout << producto_triplete(s) << endl;\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nlong long producto_triplete(int s) {\n    for (int a = 1; a < s / 3; a++) {\n        long long num = (long long)s * (s - 2 * a);\n        long long den = 2LL * (s - a);\n        if (num % den == 0) {\n            long long b = num / den;\n            long long c = s - a - b;\n            if (a < b && b < c && (long long)a * a + b * b == c * c) {\n                return (long long)a * b * c;\n            }\n        }\n    }\n    return 0;\n}\n\nint main() {\n    int s;\n    cin >> s;\n    cout << producto_triplete(s) << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "3-4-5 (S=12)",
        "stdin": "12",
        "expectedOutput": "60\n"
      },
      {
        "name": "5-12-13 (S=30)",
        "stdin": "30",
        "expectedOutput": "780\n"
      },
      {
        "name": "Oficial (S=1000)",
        "stdin": "1000",
        "expectedOutput": "31875000\n"
      }
    ]
  },
  {
    "id": "euler_10",
    "lessonId": "oie_08_funciones",
    "source": "ProjectEuler #10 · OIE",
    "title": "Suma de números primos",
    "statement": "Reutiliza tu función bool es_primo(int x). Lee n e imprime la suma de todos los números primos estrictamente menores que n (para n = 10 es 2 + 3 + 5 + 7 = 17).",
    "hint": "Recorre x desde 2 hasta n - 1 y acumula en un long long cada vez que es_primo(x) sea true.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nbool es_primo(int x) {\n    // Tu código aquí\n    return false;\n}\n\nint main() {\n    int n;\n    cin >> n;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nbool es_primo(int x) {\n    if (x < 2) return false;\n    for (int d = 2; d * d <= x; d++) {\n        if (x % d == 0) return false;\n    }\n    return true;\n}\n\nint main() {\n    int n;\n    cin >> n;\n    long long suma = 0;\n    for (int i = 2; i < n; i++) {\n        if (es_primo(i)) suma += i;\n    }\n    cout << suma << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Menores que 10",
        "stdin": "10",
        "expectedOutput": "17\n"
      },
      {
        "name": "Menores que 30",
        "stdin": "30",
        "expectedOutput": "129\n"
      },
      {
        "name": "Menores que 100",
        "stdin": "100",
        "expectedOutput": "1060\n"
      }
    ]
  }
];
