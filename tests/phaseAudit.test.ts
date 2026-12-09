import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { PYTHON_CP_PRESETS } from '../src/presets/pythonPresets';
import { executeFastPythonTrace as run } from '../src/engines/python/fast/tracer';
import { classifyPythonEngine } from '../src/engines/python/router';
import { readArrayElements, resolveStepState } from '../src/types/traceHelpers';
import type { TracePayload } from '../src/types/trace';

const python = [process.env.PYTHON, 'python3', 'python'].find(
  (p) => p && spawnSync(p, ['--version']).status === 0
);
const referenceLines = python && spawnSync(python,['-c','import sys; sys.exit(sys.version_info[:2] != (3, 14))']).status===0;
function state(t: TracePayload, i: number, frames = false) {
  function value(id: number): unknown {
    const v = t.valuePool[id];
    switch (v.kind) {
      case 'primitive':
        return v.value;
      case 'array':
        return readArrayElements(v).map(value);
      case 'pair':
        return [value(v.firstVid), value(v.secondVid)];
      case 'stl_heap':
        return v.heapNodeVids.map(value);
      case 'stl_linear':
        return v.elementVids.map(value);
      case 'stl_associative':
        return v.entries.map((e) => [
          value(e.keyVid),
          e.valueVid === undefined ? null : value(e.valueVid),
        ]);
      case 'struct':
        return record(v.fields);
      default:
        return v;
    }
  }
  function record(r: Record<string, number>) {
    return Object.fromEntries(Object.entries(r).map(([k, id]) => [k, value(id)]));
  }
  const resolved = resolveStepState(t, i)!;
  if (frames)
    return resolved.callStack.map((f) => ({
      name: f.functionName,
      args: record(f.args),
      locals: record(f.locals),
    }));
  return record(resolved.globals);
}
for (const preset of PYTHON_CP_PRESETS)
  test('CPython parity ' + preset.id, { skip: !python }, () => {
    const t = run(preset.code, preset.stdin);
    const r = spawnSync(python!, ['-B', 'tests/trace_bridge.py'], {
      encoding: 'utf8',
      maxBuffer: 16 << 20,
      input: JSON.stringify([preset.code, preset.stdin, 5000, JSON.stringify(t.directives)]),
    });
    assert.equal(r.status, 0, r.stderr);
    const ref: TracePayload = JSON.parse(r.stdout);
    assert.equal(t.status, 'ok');
    assert.equal(ref.status, 'ok');
    assert.equal(t.fullStdout, ref.fullStdout);
    assert.deepEqual(state(t, t.steps.length - 1), state(ref, ref.steps.length - 1));
    assert.deepEqual(t.detectedViews, ref.detectedViews);
    // CPython's line table changes between releases (notably inlined
    // comprehensions). Compare complete event streams on the reference minor.
    if (!referenceLines) return;
    const events = (trace: TracePayload) => trace.steps.map(({line,eventType})=>[line,eventType]);
    assert.deepEqual(events(t),events(ref),preset.id);
    for (const i of t.steps.keys()) {
      assert.deepEqual(state(t,i),state(ref,i),'resolved globals at '+i);
      assert.deepEqual(state(t,i,true),state(ref,i,true),'frames at '+i);
    }
  });
