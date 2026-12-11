import type { OieChapterTheory } from './types';

export const TEMA_12_THEORY: OieChapterTheory = {
  lessonId: 'oie_12_set_pair',
  intro:
    'En este tema incorporas dos tipos muy frecuentes en problemas de olimpiada: set para mantener elementos ordenados sin duplicados, y pair para agrupar dos valores relacionados en una sola variable.',
  sections: [
    {
      id: 'que-es-set',
      title: '1. Qué es un set y sus operaciones principales',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Un set (conjunto) guarda elementos del mismo tipo ordenados de menor a mayor y elimina automáticamente cualquier repetición. Para usarlo, incluye #include <set>.',
        },
        {
          kind: 'table',
          headers: ['Operación', 'Efecto'],
          rows: [
            ['s.insert(x)', 'Añade x al conjunto (si ya estaba, no hace nada).'],
            ['s.erase(x)', 'Elimina x del conjunto si existe.'],
            ['s.count(x)', 'Devuelve 1 si x está en el conjunto o 0 si no está.'],
            ['s.size() / s.empty()', 'Devuelve cuántos elementos distintos hay o si está vacío.'],
            ['for (auto x : s)', 'Recorre todos los elementos en orden creciente.'],
          ],
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: 'Un set no tiene índices posicionales',
          text: 'No puedes escribir s[0] ni s[i]. Para recorrer sus elementos usa siempre for (auto x : s).',
        },
        {
          kind: 'code',
          title: 'Contar nombres distintos y consultar si un nombre existe',
          stdin: '5\nJorge Ana Miguel Jorge Silvia\nAna',
          code: `#include <iostream>
#include <set>
#include <string>
using namespace std;

int main() {
    int n;
    cin >> n;
    set<string> nombres;
    for (int i = 0; i < n; i++) {
        string s;
        cin >> s;
        nombres.insert(s);
    }

    cout << "Distintos: " << nombres.size() << endl;
    for (auto nombre : nombres) {
        cout << nombre << endl;
    }

    string consulta;
    cin >> consulta;
    if (nombres.count(consulta)) {
        cout << consulta << " ya estaba en la lista" << endl;
    } else {
        cout << consulta << " no estaba en la lista" << endl;
    }
    return 0;
}`,
        },
      ],
    },
    {
      id: 'set-vs-vector',
      title: '2. Cuándo usar set en lugar de vector',
      blocks: [
        {
          kind: 'list',
          items: [
            'Usa vector cuando necesites acceder por posición (v[i]), conservar duplicados o mantener el orden de llegada.',
            'Usa set cuando necesites evitar duplicados, consultar rápidamente si algo ya apareció (count) y mantener los datos ordenados mientras insertas o borras.',
          ],
        },
      ],
    },
    {
      id: 'que-es-pair',
      title: '3. Qué es un pair<T1, T2> y orden lexicográfico',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Un pair guarda dos valores unidos (pueden ser de distinto tipo) dentro de una única variable. Se declara con #include <utility> y se accede a sus partes con .first y .second. Puedes crearlo con make_pair(a, b) o {a, b}.',
        },
        {
          kind: 'paragraph',
          text: 'Además, los pair se comparan en orden lexicográfico: primero comparan .first y, si son iguales, desempatan con .second. Gracias a eso funcionan directamente dentro de sort() y de set<pair<...>>.',
        },
        {
          kind: 'code',
          title: 'Viviendas únicas con set<pair<int, char>>',
          stdin: '4\n2 B\n1 A\n2 B\n1 C',
          code: `#include <iostream>
#include <set>
#include <utility>
using namespace std;

int main() {
    int n;
    cin >> n;
    set<pair<int, char>> viviendas;
    for (int i = 0; i < n; i++) {
        int piso;
        char puerta;
        cin >> piso >> puerta;
        viviendas.insert(make_pair(piso, puerta));
    }

    cout << "Viviendas distintas: " << viviendas.size() << endl;
    for (auto v : viviendas) {
        cout << v.first << v.second << endl;
    }
    return 0;
}`,
          caption:
            'El set elimina la pareja repetida (2, B) y ordena primero por piso (.first) y luego por letra (.second).',
        },
      ],
    },
  ],
};
