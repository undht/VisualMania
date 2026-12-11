import type { OieChapterTheory } from './types';

export const TEMA_03_THEORY: OieChapterTheory = {
  lessonId: 'oie_03_bucles',
  intro:
    'Un bucle repite un bloque de instrucciones varias veces. En C++ usarás for cuando sabes de antemano el recorrido y while cuando dependes de una condición o de una marca de fin.',
  sections: [
    {
      id: 'bucle-for',
      title: '1. El bucle for y su ciclo de 4 pasos',
      blocks: [
        {
          kind: 'paragraph',
          text: 'La cabecera for (inicio; condición; incremento) concentra todo el control del bucle en una línea. Funciona así:',
        },
        {
          kind: 'list',
          ordered: true,
          items: [
            'Inicio: se ejecuta una sola vez al entrar en el bucle (por ejemplo, int i = 1).',
            'Condición: se comprueba antes de cada vuelta. Si es falsa, el bucle termina.',
            'Cuerpo: se ejecutan las instrucciones entre las llaves { ... }.',
            'Incremento: se ejecuta al terminar el cuerpo (por ejemplo, i++ o i += 2) y se vuelve al paso 2.',
          ],
        },
        {
          kind: 'code',
          title: 'Sumar los números de 1 a n',
          stdin: '5',
          code: `#include <iostream>
using namespace std;

int main() {
    int n;
    cin >> n;
    int suma = 0;
    for (int i = 1; i <= n; i++) {
        suma += i;
    }
    cout << suma << endl;
    return 0;
}`,
          caption:
            'i++ equivale a i = i + 1; suma += i equivale a suma = suma + i.',
        },
      ],
    },
    {
      id: 'bucle-while',
      title: '2. El bucle while y la lectura con centinela',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Usa while (condición) cuando no sabes cuántas vueltas dará el programa. Un patrón muy común en la OIE es leer datos hasta encontrar un valor especial llamado centinela (por ejemplo, -1 o 0) que no debe procesarse.',
        },
        {
          kind: 'code',
          title: 'Lectura hasta centinela (0)',
          stdin: '4 7 2 9 0',
          code: `#include <iostream>
using namespace std;

int main() {
    int v, contador = 0, suma = 0;
    cin >> v;
    while (v != 0) {
        contador++;
        suma += v;
        cin >> v;
    }
    cout << contador << " " << suma << endl;
    return 0;
}`,
          caption:
            'Se lee el primer valor antes del while y el siguiente al final de cada vuelta.',
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: 'Peligro de bucle infinito',
          text: 'Si dentro de un while olvidas actualizar la variable de la condición (o olvidas el cin >> v del final), la condición seguirá siendo cierta siempre y el programa no terminará nunca.',
        },
      ],
    },
    {
      id: 'do-while-digitos',
      title: '3. do-while y extracción de dígitos',
      blocks: [
        {
          kind: 'paragraph',
          text: 'A diferencia de while, el bucle do { ... } while (condición); comprueba la condición al final, por lo que su cuerpo se ejecuta siempre al menos una vez. Es muy práctico al trabajar con dígitos de un número.',
        },
        {
          kind: 'paragraph',
          text: 'Para recorrer las cifras de un entero n desde la derecha: n % 10 te da el último dígito y n / 10 lo elimina.',
        },
        {
          kind: 'code',
          title: 'Contar los dígitos de n (incluso si n == 0)',
          stdin: '4096',
          code: `#include <iostream>
using namespace std;

int main() {
    int n;
    cin >> n;
    int digitos = 0;
    do {
        digitos++;
        n /= 10;
    } while (n > 0);
    cout << digitos << endl;
    return 0;
}`,
        },
        {
          kind: 'callout',
          variant: 'info',
          title: 'break y continue',
          text: 'break sale inmediatamente del bucle actual. continue salta el resto de la vuelta actual y pasa directamente a la comprobación (y al incremento en un for) de la siguiente.',
        },
      ],
    },
  ],
};
