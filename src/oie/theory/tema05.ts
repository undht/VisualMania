import type { OieChapterTheory } from './types';

export const TEMA_05_THEORY: OieChapterTheory = {
  lessonId: 'oie_05_char_string',
  intro:
    'Hasta ahora hemos trabajado sobre todo con números. Con char y string puedes guardar letras sueltas, palabras y líneas enteras de texto, recorrerlas carácter a carácter y operar con sus códigos ASCII.',
  sections: [
    {
      id: 'char-ascii',
      title: '1. El tipo char y el código ASCII',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Una variable de tipo char almacena un único carácter: una letra, un dígito o un símbolo del teclado. Los literales de tipo char se escriben siempre entre comillas simples, como \'a\', \'Z\', \'3\' o \'.\'.',
        },
        {
          kind: 'paragraph',
          text: 'Internamente, el ordenador guarda cada carácter como un número entero según el estándar ASCII. En esa tabla, los dígitos \'0\'..\'9\', las mayúsculas \'A\'..\'Z\' y las minúsculas \'a\'..\'z\' están en bloques consecutivos.',
        },
        {
          kind: 'table',
          headers: ['Rango de caracteres', 'Códigos ASCII', 'Operación útil'],
          rows: [
            ["'0' .. '9'", '48 .. 57', "c - '0' convierte el dígito char en entero (0..9)"],
            ["'A' .. 'Z'", '65 .. 90', "c - 'A' da la posición en el abecedario (0..25)"],
            ["'a' .. 'z'", '97 .. 122', "c - 'a' + 'A' pasa una minúscula a mayúscula"],
          ],
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: "No confundas '3' con 3 ni 'a' con 'A'",
          text: "El carácter '3' vale 51 en ASCII y no sirve para hacer sumas matemáticas hasta que restas '0'. Además, 'a' (97) y 'A' (65) son valores distintos: entre mayúscula y minúscula hay una distancia de 32.",
        },
        {
          kind: 'code',
          title: 'Mayúsculas, minúsculas y dígito numérico',
          stdin: 'g 7',
          code: `#include <iostream>
using namespace std;

int main() {
    char letra, digito;
    cin >> letra >> digito;

    if (letra >= 'a' && letra <= 'z') {
        char mayus = letra - 'a' + 'A';
        cout << "Mayuscula: " << mayus << endl;
    } else if (letra >= 'A' && letra <= 'Z') {
        char minus = letra - 'A' + 'a';
        cout << "Minuscula: " << minus << endl;
    }

    int valor = digito - '0';
    cout << "Doble del digito: " << valor * 2 << endl;
    return 0;
}`,
        },
      ],
    },
    {
      id: 'string-indices',
      title: '2. El tipo string, índices desde 0 y .substr()',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Un string es una secuencia ordenada de caracteres escrita entre comillas dobles, por ejemplo "programa". Conviene incluir #include <string> arriba junto a #include <iostream>.',
        },
        {
          kind: 'paragraph',
          text: 'Cada posición se numera empezando por 0. Si palabra = "programa", tiene longitud palabra.size() == 8 y sus índices válidos van de 0 a 7:',
        },
        {
          kind: 'table',
          headers: ['Índice', '0', '1', '2', '3', '4', '5', '6', '7'],
          rows: [['Carácter', 'p', 'r', 'o', 'g', 'r', 'a', 'm', 'a']],
        },
        {
          kind: 'list',
          items: [
            's[i] permite leer o modificar el carácter en la posición i (nunca accedas a s[s.size()] porque está fuera de rango).',
            's.size() devuelve cuántos caracteres tiene s (incluidos los espacios).',
            'Puedes unir strings y chars con +: string nueva = "pro" + string(1, \'g\') + "rama"; o s += \'!\';.',
            's.substr(inicio, longitud) extrae una subcadena de longitud caracteres empezando en inicio.',
          ],
        },
        {
          kind: 'code',
          title: 'Recorrer un string y usar .substr()',
          stdin: 'programa',
          code: `#include <iostream>
#include <string>
using namespace std;

int main() {
    string s;
    cin >> s;

    int vocales = 0;
    for (int i = 0; i < (int)s.size(); i++) {
        char c = s[i];
        if (c == 'a' || c == 'e' || c == 'i' || c == 'o' || c == 'u') {
            vocales++;
        }
    }

    string prefijo = s.substr(0, 3);
    string saludo = "[" + prefijo + "]";
    cout << "Longitud: " << s.size() << endl;
    cout << "Vocales: " << vocales << endl;
    cout << "Prefijo: " << saludo << endl;
    return 0;
}`,
        },
      ],
    },
    {
      id: 'cin-vs-getline',
      title: '3. cin >> s frente a getline(cin, s)',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Cuando lees texto con cin >> s, C++ se detiene en el primer espacio o salto de línea: solo lee una palabra. Si la entrada contiene frases con espacios, necesitas getline(cin, s), que lee toda la línea hasta el salto de línea.',
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: 'Ojo con cin.ignore() después de cin >> n',
          text: 'Si lees primero un número con cin >> n, el salto de línea que hay justo después queda pendiente en la entrada. El siguiente getline(cin, linea) leería una línea vacía si no limpias ese salto de línea antes con cin.ignore().',
        },
        {
          kind: 'code',
          title: 'Leer n líneas completas con espacios',
          stdin: '2\nAldonza Lorenzo\nDon Quijote',
          code: `#include <iostream>
#include <string>
using namespace std;

int main() {
    int n;
    cin >> n;
    cin.ignore();

    for (int i = 0; i < n; i++) {
        string linea;
        getline(cin, linea);
        cout << i + 1 << ": " << linea << " (" << linea.size() << ")" << endl;
    }
    return 0;
}`,
        },
      ],
    },
  ],
};
