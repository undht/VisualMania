export type TestCaseKind =
  | 'sorted_array'
  | 'random_array'
  | 'weighted_graph'
  | 'tree';

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function generateCpTestCase(kind: TestCaseKind): string {
  switch (kind) {
    case 'sorted_array': {
      const n = 8;
      const arr: number[] = [];
      let cur = randInt(1, 5);
      for (let i = 0; i < n; i++) {
        cur += randInt(1, 6);
        arr.push(cur);
      }
      const target = arr[randInt(0, n - 1)];
      return `${n} ${target}\n${arr.join(' ')}`;
    }

    case 'random_array': {
      const n = 7;
      const arr = Array.from({ length: n }, () => randInt(1, 9));
      const K = randInt(8, 16);
      return `${n} ${K}\n${arr.join(' ')}`;
    }

    case 'weighted_graph': {
      const n = 6;
      const edges: Array<[number, number, number]> = [];
      const seen = new Set<string>();
      // Guarantee connected backbone 0..n-1
      for (let i = 1; i < n; i++) {
        const p = randInt(0, i - 1);
        seen.add(`${p}-${i}`);
        edges.push([p, i, randInt(1, 9)]);
      }
      while (edges.length < 8) {
        const u = randInt(0, n - 1);
        const v = randInt(0, n - 1);
        if (u === v) continue;
        const key = u < v ? `${u}-${v}` : `${v}-${u}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push([u, v, randInt(1, 9)]);
      }
      return `${n} ${edges.length}\n${edges.map((e) => e.join(' ')).join('\n')}`;
    }

    case 'tree': {
      const n = 7;
      const edges: Array<[number, number]> = [];
      for (let i = 1; i < n; i++) {
        const p = randInt(0, i - 1);
        edges.push([p, i]);
      }
      return `${n}\n${edges.map((e) => e.join(' ')).join('\n')}`;
    }
  }
}
