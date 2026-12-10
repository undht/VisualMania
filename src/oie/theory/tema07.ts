import type { OieChapterTheory } from './types';

export const TEMA_07_THEORY: OieChapterTheory = {
  lessonId: 'oie_07_matrices',
  intro:
    'Una matriz es una cuadrícula de filas y columnas. En C++ se representa como un vector de vectores: un vector donde cada posición guarda la fila completa de columnas.',
  sections: [
    {
      id: 'matriz-vector-2d',
      title: '1. Declaración e índices fila / columna',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Para crear una matriz de F filas y C columnas llena de ceros escribimos vector<vector<int>> mapa(F, vector<int>(C, 0));. El primer corchete indica siempre la fila (de 0 a F - 1) y el segundo la columna (de 0 a C - 1).',
        },
        {
          kind: 'table',
          headers: ['Fila / Col', '0', '1', '2'],
          rows: [
            ['0', 'mapa[0][0]', 'mapa[0][1]', 'mapa[0][2]'],
            ['1', 'mapa[1][0]', 'mapa[1][1]', 'mapa[1][2]'],
            ['2', 'mapa[2][0]', 'mapa[2][1]', 'mapa[2][2]'],
          ],
        },
        {
          kind: 'paragraph',
          text: 'Cuando el tablero está formado por caracteres sin espacios en cada fila (como un laberinto o un sudoku), es todavía más cómodo usar vector<string> tablero(F); y leer cada fila con cin >> tablero[f]. Después puedes consultar igualmente tablero[f][c].',
        },
      ],
    },
    {
      id: 'recorridos-y-diagonales',
      title: '2. Recorridos con bucles anidados y diagonales',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Para leer o recorrer toda la matriz usamos dos bucles anidados: el exterior recorre las filas f (0..F-1) y el interior las columnas c (0..C-1). En una matriz cuadrada de lado n, las dos diagonales cumplen condiciones muy sencillas:',
        },
        {
          kind: 'list',
          items: [
            'Diagonal principal (de arriba-izquierda a abajo-derecha): f == c.',
            'Diagonal secundaria (de arriba-derecha a abajo-izquierda): f + c == n - 1.',
          ],
        },
        {
          kind: 'code',
          title: 'Leer una matriz cuadrada y sumar sus diagonales',
          stdin: '3\n1 2 3\n4 5 6\n7 8 9',
          code: `#include <iostream>
#include <vector>
using namespace std;

int main() {
    int n;
    cin >> n;
    vector<vector<int>> m(n, vector<int>(n));
    for (int f = 0; f < n; f++) {
        for (int c = 0; c < n; c++) {
            cin >> m[f][c];
        }
    }

    int diag1 = 0, diag2 = 0;
    for (int i = 0; i < n; i++) {
        diag1 += m[i][i];
        diag2 += m[i][n - 1 - i];
    }
    cout << "Principal: " << diag1 << endl;
    cout << "Secundaria: " << diag2 << endl;
    return 0;
}`,
        },
      ],
    },
    {
      id: 'casillas-vecinas',
      title: '3. Casillas vecinas (dr, dc) comprobando límites',
      blocks: [
        {
          kind: 'paragraph',
          text: 'En problemas de tableros (como buscar minas o explorar laberintos) necesitas mirar las casillas adyacentes a (f, c). En lugar de escribir ocho if distintos, recorre desplazamientos dr y dc entre -1 y 1 (saltando dr == 0 && dc == 0).',
        },
        {
          kind: 'callout',
          variant: 'warning',
          title: 'Comprueba siempre los límites antes de acceder',
          text: 'Antes de leer tablero[nf][nc], verifica 0 <= nf && nf < F && 0 <= nc && nc < C. Si estás en el borde superior (f == 0), f - 1 vale -1 y provocaría un acceso fuera de rango.',
        },
        {
          kind: 'code',
          title: 'Contar minas vecinas en un tablero vector<string>',
          stdin: '3 4\n*--*\n--*-\n-*--',
          code: `#include <iostream>
#include <string>
#include <vector>
using namespace std;

int main() {
    int F, C;
    cin >> F >> C;
    vector<string> g(F);
    for (int f = 0; f < F; f++) {
        cin >> g[f];
    }

    for (int f = 0; f < F; f++) {
        for (int c = 0; c < C; c++) {
            if (g[f][c] == '*') {
                cout << '*';
                continue;
            }
            int minas = 0;
            for (int dr = -1; dr <= 1; dr++) {
                for (int dc = -1; dc <= 1; dc++) {
                    if (dr == 0 && dc == 0) continue;
                    int nf = f + dr, nc = c + dc;
                    if (nf >= 0 && nf < F && nc >= 0 && nc < C && g[nf][nc] == '*') {
                        minas++;
                    }
                }
            }
            cout << minas;
        }
        cout << endl;
    }
    return 0;
}`,
        },
      ],
    },
    {
      id: 'resumen-tipos-7',
      title: '4. Resumen de tipos de variable conocidos',
      blocks: [
        {
          kind: 'table',
          headers: ['Tipo', 'Qué almacena'],
          rows: [
            ['int', 'Números enteros (aprox. de -2.14e9 a 2.14e9).'],
            ['long long', 'Números enteros grandes (aprox. hasta 9.22e18).'],
            ['double', 'Números con decimales usando punto decimal.'],
            ['bool', 'Valor lógico: true o false.'],
            ['char', "Un único carácter entre comillas simples ('a')."],
            ['string', 'Secuencia de caracteres entre comillas dobles ("hola").'],
            ['vector', 'Colección de valores del mismo tipo indexada desde 0.'],
          ],
        },
      ],
    },
  ],
};
