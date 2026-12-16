import test from 'node:test';
import assert from 'node:assert/strict';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { executeFastPythonTrace } from '../src/engines/python/fast/tracer';
import { CPP_PRESETS } from '../src/presets/cppPresets';
import { PYTHON_CP_PRESETS } from '../src/presets/pythonPresets';
import { OIE_LESSONS } from '../src/oie/oieCurriculum';
import { resolveStepState } from '../src/types/traceHelpers';
import {
  extractStructureCandidates,
  getStepActivities,
} from '../src/visualizers/structures/extractor';
import {
  buildFocusTimeline,
  getAutoFocusedStructureId,
  resolveVisualizationSlots,
} from '../src/visualizers/structures/focusEngine';
import type { VisualizationSelection } from '../src/visualizers/structures/types';

test('Standard and OIE keep annotated views in focus while helpers stay selectable', () => {
  const auto: VisualizationSelection = { mode: 'auto', pinnedIds: [], interpretations: {} };
  for (const [catalog, run] of [
    [CPP_PRESETS, executeCppTrace], [PYTHON_CP_PRESETS, executeFastPythonTrace], [OIE_LESSONS, executeCppTrace],
  ] as const) {
    for (const example of catalog) {
      const trace = run(example.code, example.stdin);
      const seen = new Set<string>();
      for (let step = 0; step < trace.steps.length; step++) {
        const { candidates, primarySlot } = resolveVisualizationSlots(trace, step, auto);
        for (const candidate of candidates) {
          if (!candidate.isDirective) continue;
          seen.add(candidate.view.id);
          assert.ok(primarySlot?.candidate?.isDirective, example.id + ' step ' + step);
        }
        if (example.id === 'oie_13_map' && candidates.some(c => c.varPath === 'nombre')) {
          assert.equal(primarySlot?.candidate?.varPath, 'freq');
          const primaryId = candidates.find(c => c.varPath === 'nombre')!.id;
          const manual = resolveVisualizationSlots(trace, step, { ...auto, mode: 'manual', primaryId });
          assert.equal(manual.primarySlot?.candidate?.varPath, 'nombre');
        }
        for (const d of trace.directives) {
          if (d.type === 'recursion_tree' && Object.values(trace.callGraphNodes).some(
            n => n.functionName === d.targetVar && n.createdAtStep === step
          )) assert.equal(primarySlot?.resolvedView?.type, 'recursion_tree');
        }
      }
      assert.deepEqual(seen, new Set(trace.directives.map(d => d.id)), example.id);
    }
  }
});

test('Python arrays and frames reach the data visualizer with their full dimensions', () => {
  const base = executeCppTrace('int main(){return 0;}');
  const trace = {
    ...base,
    language: 'python' as const,
    valuePool: [
      { kind: 'ndarray' as const, typeName: 'ndarray', dtype: 'float64',
        shape: [2, 3], sampleRows: 1, sampleCols: 2, values: [1, 2], truncated: true },
      { kind: 'dataframe' as const, typeName: 'DataFrame' as const, columns: ['score'],
        dtypes: ['float64'], indexLabels: ['0'], rows: [[1]], totalRows: 100, totalCols: 1, truncatedRows: true },
    ],
  };
  const globals = { a: 0, df: 1 };
  const entries = extractStructureCandidates(trace, 0, {
    step: base.steps[0], globals, callStack: [], activeVarVids: globals,
  });
  assert.deepEqual(entries.map(c => [c.varPath, c.view.type, c.dimensions]), [
    ['a', 'dataframe', [2, 3]], ['df', 'dataframe', [100, 1]],
  ]);
});

const JAVI_SPARSE_TABLE = `#include <bits/stdc++.h>
using namespace std;

struct SparseTable {
    int n;
    int maxlog;
    vector<vector<int>> st;
    vector<int> lg;
    void build(const string &s) {
        n = s.size();
        lg.assign(n + 1, 0);
        lg[1] = 0;
        for (int i = 2; i <= n; i++) lg[i] = lg[i / 2] + 1;
        maxlog = lg[n] + 1;
        st.assign(n, vector<int>(maxlog, 0));
        for (int i = 0; i < n; i++) st[i][0] = (1 << (s[i] - 'a'));
        for (int j = 1; j < maxlog; j++) {
            for (int i = 0; i + (1 << j) <= n; i++) {
                st[i][j] = st[i][j - 1] | st[i + (1 << (j - 1))][j - 1];
            }
        }
    }
    int q(int l, int r) {
        int len = r - l + 1;
        int k = lg[len];
        return __builtin_popcount(st[l][k] | st[r - (1 << k) + 1][k]);
    }
};

int main() {
    string s = "patata";
    SparseTable st;
    st.build(s);
    int l = 2, r = 4;
    cout << "Entre las posiciones " << l << " y " << r << " hay " << st.q(l-1, r-1) << " carácteres diferentes";
}`;

