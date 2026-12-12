// Each generator models one instance of the simplified classroom statement.
const range = (n: number, item: (i: number) => string | number) => Array.from({ length: n }, (_, i) => item(i));
const row = (n: number, item: (i: number) => string | number) => range(n, item).join(' ');
const word = (k: number) => String.fromCharCode(97 + k % 26).repeat(1 + k % 5);
const sequence = (k: number) => row(1 + k % 8, i => 1 + (i * k + k) % 7);
const counted = (k: number) => `${1 + k % 8}\n${sequence(k)}`;
const square = (n: number, cell: (r: number, c: number) => number) =>
  [n, ...range(n, r => row(n, c => cell(r, c)))].join('\n');
const generators: Record<string, (k: number) => string> = {
  aer_293: k => ['1 0 0 0 1', '0 1 0 0 1', '0 0 1 0 1', '0 0 0 1 1'][k]
    ?? row(5, i => i === 4 ? k + 1 : (k + i * k) % 9),
  aer_340: k => `${1 + k % 4} ${k + 1}`,
  aer_117: k => 'Soy Ana' + word(k),
  aer_191: k => `${1 + k % 5} ${10 + 5 * k} ${k + 1}`,
  aer_216: k => String([1, 59, 60, 61, 3599, 3600, 3601, 86399][k] ?? k * 123),
  aer_274: k => `${360 + k} 7 ${1 + k % 7}`,
  aer_332: k => row(10, i => 2 * (1 + k) + [1,2,3,3,4,4,5,5,6,7][i]),
  aer_583: k => `${100 + k} ${100 - k}`,
  aer_217: k => String(k + 1),
  aer_313: k => `${k} ${-k + k % 3 - 1}`,
  aer_355: k => String([1600, 1700, 1800, 1900, 2000, 2100, 2400][k] ?? 1980 + k),
  aer_427: k => 'Ana' + word(k) + (k % 2 ? ' madre' : ' padre'),
  aer_180: k => `3 4 ${1 + k}`,
  aer_304: k => ['0 0','5 0','-7 -3','7 -3','0 -1'][k] ?? `${k % 2 ? -k : k} ${1 + k % 5}`,
  aer_114: k => String(k),
  aer_241: k => String(k + 1),
  aer_397: k => String(k + 1),
  aer_369: k => String(k + 1),
  aer_158: counted,
  aer_359: k => row(1 + k % 10, i => i ? (k + i) % 4 : k) + ' -1',
  aer_165: k => String(200 + k),
  aer_170: k => String(k + 1),
  aer_119: k => String(k + 1),
  aer_205: k => String(k + 10),
  aer_190: k => `${k + 2} ${k + 1 - k % 3}`,
  aer_221: k => `4\n${2*k+2} ${k+1} ${2*k+4} 1`,
  aer_360: k => `100 90\n${1 + k} 5 5 -1`,
  aer_297: k => `${k+1} ${['o','da','h','k','M'][k%5]} 10 o 0`,
  aer_265: k => String(1000 + k * 101),
  aer_151: k => square(2 + k % 5, (r,c) => r === c ? 1 : r === 0 && c === 1 ? k : 0),
  aer_262: k => `${1+k} ${1+k%4}`,
  aer_150: k => `${1 + k % 5} ${word(k)[0]}`,
  aer_162: k => `${1 + Math.floor(k / 26) % 2} ${word(k)[0]}`,
  aer_467: k => `${word(k)} es ${k % 2 ? word(k).toUpperCase() : word(k+1)}`,
  aer_372: k => (k % 2 ? 'Sol' : 'mar') + word(k),
  aer_522: k => `${k%2 ? 'ch' : 'll'}${word(k)} ${k%2 ? 'cz' : 'lz'}${word(k)}`,
  aer_123: k => ['cantar','comer','vivir','saltar','beber','partir','amar','vender','subir','andar','temer','abrir','mirar','correr','recibir','ganar','romper','unir'][k%18] + ' ' + ['A','P','F'][Math.floor(k/18)%3],
  aer_252: k => word(k) + ' b ' + word(k + k % 2),
  aer_401: k => `ba${word(k)} ${word(k)}${k % 2 ? 'va' : 'ab'}`,
  aer_337: k => `1 2 3 4 5 6\n${row(6,i => 7+k-i+(i===5 ? k%2 : 0))}`,
  aer_168: k => `${k+2}\n${row(k+1,i => i+1+(i >= k%3 ? 1 : 0))}`,
  aer_172: k => `${k+3} I${'.'.repeat(k+1)}${k%2 ? 'D' : '.'}`,
  aer_194: k => '.'.repeat(1+k) + 'X'.repeat(k%3) + '..',
  aer_171: counted,
  aer_212: k => [k+3, k+4, ...range(k+2,i => (i+1)+' '+(i+2)), (k%2 ? 2 : k+3)+' '+(k+4)].join('\n'),
  aer_263: k => `2\na${word(Math.floor(k/26))[0]}\nc${word(k)[0]}\nf 1 c -2 x`,
  aer_101: k => square(3,(r,c) => k+1+(r===1 && c===1 ? k%2 : 0)),
  aer_196: k => range(9, r => range(9,c => r*9+c===k || (k%2===0 && r*9+c===80-k) ? '1' : '-').join('')).join('\n'),
  aer_176: k => '3 3\n' + range(3,i => k & (16<<i) ? '-' : '*').join('') + '\n*-' + (k & 8 ? '-' : '*') + '\n' + range(3,i => k & (1<<i) ? '-' : '*').join('') + '\n',
  aer_619: k => '8 8\n' + range(8,r => range(8,c => r*8+c===k ? (k%2 ? 'C' : 'B') : c===7 ? 'B' : 'A').join('')).join('\n'),
  euler_01: k => String(k+1),
  euler_02: k => String(k*3+1),
  euler_03: k => String(k+2),
  euler_04: k => `${k+1} ${k+6}`,
  euler_05: k => String(1+k%20),
  euler_06: k => String(1+k),
  euler_07: k => String(1+k%40),
  euler_09: k => String(5+k),
  euler_10: k => String(k+2),
  aer_356: k => `${k+2} ${k%3+1} ${k+1}`,
  aer_195: k => row(7,i => ((k+i*(3+Math.floor(k/21)))%21)/2),
  aer_579: k => `3\n1 ${k+1}\n2 3\n1 4`,
  aer_249: k => `${k+1} 6\n1 1 2 2 3 ${k+1}`,
  aer_419: k => `${10+k} 4\n1 9 5 ${k+1}`,
  aer_167: k => String(k+1),
  aer_104: k => `${k+1} 2 2 ${k+1+k%2}`,
  aer_183: k => `${1+k%3} ${'A'.repeat(1+k%7)}${'N'.repeat(1+Math.floor(k/21))}C`,
  aer_136: k => `${k+1} 4`,
  aer_502: counted,
  aer_548: k => `4 ${k%3+1}\n1 5 3 ${k+1}`,
  aer_631: k => `3\n0 2 ${1+k}\n2 4 4\n0 4 10`,
  aer_323: k => `${k+1} ${k+10+k%3}`,
  aer_139: k => String(1+k),
  aer_185: k => `2\nSI: pera FIN\nNO: pera ${word(k)} FIN`,
  aer_521: k => `${2+k%11} 1 ${1+k%6}\n${row(1+k%6,i => (1+i%(2+k%11))+' A')}`,
  aer_505: k => `1 2 2\n${k+1} 4\n5 2`,
  aer_647: counted,
  aer_270: k => `2\nAna ${word(k)}\nCORRECTO\nAna\nINCORRECTO`,
  aer_338: k => `6 ${k%5+1}\n1 2 1 ${k+1} 2 1`,
  aer_700: k => `3\n${k+15} Sol\n30 Luna\n10 Sol`,
};

export function extraInputs(id: string, examples: string[], start = 0, count = 10) {
  const generate = generators[id];
  if (!generate) return [];
  // Bound recursive and cubic references to classroom trace limits.
  const domain = ['aer_205','aer_167','euler_09'].includes(id) ? 32 : 96;
  const seen = new Set(examples.map(s => s.trim()));
  const inputs: string[] = [];
  for (let i = 0; i < domain && inputs.length < count; i++) {
    const input = generate((start + i) % domain).trim();
    if (seen.has(input)) continue;
    seen.add(input);
    inputs.push(input);
  }
  return inputs;
}
