import type { OieChapterTheory } from './types';

export const TEMA_13_THEORY: OieChapterTheory = {
  lessonId: 'oie_13_map',
  intro:
    'Un map (diccionario) almacena asociaciones clave -> valor manteniendo las claves únicas y ordenadas. Es la estructura ideal cuando quieres contar frecuencias de palabras o guardar puntuaciones asociadas a nombres sin conocer los índices de antemano.',
  sections: [
    {
      id: 'operaciones-map',
      title: '1. Declaración y operaciones básicas',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Incluye #include <map> e indica el tipo de la clave y el tipo del valor: por ejemplo map<string, int> notas;. Cada clave aparece como máximo una vez y se ordena de menor a mayor según la clave.',
        },
        {
          kind: 'table',
          headers: ['Operación', 'Significado'],
          rows: [
            ['M[clave] = valor;', 'Asigna o actualiza el valor asociado a esa clave.'],
            ['M[clave]++;', 'Suma 1 al valor actual (si no existía, empieza en 0 y pasa a 1).'],
            ['M.count(clave)', 'Devuelve 1 si la clave existe en el map, 0 si no.'],
            ['M.find(clave)', 'Devuelve un iterador a la clave (o M.end() si no existe).'],
            ['M.erase(clave)', 'Elimina la clave y su valor asociado.'],
            ['M.size()', 'Número de claves distintas guardadas en el map.'],
          ],
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: 'Trampa clásica: consultar M[clave] crea la clave',
          text: 'Si escribes if (M["Ana"] == 0) cuando "Ana" no estaba en el map, C++ inserta "Ana" automáticamente con valor 0. Para comprobar si una clave existe sin modificar el diccionario, usa siempre M.count(clave) o M.find(clave) != M.end().',
        },
      ],
    },
    {
      id: 'recorrido-map',
      title: '2. Recorrer un map y conteo de frecuencias',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Al recorrer un map con for (auto p : M), cada elemento p es un pair donde p.first es la clave y p.second es el valor. El bucle avanza siempre en orden creciente de claves (alfabético para string, numérico para int).',
        },
        {
          kind: 'code',
          title: 'Contar frecuencias de palabras con map',
          stdin: '6\nana luis ana eva luis ana\neva',
          code: `#include <iostream>
#include <map>
#include <string>
using namespace std;

int main() {
    int n;
    cin >> n;
    map<string, int> freq;
    for (int i = 0; i < n; i++) {
        string palabra;
        cin >> palabra;
        freq[palabra]++;
    }

    for (auto p : freq) {
        cout << p.first << ": " << p.second << endl;
    }

    string buscar;
    cin >> buscar;
    if (freq.count(buscar)) {
        cout << buscar << " aparece " << freq[buscar] << " vez/veces" << endl;
    } else {
        cout << buscar << " no aparece" << endl;
    }
    return 0;
}`,
        },
        {
          kind: 'code',
          title: 'Actualizar y borrar puntuaciones de alumnos',
          stdin: '',
          code: `#include <iostream>
#include <map>
#include <string>
using namespace std;

int main() {
    map<string, int> notas;
    notas["Marco"] = 9;
    notas["Felix"] = 10;
    notas["Jacobo"] = 4;

    notas.erase("Jacobo");
    notas["Marco"] = 10;

    cout << "Alumnos: " << notas.size() << endl;
    for (auto p : notas) {
        cout << p.first << " -> " << p.second << endl;
    }
    return 0;
}`,
        },
      ],
    },
  ],
};