test('B2/B3: Javi Sparse Table tracks st.lg, st.st, and s without collisions and switches focus from st.lg to st.st', () => {
  const trace = executeCppTrace(JAVI_SPARSE_TABLE, '');
  assert.equal(trace.status, 'ok');
  assert.equal(
    trace.fullStdout,
    'Entre las posiciones 2 y 4 hay 2 carácteres diferentes'
  );

  const lines = trace.sourceCode.split('\n');
  const lgLoopLine = lines.findIndex((l) => l.includes('lg[i] = lg[i / 2] + 1;')) + 1;
  const stBaseLine = lines.findIndex((l) => l.includes("st[i][0] = (1 << (s[i] - 'a'));")) + 1;
  const stMergeLine = lines.findIndex((l) => l.includes('st[i][j] = st[i][j - 1]')) + 1;
  const qLogLine = lines.findIndex((l) => l.includes('int k = lg[len];')) + 1;
  const qReturnLine = lines.findIndex((l) => l.includes('return __builtin_popcount(')) + 1;

  // Step during lg loop focuses st.lg and records read+write on st.lg
  const lgStep = trace.steps.findIndex(
    (s) => s.line === lgLoopLine && (s.accesses ?? []).some((a) => a.target === 'st.lg' && a.op === 'write')
  );
  assert.ok(lgStep >= 0);
  const lgCands = extractStructureCandidates(trace, lgStep);
  const lgCand = lgCands.find((c) => c.varPath === 'st.lg');
  assert.ok(lgCand, 'Expected st.lg candidate during lg build');
  const lgFocus = getAutoFocusedStructureId(trace, lgStep);
  assert.equal(lgFocus, lgCand.id);

  // Base step reads s[i] and writes st.st[i][0]
  const baseStep = trace.steps.findIndex(
    (s) => s.line === stBaseLine && (s.accesses ?? []).some((a) => a.target === 'st.st' && a.op === 'write')
  );
  assert.ok(baseStep > lgStep);
  const baseCands = extractStructureCandidates(trace, baseStep);
  const baseActs = getStepActivities(trace, baseStep, baseCands);
  assert.ok(baseActs.some((a) => a.target === 's' && a.operation === 'read' && a.indices?.length === 1));
  assert.ok(baseActs.some((a) => a.target === 'st.st' && a.operation === 'write' && a.indices?.length === 2));

  // Merge step records 2 reads + 1 write on st.st and focuses st.st with sparse_table kind
  const mergeStep = trace.steps.findIndex(
    (s) => s.line === stMergeLine && (s.accesses ?? []).some((a) => a.target === 'st.st' && a.op === 'write')
  );
  assert.ok(mergeStep > baseStep);
  const mergeCands = extractStructureCandidates(trace, mergeStep);
  const stCand = mergeCands.find((c) => c.varPath === 'st.st');
  assert.ok(stCand, 'Expected st.st candidate');
  assert.equal(stCand.kind, 'sparse_table');
  assert.deepEqual(stCand.dimensions, [6, 3]);
  const mergeActs = getStepActivities(trace, mergeStep, mergeCands);
  const stReads = mergeActs.filter((a) => a.structureId === stCand.id && a.operation === 'read');
  const stWrites = mergeActs.filter((a) => a.structureId === stCand.id && a.operation === 'write');
  assert.ok(stReads.length >= 2, `Expected >=2 read accesses on st.st merge, got ${stReads.length}`);
  assert.equal(stWrites.length, 1);

  const mergeFocus = getAutoFocusedStructureId(trace, mergeStep);
  assert.equal(mergeFocus, stCand.id);

  // Hysteresis check: during query `int k = lg[len];`, focus stays on st.st despite single lg read
  const qLogStep = trace.steps.findIndex((s) => s.line === qLogLine);
  assert.ok(qLogStep > mergeStep);
  assert.equal(getAutoFocusedStructureId(trace, qLogStep), stCand.id);

  // Query return records both queried cells [1,1] and [2,1] as return accesses and keeps focus on st.st
  const qRetStep = trace.steps.findIndex((s) => s.line === qReturnLine && s.eventType === 'return');
  assert.ok(qRetStep > qLogStep);
  const retCands = extractStructureCandidates(trace, qRetStep);
  const retActs = getStepActivities(trace, qRetStep, retCands);
  const stRetIndices = retActs
    .filter((a) => a.target === 'st.st' && a.operation === 'return')
    .map((a) => a.indices?.join(','));
  assert.ok(stRetIndices.includes('1,1'), `Expected st[1][1] return access, got ${stRetIndices}`);
  assert.ok(stRetIndices.includes('2,1'), `Expected st[2][1] return access, got ${stRetIndices}`);
  assert.equal(getAutoFocusedStructureId(trace, qRetStep), stCand.id);
});

