import type { OieChapterTheory } from './types';

export const TEMA_02_THEORY: OieChapterTheory = {
  lessonId: 'oie_02_condicionales',
  intro:
    'Hasta ahora tus programas ejecutaban todas las líneas en orden. Con el tipo bool y las estructuras if / else puedes hacer que el programa tome decisiones según los datos de entrada.',
  sections: [
    {
      id: 'bool-relacionales',
      title: '1. Tipo bool y operadores de comparación',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Una variable de tipo bool solo puede valer true (verdadero, se imprime como 1) o false (falso, se imprime como 0). Las comparaciones producen siempre un valor booleano.',
        },
        {
          kind: 'table',
          headers: ['Operador', 'Significado', 'Ejemplo'],
          rows: [
            ['==', 'Igual a', '5 == 5 -> true'],
            ['!=', 'Distinto de', '5 != 3 -> true'],
            ['<', 'Menor que', '2 < 2 -> false'],
            ['<=', 'Menor o igual que', '2 <= 2 -> true'],
            ['>', 'Mayor que', '4 > 1 -> true'],
            ['>=', 'Mayor o igual que', '4 >= 5 -> false'],
          ],
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: 'Trampa clásica: = frente a ==',
          text: 'Un solo = asigna un valor; dos == comparan. Si escribes if (x = 5), estás guardando 5 en x y la condición será siempre verdadera, sin que el compilador dé error.',
        },
      ],
    },
    {
      id: 'if-else',
      title: '2. Bloques if, else if y else',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Un bloque if (condición) { ... } ejecuta sus instrucciones solo si la condición es cierta. Puedes añadir else if para probar alternativas en orden y un else final para el caso por defecto. Las líneas que abren llave ({) nunca llevan punto y coma después del paréntesis.',
        },
        {
          kind: 'code',
          title: 'Ramas excluyentes con if / else if / else',
          stdin: '55',
          code: `#include <iostream>
using namespace std;

int main() {
    int edad;
    cin >> edad;
    if (edad >= 50) {
        edad = edad - 10;
        cout << "Aparentas " << edad << endl;
    } else {
        cout << "Aparentas tu edad" << endl;
    }
    return 0;
}`,
          caption:
            'Con if / else solo se ejecuta una de las dos ramas, aunque dentro del if modifiques la variable edad.',
        },
        {
          kind: 'callout',
          variant: 'info',
          title: 'Por qué dos if seguidos no equivalen a un if / else',
          text: 'En el ejemplo anterior, si pusieras if (edad < 50) en lugar de else y la entrada fuera 55, el primer if bajaría edad a 45 y después el segundo if también se cumpliría.',
        },
      ],
    },
    {
      id: 'operadores-logicos',
      title: '3. Combinar condiciones: &&, || y !',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Puedes unir varias comparaciones usando && (o and, Y lógico), || (o or, O lógico) y negar una condición con ! (o not).',
        },
        {
          kind: 'table',
          headers: ['A', 'B', 'A && B (Y)', 'A || B (O)', '!A (NO)'],
          rows: [
            ['true', 'true', 'true', 'true', 'false'],
            ['true', 'false', 'false', 'true', 'false'],
            ['false', 'true', 'false', 'true', 'true'],
            ['false', 'false', 'false', 'false', 'true'],
          ],
        },
        {
          kind: 'callout',
          variant: 'tip',
          title: 'Evaluación en cortocircuito',
          text: 'En A && B, si A es falso C++ ni siquiera evalúa B. En A || B, si A es cierto tampoco evalúa B. Esto permite comprobar cosas como if (b != 0 && a / b > 2) sin riesgo de dividir por cero.',
        },
        {
          kind: 'paragraph',
          text: 'Usa paréntesis siempre que mezcles && y || en una misma condición para que el orden de evaluación quede claro.',
        },
      ],
    },
    {
      id: 'ordenar-manual',
      title: '4. Ordenar 2 o 3 valores con if y swap',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Antes de estudiar vectores y sort, muchas veces te pedirán ordenar 3 números (por ejemplo, los lados de un triángulo para comprobar el lado mayor). Con tres comparaciones y swap queda resuelto.',
        },
        {
          kind: 'code',
          title: 'Ordenar a <= b <= c',
          stdin: '9 3 6',
          code: `#include <iostream>
using namespace std;

int main() {
    int a, b, c;
    cin >> a >> b >> c;
    if (a > b) swap(a, b);
    if (a > c) swap(a, c);
    if (b > c) swap(b, c);
    cout << a << " " << b << " " << c << endl;
    return 0;
}`,
        },
      ],
    },
  ],
};
