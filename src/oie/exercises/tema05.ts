import type { OieExercise } from './types';

export const TEMA_05_EXERCISES: OieExercise[] = [
  {
    "id": "aer_467",
    "lessonId": "oie_05_char_string",
    "source": "AceptaElReto #467",
    "title": "Polisílaba es polisílaba",
    "statement": "Lee una frase con el formato \"X es Y\". Escribe \"TAUTOLOGIA\" si X e Y son la misma palabra (sin distinguir mayúsculas y minúsculas) o \"NO TAUTOLOGIA\" en caso contrario.",
    "hint": "Lee las 3 palabras (cin >> x >> es >> y), pasa x e y a minúsculas con tolower() y compáralas.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string x, es, y;\n    cin >> x >> es >> y;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string x, es, y;\n    cin >> x >> es >> y;\n    for (int i = 0; i < (int)x.size(); i++) x[i] = tolower(x[i]);\n    for (int i = 0; i < (int)y.size(); i++) y[i] = tolower(y[i]);\n    if (x == y) cout << \"TAUTOLOGIA\" << endl;\n    else cout << \"NO TAUTOLOGIA\" << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Polisílaba",
        "stdin": "Polisilaba es polisilaba",
        "expectedOutput": "TAUTOLOGIA\n"
      },
      {
        "name": "Naranja",
        "stdin": "NARANJA es naranja",
        "expectedOutput": "TAUTOLOGIA\n"
      },
      {
        "name": "Mandarina",
        "stdin": "Mandarina es naranja",
        "expectedOutput": "NO TAUTOLOGIA\n"
      }
    ]
  },
  {
    "id": "aer_372",
    "lessonId": "oie_05_char_string",
    "source": "AceptaElReto #372",
    "title": "La farsante de Mary Poppins",
    "statement": "Lee una palabra (todas minúsculas salvo opcionalmente la primera letra). Escríbela al revés letra a letra, manteniendo mayúscula la primera letra si originalmente empezaba por mayúscula.",
    "hint": "Recuerda en un bool si isupper(s[0]), pasa todo a minúsculas, invierte la cadena y, si empezaba por mayúscula, pon res[0] = toupper(res[0]).",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string s;\n    cin >> s;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string s;\n    cin >> s;\n    bool mayus = isupper(s[0]);\n    string res = \"\";\n    for (int i = (int)s.size() - 1; i >= 0; i--) {\n        res.push_back(tolower(s[i]));\n    }\n    if (mayus) res[0] = toupper(res[0]);\n    cout << res << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Mary",
        "stdin": "Mary",
        "expectedOutput": "Yram\n"
      },
      {
        "name": "supercalifragilistico",
        "stdin": "supercalifragilisticoespialidoso",
        "expectedOutput": "osodilaipseocitsiligarfilacrepus\n"
      },
      {
        "name": "Hola",
        "stdin": "Hola",
        "expectedOutput": "Aloh\n"
      }
    ]
  },
  {
    "id": "aer_522",
    "lessonId": "oie_05_char_string",
    "source": "AceptaElReto #522",
    "title": "La desconfianza de la ASALE",
    "statement": "Lee dos palabras distintas en minúsculas. Imprime cuál iría antes en un diccionario antiguo donde los dígrafos \"ch\" (tras la c) y \"ll\" (tras la l) son letras propias.",
    "hint": "Convierte cada palabra en un vector<int> de códigos: a=0, b=1, c=2, ch=3, d=4... l=12, ll=13, m=14... y compara posición a posición.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string a, b;\n    cin >> a >> b;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nvector<int> codificar(string w) {\n    vector<int> res;\n    for (int i = 0; i < (int)w.size(); i++) {\n        if (w[i] == 'c' && i + 1 < (int)w.size() && w[i + 1] == 'h') {\n            res.push_back(3);\n            i++;\n        } else if (w[i] == 'l' && i + 1 < (int)w.size() && w[i + 1] == 'l') {\n            res.push_back(13);\n            i++;\n        } else {\n            int c = w[i] - 'a';\n            if (c >= 12) c += 2;\n            else if (c >= 3) c += 1;\n            res.push_back(c);\n        }\n    }\n    return res;\n}\n\nint main() {\n    string a, b;\n    cin >> a >> b;\n    vector<int> ca = codificar(a);\n    vector<int> cb = codificar(b);\n    int lim = min((int)ca.size(), (int)cb.size());\n    int cmp = 0;\n    for (int i = 0; i < lim; i++) {\n        if (ca[i] != cb[i]) {\n            cmp = (ca[i] < cb[i]) ? -1 : 1;\n            break;\n        }\n    }\n    if (cmp == 0) cmp = ((int)ca.size() < (int)cb.size()) ? -1 : 1;\n    cout << (cmp < 0 ? a : b) << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "allanar / alunizar",
        "stdin": "allanar alunizar",
        "expectedOutput": "alunizar\n"
      },
      {
        "name": "cacho / cacique",
        "stdin": "cacho cacique",
        "expectedOutput": "cacique\n"
      },
      {
        "name": "cuchillo / chocolate",
        "stdin": "cuchillo chocolate",
        "expectedOutput": "cuchillo\n"
      },
      {
        "name": "peruano / peru",
        "stdin": "peruano peru",
        "expectedOutput": "peru\n"
      }
    ]
  },
  {
    "id": "aer_123",
    "lessonId": "oie_05_char_string",
    "source": "AceptaElReto #123",
    "title": "Conjugar verbos",
    "statement": "Lee un verbo regular en infinitivo (acabado en ar/er/ir) y un tiempo (A=Presente, P=Pretérito, F=Futuro). Muestra las 6 personas (yo, tu, el, nosotros, vosotros, ellos) sin tildes y respetando mayúsculas.",
    "hint": "Separa raiz = v.substr(0, v.size()-2) y term = v.substr(v.size()-2, 2). Para futuro (F) se usan las terminaciones sobre el infinitivo completo.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string verbo;\n    char tiempo;\n    cin >> verbo >> tiempo;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string verbo;\n    char tiempo;\n    cin >> verbo >> tiempo;\n    string raiz = verbo.substr(0, (int)verbo.size() - 2);\n    string term = verbo.substr((int)verbo.size() - 2, 2);\n    vector<string> p = {\"yo\", \"tu\", \"el\", \"nosotros\", \"vosotros\", \"ellos\"};\n    vector<string> s;\n    if (tiempo == 'A') {\n        if (term == \"ar\") s = {\"o\", \"as\", \"a\", \"amos\", \"ais\", \"an\"};\n        else if (term == \"er\") s = {\"o\", \"es\", \"e\", \"emos\", \"eis\", \"en\"};\n        else s = {\"o\", \"es\", \"e\", \"imos\", \"is\", \"en\"};\n    } else if (tiempo == 'P') {\n        if (term == \"ar\") s = {\"e\", \"aste\", \"o\", \"amos\", \"asteis\", \"aron\"};\n        else s = {\"i\", \"iste\", \"io\", \"imos\", \"isteis\", \"ieron\"};\n    } else {\n        raiz = verbo;\n        s = {\"e\", \"as\", \"a\", \"emos\", \"eis\", \"an\"};\n    }\n    for (int i = 0; i < 6; i++) {\n        cout << p[i] << \" \" << raiz << s[i] << endl;\n    }\n    return 0;\n}",
    "cases": [
      {
        "name": "saltar P",
        "stdin": "saltar P",
        "expectedOutput": "yo salte\ntu saltaste\nel salto\nnosotros saltamos\nvosotros saltasteis\nellos saltaron\n"
      },
      {
        "name": "Comer A",
        "stdin": "Comer A",
        "expectedOutput": "yo Como\ntu Comes\nel Come\nnosotros Comemos\nvosotros Comeis\nellos Comen\n"
      },
      {
        "name": "viVir F",
        "stdin": "viVir F",
        "expectedOutput": "yo viVire\ntu viViras\nel viVira\nnosotros viViremos\nvosotros viVireis\nellos viViran\n"
      }
    ]
  },
  {
    "id": "aer_252",
    "lessonId": "oie_05_char_string",
    "source": "AceptaElReto #252",
    "title": "¿Acaso hubo búhos acá?",
    "statement": "Lee una línea con una frase (sin tildes ni puntuación). Imprime \"SI\" si es palíndroma al ignorar espacios y mayúsculas, o \"NO\" en caso contrario.",
    "hint": "Lee toda la línea con getline(cin, frase), crea una cadena limpia solo con letras en minúscula y comprueba si limpia[i] == limpia[n - 1 - i].",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string frase;\n    getline(cin, frase);\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string frase;\n    getline(cin, frase);\n    string limpia = \"\";\n    for (int i = 0; i < (int)frase.size(); i++) {\n        if (frase[i] != ' ') limpia.push_back(tolower(frase[i]));\n    }\n    bool ok = true;\n    int n = (int)limpia.size();\n    for (int i = 0; i < n / 2; i++) {\n        if (limpia[i] != limpia[n - 1 - i]) ok = false;\n    }\n    cout << (ok ? \"SI\" : \"NO\") << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "Palíndromo",
        "stdin": "Acaso hubo buhos aca",
        "expectedOutput": "SI\n"
      },
      {
        "name": "No palíndromo",
        "stdin": "Querido muerto esta tarde llegamos",
        "expectedOutput": "NO\n"
      },
      {
        "name": "Una palabra",
        "stdin": "Reconocer",
        "expectedOutput": "SI\n"
      }
    ]
  },
  {
    "id": "aer_401",
    "lessonId": "oie_05_char_string",
    "source": "AceptaElReto #401",
    "title": "Trifelios",
    "isStar": true,
    "statement": "Lee dos palabras. Di \"SI\" si forman un trifelio (una es una rotación cíclica no trivial de la otra, ignorando mayúsculas y tratando 'b' y 'v' como iguales) o \"NO\" si no (o si son iguales).",
    "hint": "Normaliza ambas palabras a minúsculas cambiando 'v' por 'b'. Si tienen distinto tamaño o son iguales -> NO. Si no, prueba cada corte k = 1..n-1: a.substr(k) + a.substr(0, k) == b.",
    "starterCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    string a, b;\n    cin >> a >> b;\n    // Tu código aquí\n    return 0;\n}",
    "solutionCode": "#include <bits/stdc++.h>\nusing namespace std;\n\nstring normalizar(string s) {\n    for (int i = 0; i < (int)s.size(); i++) {\n        s[i] = tolower(s[i]);\n        if (s[i] == 'v') s[i] = 'b';\n    }\n    return s;\n}\n\nint main() {\n    string a, b;\n    cin >> a >> b;\n    a = normalizar(a);\n    b = normalizar(b);\n    bool ok = false;\n    if (a.size() == b.size() && a != b) {\n        int n = (int)a.size();\n        for (int k = 1; k < n; k++) {\n            string rot = a.substr(k, n - k) + a.substr(0, k);\n            if (rot == b) ok = true;\n        }\n    }\n    cout << (ok ? \"SI\" : \"NO\") << endl;\n    return 0;\n}",
    "cases": [
      {
        "name": "monja / jamon",
        "stdin": "monja jamon",
        "expectedOutput": "SI\n"
      },
      {
        "name": "Paco / copa",
        "stdin": "Paco copa",
        "expectedOutput": "SI\n"
      },
      {
        "name": "carro / roca",
        "stdin": "carro roca",
        "expectedOutput": "NO\n"
      },
      {
        "name": "lavese / Besela",
        "stdin": "lavese Besela",
        "expectedOutput": "SI\n"
      },
      {
        "name": "vota / bota",
        "stdin": "vota bota",
        "expectedOutput": "NO\n"
      }
    ]
  }
];