test('B3: Strict navigation determinism, manual lock, Multi-Pin, and causal non-future leakage', () => {
  const trace = executeCppTrace(JAVI_SPARSE_TABLE, '');
  const total = trace.steps.length;

  // Forward scan sequence
  const seqForward = Array.from({ length: total }, (_, t) => getAutoFocusedStructureId(trace, t));

  // Random access 0 -> end -> mid -> mid+20 -> mid must match seqForward bit-for-bit
  const endFocus = getAutoFocusedStructureId(trace, total - 1);
  assert.equal(endFocus, seqForward[total - 1]);

  const sampleIndices = [0, 3, Math.floor(total / 2), total - 2, 7, total - 1];
  for (const idx of sampleIndices) {
    assert.equal(getAutoFocusedStructureId(trace, idx), seqForward[idx]);
    assert.equal(getAutoFocusedStructureId(trace, Math.min(total - 1, idx + 10)), seqForward[Math.min(total - 1, idx + 10)]);
    assert.equal(getAutoFocusedStructureId(trace, idx), seqForward[idx]);
  }

  // Locate st.st and st.lg canonical IDs before main block exit (io_write step)
  const endCands = extractStructureCandidates(trace, total - 2);
  const stId = endCands.find((c) => c.varPath === 'st.st')?.id;
  const lgId = endCands.find((c) => c.varPath === 'st.lg')?.id;
  const sId = endCands.find((c) => c.varPath === 's')?.id;
  assert.ok(stId && lgId && sId);

  // Manual lock keeps st.lg focused during st.st build steps; Auto returns to st.st
  const mergeStep = trace.steps.findIndex((s) =>
    (s.accesses ?? []).some((a) => a.target === 'st.st' && a.op === 'write' && a.indices?.length === 2)
  );
  assert.ok(mergeStep > 0);
  const visible = extractStructureCandidates(trace, mergeStep).filter(c => c.id === lgId);
  const filtered = resolveVisualizationSlots(trace, mergeStep, { mode: 'auto', pinnedIds: [] }, visible);
  assert.equal(filtered.primarySlot?.candidate?.id, lgId);
  assert.equal(resolveVisualizationSlots(trace, mergeStep, { mode: 'auto', pinnedIds: [] }, []).primarySlot, null);
  const manualSel: VisualizationSelection = {
    mode: 'manual',
    primaryId: lgId,
    pinnedIds: [stId, lgId, sId],
  };
  const manualRes = resolveVisualizationSlots(trace, mergeStep, manualSel);
  assert.equal(manualRes.primarySlot?.structureId, lgId);
  assert.equal(manualRes.primarySlot?.candidate?.varPath, 'st.lg');
  assert.equal(manualRes.pinnedSlots.length, 3);

  const autoSel: VisualizationSelection = { mode: 'auto', pinnedIds: [stId] };
  const autoRes = resolveVisualizationSlots(trace, mergeStep, autoSel);
  assert.equal(autoRes.primarySlot?.structureId, stId);

  // Causal check: step 0/1 (before SparseTable st declaration) must return not_created_yet
  const beforeDeclStep = 1;
  const beforeDeclRes = resolveVisualizationSlots(trace, beforeDeclStep, autoSel);
  assert.equal(beforeDeclRes.pinnedSlots.length, 1);
  assert.equal(beforeDeclRes.pinnedSlots[0].candidate, null);
  assert.equal(beforeDeclRes.pinnedSlots[0].missingReason, 'not_created_yet');

  // At step 2 (after SparseTable st declaration, before st.assign), st.st is empty [0] — zero future [6, 3] leakage
  const afterDeclRes = resolveVisualizationSlots(trace, 2, autoSel);
  assert.deepEqual(afterDeclRes.pinnedSlots[0].candidate?.dimensions, [0]);
});

