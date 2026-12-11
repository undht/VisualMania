import type { OieChapterTheory } from './types';

export const TEMA_11_THEORY: OieChapterTheory = {
  lessonId: 'oie_11_busqueda_binaria',
  intro:
    'Si buscas un número en un vector de un millón de elementos mirando uno por uno (búsqueda lineal), puedes tardar un millón de pasos. Si el vector está ordenado, la búsqueda binaria descarta la mitad en cada pregunta y lo encuentra en apenas 20 pasos.',
  sections: [
    {
      id: 'lineal-vs-binaria',
      title: '1. Búsqueda lineal frente a búsqueda binaria',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Piensa en el juego de adivinar un número entre 1 y 100 cuando te responden "más" o "menos". Si preguntas siempre por el punto medio (50), con una sola respuesta descartas 50 números de golpe. Luego preguntas por 25 o 75, y así sucesivamente.',
        },
        {
          kind: 'table',
          headers: ['Paso', 'Rango [lo..hi]', 'mid', 'Comparación con objetivo = 23'],
          rows: [
            ['1', '[0..7]', '3', 'v[3] = 12 < 23 -> descartamos izquierda (lo = 4)'],
            ['2', '[4..7]', '5', 'v[5] = 19 < 23 -> descartamos izquierda (lo = 6)'],
            ['3', '[6..7]', '6', 'v[6] = 23 == 23 -> encontrado en índice 6'],
          ],
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: 'Requisito imprescindible: orden o monotonía',
          text: 'La búsqueda binaria solo funciona si los datos están ordenados (o si cumplen una propiedad monótona: todos los falsos a un lado y todos los verdaderos al otro).',
        },
      ],
    },
    {
      id: 'iterativa-recursiva',
      title: '2. Implementación iterativa y recursiva',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Para calcular el punto medio usa mid = lo + (hi - lo) / 2 en lugar de (lo + hi) / 2, así evitas desbordar int si lo y hi son muy grandes. Al descartar mid, actualiza lo = mid + 1 o hi = mid - 1 para no quedarte atrapado en un bucle infinito.',
        },
        {
          kind: 'code',
          title: 'Búsqueda binaria iterativa y recursiva',
          stdin: '8 23\n2 5 8 12 14 19 23 30',
          code: `#include <iostream>
#include <vector>
using namespace std;

int buscar_iter(const vector<int> &v, int objetivo) {
    int lo = 0;
    int hi = (int)v.size() - 1;
    while (lo <= hi) {
        int mid = lo + (hi - lo) / 2;
        if (v[mid] == objetivo) return mid;
        if (v[mid] < objetivo) lo = mid + 1;
        else hi = mid - 1;
    }
    return -1;
}

int buscar_rec(const vector<int> &v, int lo, int hi, int objetivo) {
    if (lo > hi) return -1;
    int mid = lo + (hi - lo) / 2;
    if (v[mid] == objetivo) return mid;
    if (v[mid] < objetivo) return buscar_rec(v, mid + 1, hi, objetivo);
    return buscar_rec(v, lo, mid - 1, objetivo);
}

int main() {
    int n, objetivo;
    cin >> n >> objetivo;
    vector<int> v(n);
    for (int i = 0; i < n; i++) {
        cin >> v[i];
    }
    cout << "Iterativa: " << buscar_iter(v, objetivo) << endl;
    cout << "Recursiva: " << buscar_rec(v, 0, n - 1, objetivo) << endl;
    return 0;
}`,
        },
      ],
    },
    {
      id: 'sobre-respuesta',
      title: '3. Búsqueda binaria sobre la respuesta',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Muchas veces no buscas un número dentro de un vector, sino la respuesta óptima de un problema (por ejemplo, el menor límite de tiempo o peso que permite completar un viaje). Si para cualquier valor x >= respuesta es posible y para x < respuesta es imposible, puedes hacer búsqueda binaria sobre [lo..hi].',
        },
        {
          kind: 'code',
          title: 'Menor capacidad diaria para repartir paquetes en D días',
          stdin: '5 2\n3 2 2 4 1',
          code: `#include <iostream>
#include <vector>
using namespace std;

bool cabe(const vector<int> &pesos, int dias_max, int cap) {
    int dias = 1, actual = 0;
    for (int i = 0; i < (int)pesos.size(); i++) {
        if (actual + pesos[i] > cap) {
            dias++;
            actual = pesos[i];
        } else {
            actual += pesos[i];
        }
    }
    return dias <= dias_max;
}

int main() {
    int n, d;
    cin >> n >> d;
    vector<int> pesos(n);
    int lo = 0, hi = 0;
    for (int i = 0; i < n; i++) {
        cin >> pesos[i];
        if (pesos[i] > lo) lo = pesos[i];
        hi += pesos[i];
    }

    while (lo < hi) {
        int mid = lo + (hi - lo) / 2;
        if (cabe(pesos, d, mid)) hi = mid;
        else lo = mid + 1;
    }

    cout << lo << endl;
    return 0;
}`,
          caption:
            'Cuando cabe(mid) es cierto, mid sigue siendo candidato válido (hi = mid); cuando falla, lo descartamos (lo = mid + 1).',
        },
      ],
    },
    {
      id: 'interactivos',
      title: '4. Problemas interactivos y vaciado de búfer (endl / flush)',
      blocks: [
        {
          kind: 'paragraph',
          text: 'En un problema interactivo tu programa dialoga en tiempo real con el juez: envías una pregunta con cout y lees su respuesta con cin. Por rendimiento, C++ acumula el texto de cout en un búfer interno antes de mostrarlo; si no vacías ese búfer, el juez nunca recibirá tu pregunta y ambos programas se quedarán bloqueados esperando.',
        },
        {
          kind: 'list',
          items: [
            'endl escribe un salto de línea y además vacía el búfer inmediatamente.',
            'cout.flush() (o cout << flush) vacía el búfer sin añadir salto de línea.',
            'Si usas salto de línea normal ("\\n") en un problema interactivo sin flush, el programa dará Time Limit Exceeded aunque tu algoritmo sea rápido.',
          ],
        },
        {
          kind: 'code',
          title: 'Protocolo típico de diálogo con el juez',
          stdin: '> < =',
          code: `#include <iostream>
using namespace std;

int main() {
    int lo = 1, hi = 100;
    while (lo <= hi) {
        int mid = lo + (hi - lo) / 2;
        cout << "? " << mid << endl;
        char resp;
        if (!(cin >> resp)) break;
        if (resp == '=') {
            cout << "! " << mid << endl;
            break;
        } else if (resp == '>') {
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return 0;
}`,
          caption:
            'En la pestaña Entrada puedes cambiar al modo Interactiva para responder paso a paso o usar el ejercicio interactivo del juez en Practicar.',
        },
      ],
    },
  ],
};
