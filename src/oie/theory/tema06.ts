import type { OieChapterTheory } from './types';

export const TEMA_06_THEORY: OieChapterTheory = {
  lessonId: 'oie_06_vectores',
  intro:
    'Un vector permite guardar muchos valores del mismo tipo bajo un único nombre y acceder a cualquiera de ellos por su posición. Es imprescindible cuando necesitas recordar toda la secuencia para compararla, recorrerla al revés o consultar posiciones concretas.',
  sections: [
    {
      id: 'declaracion-vector',
      title: '1. Por qué usar vector y cómo declararlo',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Si un problema te da 1000 alturas o puntuaciones y luego te pide compararlas entre sí, no puedes crear 1000 variables sueltas. Con #include <vector> declaras una colección dinámica donde todos los elementos tienen el mismo tipo.',
        },
        {
          kind: 'table',
          headers: ['Declaración', 'Qué crea'],
          rows: [
            ['vector<int> v;', 'Vector vacío de tamaño 0 (para ir llenando con push_back).'],
            ['vector<int> v(n);', 'Vector de tamaño n con todas sus posiciones a 0.'],
            ['vector<int> v(n, -1);', 'Vector de tamaño n con todas sus posiciones iniciadas a -1.'],
            ['vector<int> v = {1, 4, 6};', 'Vector de tamaño 3 con los valores 1, 4 y 6.'],
          ],
        },
        {
          kind: 'callout',
          variant: 'info',
          title: 'No existe cin >> v',
          text: 'No se puede leer un vector entero de golpe con cin >> v. Debes leer sus elementos uno a uno dentro de un bucle for.',
        },
      ],
    },
    {
      id: 'indices-push-back',
      title: '2. Índices válidos, .size() y .push_back()',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Al igual que en string, las posiciones de un vector de tamaño n se numeran desde 0 hasta v.size() - 1. Acceder a v[n] o a un índice negativo es un error fuera de rango que puede provocar fallos impredecibles o Verdict Runtime Error.',
        },
        {
          kind: 'list',
          items: [
            'v.size() devuelve el número de elementos actuales del vector.',
            'v.push_back(x) añade x al final del vector y aumenta su tamaño en 1.',
            'v[v.size() - 1] accede al último elemento (siempre que el vector no esté vacío).',
          ],
        },
        {
          kind: 'code',
          title: 'Leer un vector de tamaño n y ampliarlo con push_back',
          stdin: '4\n12 7 25 9\n30',
          code: `#include <iostream>
#include <vector>
using namespace std;

int main() {
    int n;
    cin >> n;
    vector<int> v(n);
    for (int i = 0; i < n; i++) {
        cin >> v[i];
    }

    int extra;
    cin >> extra;
    v.push_back(extra);

    int maximo = v[0];
    for (int i = 1; i < (int)v.size(); i++) {
        if (v[i] > maximo) {
            maximo = v[i];
        }
    }
    cout << "Tamano final: " << v.size() << endl;
    cout << "Maximo: " << maximo << endl;
    return 0;
}`,
        },
      ],
    },
    {
      id: 'frecuencias-y-reverso',
      title: '3. Vectores de marcas/frecuencias y recorrido inverso',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Un truco muy habitual en olimpiadas es usar el propio valor leído como índice de otro vector. Por ejemplo, si tienes piezas numeradas de 1 a n, creas vector<int> visto(n + 1, 0) y marcas visto[x] = 1 al leer cada pieza; al final buscas qué posición sigue valiendo 0.',
        },
        {
          kind: 'callout',
          variant: 'tip',
          title: 'Cuidado al recorrer hacia atrás',
          text: 'Al escribir for (int i = (int)v.size() - 1; i >= 0; i--), conviene convertir v.size() a int. Como .size() devuelve un entero sin signo, si el vector estuviera vacío v.size() - 1 produciría desbordamiento.',
        },
        {
          kind: 'code',
          title: 'Encontrar la pieza perdida con vector de marcas',
          stdin: '6\n3 1 6 2 5',
          code: `#include <iostream>
#include <vector>
using namespace std;

int main() {
    int n;
    cin >> n;
    vector<int> visto(n + 1, 0);
    for (int i = 0; i < n - 1; i++) {
        int pieza;
        cin >> pieza;
        visto[pieza] = 1;
    }

    for (int i = 1; i <= n; i++) {
        if (visto[i] == 0) {
            cout << "Falta: " << i << endl;
        }
    }
    return 0;
}`,
        },
        {
          kind: 'code',
          title: 'Recorrido de derecha a izquierda (cumbres visibles desde el este)',
          stdin: '5\n3000 3500 3200 3400 3200',
          code: `#include <iostream>
#include <vector>
using namespace std;

int main() {
    int n;
    cin >> n;
    vector<int> h(n);
    for (int i = 0; i < n; i++) {
        cin >> h[i];
    }

    int maxEste = -1;
    int visibles = 0;
    for (int i = n - 1; i >= 0; i--) {
        if (h[i] > maxEste) {
            visibles++;
            maxEste = h[i];
        }
    }
    cout << visibles << endl;
    return 0;
}`,
        },
      ],
    },
  ],
};
