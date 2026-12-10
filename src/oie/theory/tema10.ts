import type { OieChapterTheory } from './types';

export const TEMA_10_THEORY: OieChapterTheory = {
  lessonId: 'oie_10_recursividad',
  intro:
    'Una función recursiva es una función que se llama a sí misma para resolver una versión más pequeña del mismo problema. Todo algoritmo recursivo se apoya en dos piezas obligatorias: un caso base para detenerse y una llamada recursiva que avance hacia él.',
  sections: [
    {
      id: 'dos-piezas',
      title: '1. Las dos piezas obligatorias',
      blocks: [
        {
          kind: 'list',
          ordered: true,
          items: [
            'Caso base (condición de parada): el caso más simple donde la respuesta se conoce directamente sin volver a llamar a la función.',
            'Llamada recursiva: la función se invoca a sí misma cambiando los parámetros para acercarse al caso base.',
          ],
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: 'Error típico: recursión infinita (stack overflow)',
          text: 'Cada llamada a una función ocupa espacio en la pila de llamadas (stack). Si olvidas el caso base o llamas con los mismos valores sin avanzar, la memoria se agota y el programa falla con stack overflow.',
        },
      ],
    },
    {
      id: 'pila-llamadas',
      title: '2. Cómo funciona la pila de llamadas',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Cuando una función se llama a sí misma, la llamada actual queda en pausa hasta que termine la nueva llamada. Por eso, si escribes cout antes de la llamada recursiva, imprime al bajar; si lo escribes después, imprime al volver desde el caso base.',
        },
        {
          kind: 'table',
          headers: ['Orden', 'Llamada activa', 'Qué ocurre al ejecutar'],
          rows: [
            ['1', 'fibo(1, 1)', 'num3 = 2, imprime 2, llama a fibo(1, 2)'],
            ['2', 'fibo(1, 2)', 'num3 = 3, imprime 3, llama a fibo(2, 3)'],
            ['3', 'fibo(2, 3)', 'num3 = 5, imprime 5, llama a fibo(3, 5)'],
            ['4', 'fibo(3, 5)', 'num3 = 8, imprime 8, llama a fibo(5, 8)'],
            ['5', 'fibo(5, 8)', 'num3 = 13, supera 10 y ejecuta return (fin)'],
          ],
        },
        {
          kind: 'code',
          title: 'Ejemplo de los apuntes: sucesión de Fibonacci',
          stdin: '',
          code: `#include <iostream>
using namespace std;

void fibo(int num1, int num2) {
    int num3 = num1 + num2;
    if (num3 > 15) {
        return;
    }
    cout << num3 << " ";
    fibo(num2, num3);
}

int main() {
    int inicio1 = 1;
    int inicio2 = 1;
    cout << inicio1 << " " << inicio2 << " ";
    fibo(inicio1, inicio2);
    cout << endl;
    return 0;
}`,
          caption:
            'El caso base (num3 > 15) detiene las llamadas; cada paso avanza pasando (num2, num3).',
        },
      ],
    },
    {
      id: 'euclides',
      title: '3. Algoritmo de Euclides (mcd)',
      blocks: [
        {
          kind: 'paragraph',
          text: 'El máximo común divisor de a y b cumple que mcd(a, b) = mcd(b, a % b), y cuando b llega a 0 la respuesta es directamente a. Es un ejemplo clásico donde la versión recursiva ocupa apenas cuatro líneas.',
        },
        {
          kind: 'code',
          title: 'Máximo común divisor con Euclides',
          stdin: '48 34',
          code: `#include <iostream>
using namespace std;

int mcd(int a, int b) {
    if (b == 0) {
        return a;
    }
    return mcd(b, a % b);
}

int main() {
    int a, b;
    cin >> a >> b;
    cout << mcd(a, b) << endl;
    return 0;
}`,
        },
      ],
    },
    {
      id: 'generar-cadenas',
      title: '4. Generar combinaciones recursivamente',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Donde la recursividad brilla frente a un bucle simple es al explorar decisiones que se ramifican. Para generar todas las palabras de longitud n con las letras a y b, en cada paso decides añadir una a o una b hasta alcanzar la longitud deseada.',
        },
        {
          kind: 'code',
          title: 'Todas las palabras de longitud n con a y b',
          stdin: '3',
          code: `#include <iostream>
#include <string>
using namespace std;

void generar(int n, string actual) {
    if ((int)actual.size() == n) {
        cout << actual << endl;
        return;
    }
    generar(n, actual + "a");
    generar(n, actual + "b");
}

int main() {
    int n;
    cin >> n;
    generar(n, "");
    return 0;
}`,
          caption:
            'Cada llamada abre dos ramas: primero completa todas las palabras que empiezan por a y luego las que empiezan por b.',
        },
      ],
    },
  ],
};
