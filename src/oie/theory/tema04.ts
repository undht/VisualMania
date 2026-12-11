import type { OieChapterTheory } from './types';

export const TEMA_04_THEORY: OieChapterTheory = {
  lessonId: 'oie_04_anidados',
  intro:
    'Un bucle anidado es simplemente un bucle dentro de otro. Por cada vuelta completa del bucle exterior, el bucle interior se ejecuta de principio a fin. Es la base para recorrer filas y columnas o dibujar figuras.',
  sections: [
    {
      id: 'como-funciona',
      title: '1. Cómo funciona un bucle dentro de otro',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Imagina que quieres imprimir las tablas de multiplicar del 1 al 3. El bucle exterior controla qué tabla estás escribiendo (j = 1, 2, 3) y el bucle interior recorre los multiplicadores (i = 1, 2, 3) para esa tabla.',
        },
        {
          kind: 'code',
          title: 'Tablas del 1 al 3',
          code: `#include <iostream>
using namespace std;

int main() {
    for (int j = 1; j <= 3; j++) {
        for (int i = 1; i <= 3; i++) {
            cout << j << " x " << i << " = " << j * i << endl;
        }
    }
    return 0;
}`,
        },
        {
          kind: 'table',
          headers: ['Instrucción ejecutada', 'j', 'i', 'Pantalla'],
          rows: [
            ['for (int j = 1; j <= 3; j++)', '1', '-', ''],
            ['for (int i = 1; i <= 3; i++)', '1', '1', ''],
            ['cout << j << " x " << i ...', '1', '1', '1 x 1 = 1'],
            ['for (int i = 1; i <= 3; i++)', '1', '2', ''],
            ['cout << j << " x " << i ...', '1', '2', '1 x 2 = 2'],
            ['for (int i = 1; i <= 3; i++)', '1', '3', ''],
            ['cout << j << " x " << i ...', '1', '3', '1 x 3 = 3'],
            ['for (int j = 1; j <= 3; j++)', '2', '(terminó)', ''],
            ['for (int i = 1; i <= 3; i++)', '2', '1', ''],
            ['cout << j << " x " << i ...', '2', '1', '2 x 1 = 2'],
          ],
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: 'Usa nombres distintos en cada bucle',
          text: 'No reutilices la misma variable i en el bucle exterior y en el interior. Usa pares claros como j / i o f / c (fila / columna).',
        },
      ],
    },
    {
      id: 'figuras',
      title: '2. Dibujar figuras por filas y columnas',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Para imprimir un rectángulo, un triángulo o un tablero, el bucle exterior recorre las filas (f) y el interior imprime los caracteres de esa fila sin endl. Al terminar el bucle interior, imprimes un único endl para pasar a la fila siguiente.',
        },
        {
          kind: 'code',
          title: 'Triángulo rectángulo de n filas',
          stdin: '4',
          code: `#include <iostream>
using namespace std;

int main() {
    int n;
    cin >> n;
    for (int f = 1; f <= n; f++) {
        for (int c = 1; c <= f; c++) {
            cout << "*";
        }
        cout << endl;
    }
    return 0;
}`,
          caption:
            'El límite del bucle interior depende de la fila actual f: en la fila 1 imprime 1 asterisco, en la 2 imprime 2, etc.',
        },
      ],
    },
    {
      id: 'matrices-al-vuelo',
      title: '3. Leer matrices sin guardarlas en memoria',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Si un problema te da una tabla de n filas y m columnas y solo necesitas comprobar una propiedad celda por celda (por ejemplo, si es matriz identidad o sumar sus valores), no hace falta guardarla en un vector 2D: basta con leer cada número dentro de dos bucles anidados.',
        },
        {
          kind: 'code',
          title: 'Comprobar matriz identidad al vuelo',
          stdin: '3\n1 0 0\n0 1 0\n0 0 1',
          code: `#include <iostream>
using namespace std;

int main() {
    int n;
    cin >> n;
    bool ok = true;
    for (int f = 0; f < n; f++) {
        for (int c = 0; c < n; c++) {
            int x;
            cin >> x;
            if ((f == c && x != 1) || (f != c && x != 0)) {
                ok = false;
            }
        }
    }
    cout << (ok ? "SI" : "NO") << endl;
    return 0;
}`,
        },
      ],
    },
  ],
};
