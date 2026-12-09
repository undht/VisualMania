import type { OieExercise } from './types';

export const TEMA_10_EXERCISES: OieExercise[] = [
  {
    "id": "aer_167",
    "lessonId": "oie_10_recursividad",
    "source": "AceptaElReto #167",
    "title": "Pintando fractales",
    "statement": "Un cuadrado de lado L tiene en cada una de sus 4 esquinas otro cuadrado de lado L/2 (división entera), y así hasta lado 1. Dado L, imprime la suma de los perímetros de todos los cuadrados.",
    "hint": "Función recursiva tinta(L): si L == 0 devuelve 0; si no, el cuadrado actual suma 4 * L y en sus 4 esquinas hay 4 * tinta(L / 2).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\n// @viz recursion(tinta)\nint tinta(int l) {\n    // Tu código aquí\n    return 0;\n}\n\nint main() {\n    int l;\n    cin >> l;\n    cout << tinta(l) << endl;\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\n// @viz recursion(tinta)\nint tinta(int l) {\n    if (l == 0) return 0;\n    return 4 * l + 4 * tinta(l / 2);\n}\n\nint main() {\n    int l;\n    cin >> l;\n    cout << tinta(l) << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Lado 1",
        "stdin": "1",
        "expectedOutput": "4\n"
      },
      {
        "name": "Lado 3",
        "stdin": "3",
        "expectedOutput": "28\n"
      },
      {
        "name": "Lado 5",
        "stdin": "5",
        "expectedOutput": "116\n"
      }
    ]
  },
  {
    "id": "aer_104",
    "lessonId": "oie_10_recursividad",
    "source": "AceptaElReto #104",
    "title": "Móviles",
    "statement": "Un móvil se describe con pi, di, pd, dd (peso y distancia a cada lado). Si pi == 0 o pd == 0, en ese lado cuelga un submóvil descrito justo después (primero el izquierdo). Imprime \"SI\" si todo está en equilibrio (pi*di == pd*dd) o \"NO\".",
    "hint": "Crea una función recursiva int peso_movil() que devuelva -1 si está desequilibrado o el peso total (pi + pd) si está equilibrado. ¡Lee ambos submóviles aunque el primero falle!",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\n// @viz recursion(peso_movil)\nint peso_movil() {\n    int pi, di, pd, dd;\n    cin >> pi >> di >> pd >> dd;\n    // Tu código aquí\n    return -1;\n}\n\nint main() {\n    if (peso_movil() != -1) cout << \"SI\" << endl;\n    else cout << \"NO\" << endl;\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\n// @viz recursion(peso_movil)\nint peso_movil() {\n    int pi, di, pd, dd;\n    cin >> pi >> di >> pd >> dd;\n    bool ok = true;\n    if (pi == 0) {\n        pi = peso_movil();\n        if (pi == -1) ok = false;\n    }\n    if (pd == 0) {\n        pd = peso_movil();\n        if (pd == -1) ok = false;\n    }\n    if (!ok || pi * di != pd * dd) return -1;\n    return pi + pd;\n}\n\nint main() {\n    if (peso_movil() != -1) cout << \"SI\" << endl;\n    else cout << \"NO\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Equilibrado",
        "stdin": "0 2 0 4\n0 3 0 1\n1 1 1 1\n2 4 4 2\n1 6 3 2",
        "expectedOutput": "SI\n"
      },
      {
        "name": "Desequilibrado",
        "stdin": "0 1 3 4\n2 3 3 2",
        "expectedOutput": "NO\n"
      }
    ]
  },
  {
    "id": "aer_183",
    "lessonId": "oie_10_recursividad",
    "source": "AceptaElReto #183",
    "title": "Anélidos",
    "statement": "Lee un número de fases F y una oruga formada por anillos 'A' y 'N' acabada en 'C' (cabeza). En cada fase, cada 'A' pasa a \"AN\" y cada 'N' pasa a \"NA\". Imprime la oruga resultante acabada en 'C'.",
    "hint": "Función recursiva crecer(string cuerpo, int fases): si fases == 0 devuelve cuerpo; si no, expande cada letra ('A'->\"AN\", 'N'->\"NA\") y llama a crecer(nuevo, fases - 1).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\n// @viz recursion(crecer)\nstring crecer(string cuerpo, int fases) {\n    // Tu código aquí\n    return cuerpo;\n}\n\nint main() {\n    int f;\n    string s;\n    cin >> f >> s;\n    string cuerpo = s.substr(0, (int)s.size() - 1);\n    cout << crecer(cuerpo, f) << \"C\" << endl;\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\n// @viz recursion(crecer)\nstring crecer(string cuerpo, int fases) {\n    if (fases == 0) return cuerpo;\n    string sig = \"\";\n    for (int i = 0; i < (int)cuerpo.size(); i++) {\n        if (cuerpo[i] == 'A') sig += \"AN\";\n        else sig += \"NA\";\n    }\n    return crecer(sig, fases - 1);\n}\n\nint main() {\n    int f;\n    string s;\n    cin >> f >> s;\n    string cuerpo = s.substr(0, (int)s.size() - 1);\n    cout << crecer(cuerpo, f) << \"C\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "1 fase AC",
        "stdin": "1 AC",
        "expectedOutput": "ANC\n"
      },
      {
        "name": "1 fase NAC",
        "stdin": "1 NAC",
        "expectedOutput": "NAANC\n"
      },
      {
        "name": "2 fases NC",
        "stdin": "2 NC",
        "expectedOutput": "NAANC\n"
      }
    ]
  },
  {
    "id": "aer_136",
    "lessonId": "oie_10_recursividad",
    "source": "AceptaElReto #136",
    "title": "Encadenando trolls",
    "isStar": true,
    "statement": "Un hobbit carga F eslabones y un enano 2*F. Si una cadena de N eslabones pesa <= 2*F, no se parte (0 cortes). Si no, se rompe en 2 trozos: N/3 (corto) y N - N/3 (largo) y se repite el proceso. ¿Cuántos cortes hacen falta?",
    "hint": "Caso base: si n <= 2 * f devuelve 0. Caso recursivo: izq = n / 3, der = n - izq, devuelve 1 + cortes(f, izq) + cortes(f, der).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\n// @viz recursion(cortes)\nint cortes(int f, int n) {\n    // Tu código aquí\n    return 0;\n}\n\nint main() {\n    int f, n;\n    cin >> f >> n;\n    cout << cortes(f, n) << endl;\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\n// @viz recursion(cortes)\nint cortes(int f, int n) {\n    if (n <= 2 * f) return 0;\n    int izq = n / 3;\n    int der = n - izq;\n    return 1 + cortes(f, izq) + cortes(f, der);\n}\n\nint main() {\n    int f, n;\n    cin >> f >> n;\n    cout << cortes(f, n) << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Cabe a un hobbit",
        "stdin": "10 8",
        "expectedOutput": "0\n"
      },
      {
        "name": "Cabe a un enano",
        "stdin": "5 10",
        "expectedOutput": "0\n"
      },
      {
        "name": "1 corte",
        "stdin": "1 3",
        "expectedOutput": "1\n"
      },
      {
        "name": "2 cortes",
        "stdin": "1 4",
        "expectedOutput": "2\n"
      }
    ]
  }
];
