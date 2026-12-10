import type { OieChapterTheory } from './types';

export const TEMA_01_THEORY: OieChapterTheory = {
  lessonId: 'oie_01_expresiones',
  intro:
    'En este primer tema verás la estructura mínima de cualquier programa en C++, cómo guardar datos en variables de distintos tipos, leer valores desde la entrada estándar y operar con ellos sin caer en desbordamientos ni errores de división entera.',
  sections: [
    {
      id: 'estructura',
      title: '1. Estructura mínima de un programa en C++',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Un programa en C++ ejecuta sus instrucciones de arriba abajo, empezando dentro de la función principal int main(). Cada instrucción termina con punto y coma (;).',
        },
        {
          kind: 'code',
          title: 'Tu primer programa',
          code: `#include <iostream>
using namespace std;

int main() {
    cout << "Hola mundo" << endl;
    return 0;
}`,
          caption:
            'cout envía texto o números a la pantalla; endl escribe un salto de línea.',
        },
        {
          kind: 'list',
          items: [
            '#include <iostream> habilita la entrada (cin) y la salida (cout). En concursos también verás #include <bits/stdc++.h>, que incluye toda la librería estándar.',
            'using namespace std; evita tener que escribir std:: delante de cin, cout o endl.',
            'Los comentarios (// hasta fin de línea o /* ... */ en varias líneas) sirven para anotar aclaraciones: el compilador los ignora.',
          ],
        },
      ],
    },
    {
      id: 'cout-cin',
      title: '2. Mostrar por pantalla (cout) y leer datos (cin)',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Para mostrar varios elementos seguidos con cout, encadénalos con <<. Recuerda que los textos literales van siempre entre comillas dobles ("Hola"), mientras que los números y nombres de variables van sin comillas.',
        },
        {
          kind: 'code',
          title: 'Lectura encadenada con cin',
          stdin: '12 8',
          code: `#include <iostream>
using namespace std;

int main() {
    int a, b;
    cin >> a >> b;
    cout << "Suma: " << a + b << endl;
    cout << "Producto: " << a * b << endl;
    return 0;
}`,
          caption:
            'cin >> a >> b lee dos valores separados por espacios o saltos de línea.',
        },
        {
          kind: 'callout',
          variant: 'info',
          title: 'Lectura constante cuando no sabes cuántos datos hay',
          text: 'En algunos problemas la entrada termina al acabarse los datos (EOF). En ese caso se usa while (cin >> x) { ... }, que sigue leyendo hasta que no quedan más valores.',
        },
      ],
    },
    {
      id: 'variables-tipos',
      title: '3. Variables, tipos y desbordamiento',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Una variable es un espacio en memoria con nombre y tipo. En C++ las mayúsculas importan: edad y Edad son variables distintas. Evita usar la ñ o tildes en nombres de variables (usa anio o anyo en lugar de año).',
        },
        {
          kind: 'paragraph',
          text: 'El operador = es de asignación, no de igualdad matemática: x = 10; guarda 10 en x y descarta el valor que tuviera antes.',
        },
        {
          kind: 'table',
          headers: ['Tipo', 'Qué guarda', 'Rango aproximado'],
          rows: [
            ['int', 'Enteros con signo (descarta decimales)', '-2.147.483.648 a 2.147.483.647 (~2·10^9)'],
            ['long long', 'Enteros grandes con signo', '-9,22·10^18 a 9,22·10^18 (~9·10^18)'],
            ['unsigned int', 'Enteros >= 0', '0 a 4.294.967.295 (~4·10^9)'],
            ['unsigned long long', 'Enteros grandes >= 0', '0 a 1,84·10^19'],
            ['double', 'Números con decimales (punto decimal .)', 'Precisión de ~15 dígitos significativos'],
          ],
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: 'Cuidado con el desbordamiento de int',
          text: 'Si un int vale 2147483647 y le sumas 1, da la vuelta y pasa a -2147483648. Además, si multiplicas dos int (por ejemplo 100000 * 100000), C++ calcula el resultado como int antes de guardarlo: al menos uno debe ser long long (o multiplicar por 1LL).',
        },
        {
          kind: 'code',
          title: 'Formato de decimales con iomanip',
          code: `#include <iostream>
#include <iomanip>
using namespace std;

int main() {
    double pi = 3.141596;
    cout << fixed << setprecision(2) << pi << endl;
    cout << setw(6) << setfill('0') << 42 << endl;
    return 0;
}`,
          caption:
            'fixed + setprecision(2) fija 2 decimales. setw(6) + setfill(\'0\') rellena con ceros a la izquierda.',
        },
      ],
    },
    {
      id: 'operadores',
      title: '4. Operadores aritméticos y prioridad',
      blocks: [
        {
          kind: 'table',
          headers: ['Operador', 'Significado', 'Ejemplo'],
          rows: [
            ['+', 'Suma', '4 + 5 -> 9'],
            ['-', 'Resta', '10 - 3 -> 7'],
            ['*', 'Multiplicación', '6 * 7 -> 42'],
            ['/', 'División (entera si ambos son int)', '7 / 2 -> 3 | 7.0 / 2 -> 3.5'],
            ['%', 'Resto de la división entera (módulo)', '25 % 11 -> 3'],
          ],
        },
        {
          kind: 'paragraph',
          text: 'C++ respeta la prioridad matemática: primero se calculan *, / y %, y después + y -. Por ejemplo, 4 + 20 * 100 vale 2004, no 2400. Cuando tengas dudas, usa paréntesis.',
        },
        {
          kind: 'callout',
          variant: 'tip',
          title: 'Truco de división decimal',
          text: 'Si a y b son int y necesitas su media exacta, escribe (a + b) / 2.0 o 1.0 * (a + b) / 2. Si pones / 2, perderás la parte decimal.',
        },
      ],
    },
  ],
};