test('B2/B3: Distinguishes multiple struct instances, deduplicates references, and detects renamed Sparse Tables', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;

struct RMQ {
    int n, k;
    vector<vector<int>> tbl;
    vector<int> f;
    void init(const vector<int> &arr) {
        n = arr.size();
        f.assign(n + 1, 0);
        for (int i = 2; i <= n; i++) f[i] = f[i / 2] + 1;
        k = f[n] + 1;
        tbl.assign(n, vector<int>(k, 0));
        for (int i = 0; i < n; i++) tbl[i][0] = arr[i];
        for (int j = 1; j < k; j++)
            for (int i = 0; i + (1 << j) <= n; i++)
                tbl[i][j] = min(tbl[i][j - 1], tbl[i + (1 << (j - 1))][j - 1]);
    }
};

void bump(vector<int> &v) {
    v[0] += 5;
}

int main() {
    vector<int> base = {4, 2, 7, 1, 5};
    bump(base);
    RMQ x, y;
    x.init(base);
    y.init(base);
    cout << x.tbl[0][2] << " " << y.tbl[1][1];
}`;
  const trace = executeCppTrace(code, '');
  assert.equal(trace.status, 'ok');
  assert.equal(trace.fullStdout, '1 2');

  // Check reference deduplication inside bump(base): parameter `v` should not duplicate `base`
  const bumpStep = trace.steps.findIndex((s) => {
    const st = resolveStepState(trace, s.stepIndex);
    return st?.callStack[st.callStack.length - 1]?.functionName === 'bump';
  });
  assert.ok(bumpStep >= 0);
  const bumpCands = extractStructureCandidates(trace, bumpStep);
  const arrCands = bumpCands.filter((c) => c.varPath === 'v' || c.varPath === 'base');
  assert.equal(arrCands.length, 1);
  assert.equal(arrCands[0].varPath, 'base');

  // Live step before main exit has distinct x.tbl, x.f, y.tbl, y.f and name-independent sparse_table classification
  const endCands = extractStructureCandidates(trace, trace.steps.length - 2);
  const xTbl = endCands.find((c) => c.varPath === 'x.tbl');
  const yTbl = endCands.find((c) => c.varPath === 'y.tbl');
  const xF = endCands.find((c) => c.varPath === 'x.f');
  const yF = endCands.find((c) => c.varPath === 'y.f');
  assert.ok(xTbl && yTbl && xF && yF);
  assert.notEqual(xTbl.id, yTbl.id);
  assert.equal(xTbl.kind, 'sparse_table');
  assert.equal(yTbl.kind, 'sparse_table');
});

test('B3: Focus timeline & state resolution stay fast on 1500+ step traces', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;
int main() {
    int n = 400;
    vector<int> a(n, 0);
    for (int i = 0; i < n; i++) a[i] = (i * 7) % 100;
    int s = 0;
    for (int i = 0; i < n; i++) s += a[i];
    cout << s;
}`;
  const trace = executeCppTrace(code, '', { maxSteps: 2500 });
  assert.equal(trace.status, 'ok');
  assert.ok(trace.steps.length >= 1500);

  const t0 = performance.now();
  const timeline = buildFocusTimeline(trace);
  const t1 = performance.now();
  assert.equal(timeline.stepCount, trace.steps.length);
  assert.ok(t1 - t0 < 1500, `Expected buildFocusTimeline < 1500ms, took ${(t1 - t0).toFixed(1)}ms`);

  // Cached lookup is sub-millisecond
  const t2 = performance.now();
  getAutoFocusedStructureId(trace, trace.steps.length - 1);
  const t3 = performance.now();
  assert.ok(t3 - t2 < 10);
});
