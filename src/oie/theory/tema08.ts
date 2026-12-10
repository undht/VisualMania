import type { OieChapterTheory } from './types';

export const TEMA_08_THEORY: OieChapterTheory = {
  lessonId: 'oie_08_funciones',
  intro:
    'Una función encapsula un bloque de instrucciones bajo un nombre para poder reutilizarlo y dividir un problema complejo en partes pequeñas, claras y fáciles de comprobar.',
  sections: [
    {
      id: 'cabecera-void-return',
      title: '1. Cabecera, funciones void y return',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Las funciones se declaran fuera de main(), justo encima de él (después de los #include y using namespace std;). Su cabecera indica qué tipo de dato devuelve, su nombre y los parámetros que recibe entre paréntesis.',
        },
        {
          kind: 'list',
          items: [
            'void nombre(...) se usa cuando la función realiza una tarea (por ejemplo imprimir o modificar un vector) y no devuelve ningún valor.',
            'Si la función calcula y responde un resultado (int, bool, string, etc.), debe terminar devolviendo ese tipo con return valor;.',
            'En cuanto se ejecuta return, la función termina de inmediato y vuelve al punto desde donde fue llamada.',
          ],
        },
      ],
    },
    {
      id: 'ambito-variables',
      title: '2. Ámbito local de variables (ejemplo clásico)',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Las variables declaradas dentro de una función son locales a ella: main() no puede ver las variables de otra función, ni otra función puede ver las de main(). Aunque dos variables se llamen x, son cajas distintas en memoria.',
        },
        {
          kind: 'paragraph',
          text: 'Fíjate en el ejemplo clásico de los apuntes: func1() crea su propia x local, func2(int x) recibe una copia y la modifica sin afectar a main(), y func3() devuelve un nuevo valor que main() sí recoge con x = func3();.',
        },
        {
          kind: 'code',
          title: 'Por qué x en main() solo cambia con return',
          stdin: '',
          code: `#include <iostream>
using namespace std;

void func1() {
    int x = 1;
}

void func2(int x) {
    x = 2;
}

int func3() {
    return 3;
}

int main() {
    int x = 0;
    func1();
    cout << "Tras func1: " << x << endl;
    func2(x);
    cout << "Tras func2: " << x << endl;
    x = func3();
    cout << "Tras func3: " << x << endl;
    return 0;
}`,
        },
      ],
    },
    {
      id: 'valor-vs-referencia',
      title: '3. Paso por valor frente a paso por referencia (&)',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Por defecto, C++ pasa los parámetros por valor: hace una copia. Si quieres que la función modifique la variable original de quien llama, debes poner un & delante del nombre del parámetro (por ejemplo void dobla(int &n)).',
        },
        {
          kind: 'callout',
          variant: 'tip',
          title: 'Pasa los vectores siempre con & (y const si no los modificas)',
          text: 'Copiar un vector grande en cada llamada a una función es lento. Si pones vector<int> &v la función trabaja sobre el vector original sin copiarlo; si además solo vas a leerlo, añade const (const vector<int> &v) para protegerlo de cambios accidentales.',
        },
        {
          kind: 'code',
          title: 'Modificar un vector con & y leerlo con const &',
          stdin: '4\n3 -2 5 -1',
          code: `#include <iostream>
#include <vector>
using namespace std;

void limpiar_negativos(vector<int> &v) {
    for (int i = 0; i < (int)v.size(); i++) {
        if (v[i] < 0) {
            v[i] = 0;
        }
    }
}

int suma_total(const vector<int> &v) {
    int total = 0;
    for (int i = 0; i < (int)v.size(); i++) {
        total += v[i];
    }
    return total;
}

int main() {
    int n;
    cin >> n;
    vector<int> datos(n);
    for (int i = 0; i < n; i++) {
        cin >> datos[i];
    }

    limpiar_negativos(datos);
    cout << "Suma limpia: " << suma_total(datos) << endl;
    return 0;
}`,
        },
      ],
    },
    {
      id: 'resumen-tipos-8',
      title: '4. Tabla completa de tipos de variable y calificadores',
      blocks: [
        {
          kind: 'table',
          headers: ['Tipo / Palabra clave', 'Significado'],
          rows: [
            ['int', 'Entero estándar (descarta decimales).'],
            ['long long', 'Entero de 64 bits para valores grandes.'],
            ['double', 'Número con parte decimal.'],
            ['bool', 'Valor lógico true o false.'],
            ['char', "Un único carácter entre comillas simples ('a')."],
            ['string', 'Texto entre comillas dobles ("hola").'],
            ['vector', 'Lista indexada de elementos del mismo tipo.'],
            ['void', 'Indica que una función no devuelve ningún valor.'],
            ['const', 'Indica que la variable o parámetro no se puede modificar.'],
          ],
        },
      ],
    },
  ],
};
