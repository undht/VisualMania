import type { OieChapterTheory } from './types';

export const TEMA_09_THEORY: OieChapterTheory = {
  lessonId: 'oie_09_ordenacion',
  intro:
    'Ordenar un vector es una de las herramientas más rentables en programación competitiva. En cuanto los datos están ordenados, problemas que parecían exigir comparaciones de todos contra todos se resuelven en una sola pasada.',
  sections: [
    {
      id: 'por-que-ordenar',
      title: '1. Por qué ordenar simplifica problemas',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Sin ordenar, buscar si hay elementos repetidos o encontrar los dos números más cercanos te obliga a comparar cada elemento con todos los demás. Cuando ordenas el vector primero, los elementos iguales o más próximos quedan pegados uno al lado del otro.',
        },
        {
          kind: 'list',
          items: [
            'Mínimo y máximo al instante: tras ordenar de menor a mayor, el mínimo es v[0] y el máximo es v[v.size() - 1].',
            'Detectar duplicados: basta con comprobar si v[i] == v[i + 1] en un solo bucle.',
            'Diferencia mínima entre dos elementos: siempre se da entre dos elementos vecinos v[i + 1] - v[i].',
            'Formar parejas equilibradas: puedes emparejar el menor con el mayor usando dos punteros desde los extremos.',
          ],
        },
      ],
    },
    {
      id: 'uso-sort',
      title: '2. Ordenar con sort() de menor a mayor',
      blocks: [
        {
          kind: 'paragraph',
          text: 'C++ incluye la función sort() dentro de la librería <algorithm>. A diferencia de métodos lentos como la burbuja o selección (que hacen del orden de n^2 operaciones), sort() tarda del orden de n log(n), por lo que ordena 100.000 elementos en milisegundos.',
        },
        {
          kind: 'code',
          title: 'Ordenar un vector de enteros',
          stdin: '6\n8 3 12 1 9 3',
          code: `#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;

int main() {
    int n;
    cin >> n;
    vector<int> v(n);
    for (int i = 0; i < n; i++) {
        cin >> v[i];
    }

    sort(v.begin(), v.end());

    for (int i = 0; i < n; i++) {
        cout << v[i] << " ";
    }
    cout << endl;
    return 0;
}`,
          caption:
            'v.begin() señala el inicio del vector y v.end() el final. No olvides los paréntesis en ambos.',
        },
        {
          kind: 'callout',
          variant: 'info',
          title: 'Por qué sort() es tan rápido',
          text: 'Para n = 10.000, un algoritmo cuadrático (n^2) hace unos 100 millones de pasos, mientras que sort() (n log n) hace apenas unos 130.000.',
        },
      ],
    },
    {
      id: 'orden-personalizado',
      title: '3. Mayor a menor y comparadores propios',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Si quieres ordenar de mayor a menor puedes pasar greater<int>() como tercer argumento: sort(v.begin(), v.end(), greater<int>()). Cuando necesites una regla propia, escribe una función comparadora bool cmp(int a, int b) que devuelva true si a debe ir antes que b.',
        },
        {
          kind: 'code',
          title: 'Ordenar de mayor a menor con función comparadora',
          stdin: '5\n10 4 25 8 15',
          code: `#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;

bool cmp(int a, int b) {
    return a > b;
}

int main() {
    int n;
    cin >> n;
    vector<int> v(n);
    for (int i = 0; i < n; i++) {
        cin >> v[i];
    }

    sort(v.begin(), v.end(), cmp);

    for (int i = 0; i < n; i++) {
        cout << v[i] << " ";
    }
    cout << endl;
    return 0;
}`,
          caption:
            'La función cmp recibe dos elementos y devuelve true únicamente cuando el primero debe ir estrictamente antes que el segundo.',
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: 'Regla estricta en el comparador',
          text: 'Si a y b son iguales, cmp(a, b) debe devolver false (usa > o <, nunca >= ni <=). Si devuelves true cuando son iguales, sort() puede fallar.',
        },
      ],
    },
    {
      id: 'ordenar-pares',
      title: '4. Ordenar vector<pair<...>> con desempates',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Cuando ordenas un vector de pares, sort() compara primero por .first de menor a mayor y, si hay empate, desempata automáticamente por .second de menor a mayor. Si necesitas otro criterio (por ejemplo, mayor prioridad primero y en empate menor duración), usa un comparador o niega el primer campo.',
        },
        {
          kind: 'code',
          title: 'Ordenar tareas por prioridad (mayor) y duración (menor)',
          stdin: '4\n2 10\n5 8\n2 3\n5 4',
          code: `#include <iostream>
#include <vector>
#include <utility>
#include <algorithm>
using namespace std;

bool ordenar_tareas(pair<int, int> a, pair<int, int> b) {
    if (a.first != b.first) {
        return a.first > b.first;
    }
    return a.second < b.second;
}

int main() {
    int n;
    cin >> n;
    vector<pair<int, int>> tareas(n);
    for (int i = 0; i < n; i++) {
        cin >> tareas[i].first >> tareas[i].second;
    }

    sort(tareas.begin(), tareas.end(), ordenar_tareas);

    for (int i = 0; i < n; i++) {
        cout << tareas[i].first << " " << tareas[i].second << endl;
    }
    return 0;
}`,
        },
      ],
    },
  ],
};