test('integer arithmetic, unpacking, comparison chains, comprehensions and slicing', () => {
  assert.equal(
    run(
      'a,*b,c=[1,2,3,4]\nprint(1<<200,-5//2,5%-2,a<b[0]<c,b[::-1])\nprint({i:i*i for i in range(3)},len({i%2 for i in range(5)}))',
      ''
    ).fullStdout,
    (1n << 200n) + ' -3 -1 True [3, 2]\n{0: 0, 1: 1, 2: 4} 2\n'
  );
});
test('collections and tuple heaps', () => {
  assert.equal(
    run(
      'from collections import Counter, defaultdict, deque\nimport heapq\nd=defaultdict(list)\nd[1].append(2)\nh=[(2,1),(1,3)]\nheapq.heapify(h)\nprint(heapq.heappop(h),Counter("aba")["a"],deque(d[1]).popleft())',
      ''
    ).fullStdout,
    '(1, 3) 2 2\n'
  );
});
test('limits retain replayable steps', () => {
  for (const [limits, status] of [
    [{ maxSteps: 8 }, 'step_limit_exceeded'],
    [{ maxSteps: 10000, memoryMiB: 1 }, 'memory_limit_exceeded'],
  ] as const) {
    const t = run('i=0\nwhile True:\n i+=1', '', limits);
    assert.equal(t.status, status);
    assert.ok(t.steps.length);
    assert.ok(state(t, t.steps.length - 1).i !== undefined);
  }
});
test('deep calls use the VM stack and cached calls report hits', () => {
  const deep = run(
    'import sys\nsys.setrecursionlimit(1800)\ndef f(n):\n if n==0: return 0\n return 1+f(n-1)\nprint(f(1100))',
    '',
    { memoryMiB: 128 }
  );
  assert.equal(deep.fullStdout, '1100\n');
  const memo = run(
    'from functools import lru_cache\n@lru_cache(maxsize=None)\ndef f(n):\n return n*n\nprint(f(3),f(3))',
    ''
  );
  assert.equal(memo.fullStdout, '9 9\n');
  assert.ok(Object.values(memo.callGraphNodes).some((n) => n.outcome === 'memo_hit'));
});
test('exceptions across frames, finally, generators and annotations', () => {
  assert.equal(
    run(
      'def div(n: int) -> int:\n return 5//n\ntry:\n div(0)\nexcept ZeroDivisionError:\n print("caught")\nfinally:\n print("done")',
      ''
    ).fullStdout,
    'caught\ndone\n'
  );
  assert.equal(
    run(
      'def squares(n):\n for i in range(n):\n  yield i*i\ng=squares(4)\nprint(next(g),list(g),sum(i*i for i in range(4)))',
      ''
    ).fullStdout,
    '0 [1, 4, 9] 14\n'
  );
});
test('class methods, context manager, bounded deque and slices', () => {
  const source =
    'from collections import deque\nclass A:\n v=7\n @classmethod\n def get(cls): return cls.v\n @staticmethod\n def twice(x): return x*2\n def __enter__(self): return self\n def __exit__(self,a,b,c): pass\nwith A() as obj:\n print(obj.twice(A.get()))\nd=deque([1,2],maxlen=2)\nd.appendleft(3)\na=list(d)\na[1:]=[4,5]\nprint(a)';
  assert.equal(run(source, '').fullStdout, '14\n[3, 4, 5]\n');
});
test('seeded random follows CPython and restarts per trace', () => {
  const source = 'import random\nrandom.seed(42)\nprint(random.random(),random.randint(1,10))';
  for (let i = 0; i < 2; i++) assert.equal(run(source, '').fullStdout, '0.6394267984578837 1\n');
});
test('interactive verdict and UTF-16 input offsets', () => {
  const p = PYTHON_CP_PRESETS.find((p) => p.id === 'interactive_guess')!;
  assert.equal(run(p.code, p.stdin).interactiveLog?.at(-1)?.verdict, 'AC');
  assert.equal(run('s=input()\nprint(s)', '😀\n').steps.at(-1)?.io.stdinCharsConsumed, 3);
});
test('unknown modules and unsupported operations cannot execute host code', () => {
  for (const source of [
    'import os',
    'from sys import modules',
    'import js',
    'eval("1")',
    'open("secret")',
    'x=[].constructor()',
  ])
    assert.equal(run(source, '').status, 'runtime_error', source);
});
test('retry preserves the original request and ignores late replies after cancellation', async () => {
  const { createTraceRunner } = await import('../src/workers/traceClient');
  const workers: Mock[] = [];
  class Mock {
    message: any;
    terminated = false;
    onmessage!: (e: any) => void;
    onerror!: () => void;
    constructor() {
      workers.push(this);
    }
    postMessage(m: any) {
      this.message = m;
    }
    terminate() {
      this.terminated = true;
    }
    reply(data: any) {
      this.onmessage({ data: { requestId: this.message.requestId, ...data } });
    }
  }
  const original = { Worker: globalThis.Worker, document: globalThis.document };
  Object.assign(globalThis, { Worker: Mock, document: { baseURI: 'https://example.test/' } });
  const runner = createTraceRunner(),
    limits = { maxSteps: 20, memoryMiB: 4 };
  try {
    const first = runner.run('python', 'print(1)', 'abc', limits);
    const staleError = workers[0].onerror;
    workers[0].reply({ type: 'FALLBACK_PYODIDE' });
    assert.equal(workers[0].onmessage, null);
    assert.deepEqual(workers[1].message, {
      requestId: workers[0].message.requestId, sourceCode: 'print(1)', stdin:'abc', ...limits, packagesToLoad:[],
      indexURL: 'https://example.test/pyodide/',
    });
    const second = runner.run('python', 'print(2)', '', limits);
    assert.equal((await first).status, 'aborted');
    staleError();
    assert.equal(workers[0].terminated, false);
    workers[1].reply({ payload: run('print(1)', '') });
    const payload = run('print(2)', '');
    workers[0].reply({
      type: 'FAST_RESULT',
      payload,
      opsBuf: new ArrayBuffer(payload.steps.length * 20),
    });
    assert.equal((await second).fullStdout, '2\n');
    runner.reclaimIdleMemory();
    assert.ok(workers[0].terminated);
  } finally {
    runner.dispose();
    Object.assign(globalThis, original);
  }
});
test('lazy iterators, comparisons, cache eviction and shared array chunks', () => {
  assert.equal(
    run('it=map(int,["2","3"])\nprint(next(it),list(it),list(it))', '').fullStdout,
    '2 [3] []\n'
  );
  assert.equal(
    run(
      'from functools import cmp_to_key\nprint(sorted([3,1,2],key=cmp_to_key(lambda a,b:b-a)))',
      ''
    ).fullStdout,
    '[3, 2, 1]\n'
  );
  const memo = run(
    'from functools import lru_cache\n@lru_cache(maxsize=1)\ndef f(x): return x\nprint(f(1),f(2),f(1))',
    ''
  );
  assert.ok(!Object.values(memo.callGraphNodes).some((n) => n.outcome === 'memo_hit'));
  const t = run('a=[0]*1024\na[0]=1', '');
  const old = t.valuePool[resolveStepState(t, 0)!.globals.a],
    next = t.valuePool[resolveStepState(t, 1)!.globals.a];
  assert.ok(old.kind === 'array' && next.kind === 'array' && old.chunks && next.chunks);
  assert.notEqual(old.chunks[0], next.chunks[0]);
  assert.equal(old.chunks[1], next.chunks[1]);
  assert.deepEqual(t.steps[1].mutations[0].indices, [0]);
});
test('formatting rounds ties to even and invalid control flow requests CPython diagnostics', () => {
  assert.equal(run('x=2.5\nprint(f"{x:.0f} {2.675:.2f} {x=}")', '').fullStdout, '2 2.67 x=2.5\n');
  assert.equal(run('if False:\n return 1', '').status, 'compile_error');
});
test('multiword integer seeds, descending ranges and Unicode choice follow CPython',{skip:!python},()=>{
 const code = [
 'import random',
 'random.seed(-(1<<100)-17)',
 'a=list(range(12))',
 'random.shuffle(a)',
 'print(a,random.randrange(100,-10,-3),random.choice("a😀b"))',
 'print(round(2.675,2),round(-1.25,1),round(1<<110,2))',
 ].join('\n')
 const ref=spawnSync(python!,['-X','utf8','-c',code],{encoding:'utf8'})
 assert.equal(ref.status,0,ref.stderr)
 assert.equal(run(code,'').fullStdout,ref.stdout.replaceAll('\r\n','\n'))
})
test('list.sort keeps equal keys stable with a reverse Python comparator',()=>{
 const code='from functools import cmp_to_key\na=[(1,2),(2,3),(1,4)]\na.sort(key=cmp_to_key(lambda x,y:x[0]-y[0]),reverse=True)\nprint(a)'
 assert.equal(run(code,'').fullStdout,'[(2, 3), (1, 2), (1, 4)]\n')
})
test('routing', () => {
  assert.equal(classifyPythonEngine('import numpy as np').tier, 'pyodide');
  assert.equal(classifyPythonEngine('import heapq').tier, 'fast_ts');
});
