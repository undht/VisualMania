import { create } from 'zustand';
import { type StateStorage, createJSONStorage, persist } from 'zustand/middleware';
import { evaluateWatchExpression } from '../analysis/watchEval';
import { buildPredictionPrompt } from '../components/PredictOverlay';
import { CPP_PRESETS } from '../presets/cppPresets';
import { PYTHON_PRESETS } from '../presets/pythonPresets';
import type {
  CodeViewMode,
  Language,
  Locale,
  ThemeMode,
  TracePayload,
} from '../types/trace';
import { clearStepCache, resolveStepState } from '../types/traceHelpers';
import { type TestCaseKind, generateCpTestCase } from '../utils/testCaseGen';
import { type PyodideStatus, createTraceRunner, workbenchRunner } from '../workers/traceClient';
import { DEFAULT_LIMITS, normalizeLimits, type TraceLimits } from '../engines/limits';

let generation = 0;
let toastSeq = 0;
const batchRunner = createTraceRunner();

function invalidate() {
  generation++;
  workbenchRunner.cancel();
  clearStepCache();
  return {
    trace: null,
    isStale: false,
    sharedStep: undefined,
    pyodideStatus: 'idle' as const,
    isRunning: false,
    isPlaying: false,
    stepIndex: 0,
    pendingPredictionStep: null,
  };
}

function markStale(hasTrace: boolean) {
  generation++;
  workbenchRunner.cancel();
  return {
    isStale: hasTrace,
    isRunning: false,
    isPlaying: false,
    pendingPredictionStep: null,
  };
}

function createDebouncedLocalStorage(delayMs = 400): StateStorage {
  const pending = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (typeof window === 'undefined') return;
    for (const [k, v] of pending.entries()) {
      try {
        window.localStorage.setItem(k, v);
      } catch {
        window.dispatchEvent(new Event('vm-storage-error'));
      }
    }
    pending.clear();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }

  return {
    getItem: (name) => {
      if (pending.has(name)) return pending.get(name) ?? null;
      try { return typeof window !== 'undefined' ? window.localStorage.getItem(name) : null; }
      catch { return null; }
    },
    setItem: (name, value) => {
      pending.set(name, value);
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    removeItem: (name) => {
      pending.delete(name);
      if (typeof window !== 'undefined') window.localStorage.removeItem(name);
    },
  };
}

const debouncedStorage = createJSONStorage(() => createDebouncedLocalStorage(400));

export interface LayoutPercentages {
  leftPanePct: number;
  codePanePct: number;
  stdinPanePct: number;
  topStagePct: number;
  bottomLeftPct: number;
}

export type DrawerTab = 'variables' | 'stdin' | 'stdout' | 'watch';

export interface LanguageDraft {
  selectedPresetId: string;
  code: string;
  stdin: string;
}

export interface TestCaseItem {
  id: string;
  name: string;
  stdin: string;
  expectedOutput?: string;
}

export interface BatchTestResult {
  status: 'AC' | 'WA' | 'OK' | 'ERR';
  actual: string;
  steps: number;
  timeMs: number;
  errorMessage?: string;
}

export interface ToastNotice {
  id: number;
  message: string;
  kind: 'info' | 'warn' | 'error';
}

export const DEFAULT_LAYOUT: LayoutPercentages = {
  leftPanePct: 40,
  codePanePct: 64,
  stdinPanePct: 50,
  topStagePct: 62,
  bottomLeftPct: 54,
};

const defaultCppPreset = CPP_PRESETS[0];
const defaultPyPreset = PYTHON_PRESETS[0];

const DEFAULT_DRAFTS: Record<Language, LanguageDraft> = {
  cpp: {
    selectedPresetId: defaultCppPreset.id,
    code: defaultCppPreset.code,
    stdin: defaultCppPreset.stdin,
  },
  python: {
    selectedPresetId: defaultPyPreset.id,
    code: defaultPyPreset.code,
    stdin: defaultPyPreset.stdin,
  },
};

const DEFAULT_TEST_CASES: TestCaseItem[] = [
  { id: 'tc_1', name: 'Test 1', stdin: defaultCppPreset.stdin },
  { id: 'tc_2', name: 'Test 2', stdin: '' },
];

type Cases = { testCases: TestCaseItem[]; activeTestCaseId: string };
type Workspace = LanguageDraft & Cases & {
  language: Language;
  drafts: Record<Language, LanguageDraft>;
  savedCases: Partial<Record<Language, Cases>>;
};
function workspace(s: WorkbenchState): Workspace {
  const { language, code, stdin, selectedPresetId, drafts, testCases, activeTestCaseId, savedCases } = s;
  return { language, code, stdin, selectedPresetId, drafts, testCases, activeTestCaseId, savedCases };
}

export interface WorkbenchState {
  limits: TraceLimits;
  setLimits: (limits: TraceLimits) => void;
  strictIntOverflow: boolean;
  setStrictIntOverflow: (enabled: boolean) => void;
  savedCases: Workspace['savedCases'];
  sharedBackup: Workspace | null;
  sharedStep?: number;
  closeShared: () => void;
  // Persisted workspace state
  language: Language;
  locale: Locale;
  theme: ThemeMode;
  selectedPresetId: string;
  code: string;
  stdin: string;
  drafts: Record<Language, LanguageDraft>;
  testCases: TestCaseItem[];
  activeTestCaseId: string;
  focusMode: boolean;
  codeViewMode: CodeViewMode;
  playSpeed: number;
  layout: LayoutPercentages;
  activeDrawerTab: DrawerTab;
  drawerCollapsed: boolean;

  // Transient execution & inspection state
  trace: TracePayload | null;
  isStale: boolean;
  isRunning: boolean;
  pyodideStatus: PyodideStatus;
  pyodideError: string | null;
  stepIndex: number;
  isPlaying: boolean;
  maximizedPanel: string | null;
  breakpoints: number[];
  pinnedVars: string[];
  hiddenVars: string[];
  viewOverrides: Record<string, string>;
  watchExprs: string[];
  conditionalBreakpoint: string;
  batchResults: Record<string, BatchTestResult>;
  isRunningBatch: boolean;
  toast: ToastNotice | null;

  // Paso 4 didactic & workflow state
  predictMode: boolean;
  pendingPredictionStep: number | null;
  predictStats: { correct: number; total: number };
  versusMode: boolean;

  // Actions
  runTrace: (targetStepIndex?: number) => Promise<void>;
  stopTrace: () => void;
  selectPreset: (presetId: string) => void;
  setCode: (code: string) => void;
  setStdin: (stdin: string) => void;
  setLanguage: (lang: Language) => void;
  setLocale: (locale: Locale) => void;
  toggleTheme: () => void;
  toggleFocusMode: () => void;
  setCodeViewMode: (mode: CodeViewMode) => void;
  setPlaySpeed: (speed: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setStepIndex: (index: number) => void;
  advancePlaybackStep: (breakpoints: ReadonlySet<number>) => void;
  stepForward: () => void;
  stepBackward: () => void;
  stepOver: () => void;
  jumpToNextBreakpoint: () => void;
  jumpToNextWrite: (varName: string, direction?: 'next' | 'prev') => boolean;
  jumpToCondition: (expr?: string) => number | null;
  toggleBreakpoint: (lineNum: number) => void;
  togglePin: (varName: string) => void;
  toggleHide: (varName: string) => void;
  setViewOverride: (varName: string, mode: string) => void;
  addWatchExpr: (expr: string) => void;
  removeWatchExpr: (expr: string) => void;
  setConditionalBreakpoint: (expr: string) => void;
  showToast: (message: string, kind?: ToastNotice['kind']) => void;
  clearToast: () => void;
  setLayoutPct: (key: keyof LayoutPercentages, value: number) => void;
  resetLayoutPct: (key: keyof LayoutPercentages) => void;
  toggleMaximize: (panelId: string | null) => void;
  setActiveDrawerTab: (tab: DrawerTab) => void;
  toggleDrawerCollapsed: () => void;

  // Paso 4 & batch test actions
  addTestCase: () => void;
  selectTestCase: (id: string) => void;
  deleteTestCase: (id: string) => void;
  setTestCaseExpected: (id: string, expectedOutput: string) => void;
  runAllTestCases: () => Promise<void>;
  applyGeneratedTestCase: (kind: TestCaseKind) => void;
  togglePredictMode: () => void;
  clearPendingPrediction: () => void;
  recordPredictionResult: (wasCorrect: boolean) => void;
  toggleVersusMode: () => void;
  restoreSharedState: (shared: {
    l: Language;
    c: string;
    i: string;
    s: number;
    p: string;
  }) => Promise<void>;
}

export const useWorkbenchStore = create<WorkbenchState>()(
  persist(
    (set, get) => ({
      limits: DEFAULT_LIMITS,
      setLimits: limits => set({ limits: normalizeLimits(limits) }),
      strictIntOverflow: false,
      setStrictIntOverflow: (strictIntOverflow) => set({ strictIntOverflow }),
      savedCases: {},
      sharedBackup: null,
      closeShared: () => {
        const backup = get().sharedBackup;
        if (backup) {
          if (backup.language !== 'python') workbenchRunner.releasePython();
          set({ ...backup, ...invalidate(), sharedBackup: null, sharedStep: undefined, versusMode: false, batchResults: {} });
        }
      },
      language: 'cpp',
      locale: 'es',
      theme: 'dark',
      selectedPresetId: defaultCppPreset.id,
      code: defaultCppPreset.code,
      stdin: defaultCppPreset.stdin,
      drafts: {
        cpp: { ...DEFAULT_DRAFTS.cpp },
        python: { ...DEFAULT_DRAFTS.python },
      },
      testCases: DEFAULT_TEST_CASES.map((tc) => ({ ...tc })),
      activeTestCaseId: 'tc_1',
      focusMode: true,
      codeViewMode: 'full',
      playSpeed: 1,
      layout: { ...DEFAULT_LAYOUT },
      activeDrawerTab: 'variables',
      drawerCollapsed: false,

      trace: null,
      isStale: false,
      isRunning: false,
      pyodideStatus: 'idle',
      pyodideError: null,
      stepIndex: 0,
      isPlaying: false,
      maximizedPanel: null,
      breakpoints: [],
      pinnedVars: [],
      hiddenVars: [],
      viewOverrides: {},
      watchExprs: [],
      conditionalBreakpoint: '',
      batchResults: {},
      isRunningBatch: false,
      toast: null,

      predictMode: false,
      pendingPredictionStep: null,
      predictStats: { correct: 0, total: 0 },
      versusMode: false,

      runTrace: async (targetStepIndex) => {
        const { language, code, stdin, limits, strictIntOverflow, sharedStep } = get();
        const id = ++generation;
        targetStepIndex ??= sharedStep;
        set({
          isRunning: true,
          isPlaying: false,
          pyodideError: null,
          pendingPredictionStep: null,
        });

        const payload = await workbenchRunner.run(
          language,
          code,
          stdin,
          limits,
          (status, message) => {
            if (id === generation) {
              set({
                pyodideStatus: status,
                pyodideError: status === 'error' ? message ?? null : null,
              });
            }
          },
          { strictIntOverflow }
        );
        if (id !== generation) return;

        const maxIdx = Math.max(0, payload.steps.length - 1);
        const nextStep =
          targetStepIndex !== undefined
            ? Math.max(0, Math.min(targetStepIndex, maxIdx))
            : 0;

        set({
          sharedStep: undefined,
          trace: payload,
          isStale: false,
          isRunning: false,
          stepIndex: nextStep,
          isPlaying: false,
        });
      },

      stopTrace: () => {
        generation++;
        workbenchRunner.cancel();
        set((s) => ({
          isRunning: false,
          isPlaying: false,
          pyodideStatus: s.language === 'python' ? 'idle' : s.pyodideStatus,
        }));
      },

      selectPreset: (presetId) => {
        const { language, drafts, testCases, activeTestCaseId } = get();
        const catalog = language === 'python' ? PYTHON_PRESETS : CPP_PRESETS;
        const preset = catalog.find((p) => p.id === presetId);
        if (!preset) return;
        const nextTestCases = testCases.map((tc) =>
          tc.id === activeTestCaseId ? { ...tc, stdin: preset.stdin } : tc
        );
        set({
          ...invalidate(),
          selectedPresetId: preset.id,
          code: preset.code,
          stdin: preset.stdin,
          testCases: nextTestCases,
          drafts: {
            ...drafts,
            [language]: {
              selectedPresetId: preset.id,
              code: preset.code,
              stdin: preset.stdin,
            },
          },
          breakpoints: [],
          pinnedVars: [],
          hiddenVars: [],
          viewOverrides: {},
          maximizedPanel: null,
          isPlaying: false,
          pendingPredictionStep: null,
        });
        void get().runTrace();
      },

      setCode: (code) =>
        set((s) => ({
          ...markStale(Boolean(s.trace)),
          batchResults: {},
          code,
          drafts: {
            ...s.drafts,
            [s.language]: {
              selectedPresetId: s.selectedPresetId,
              code,
              stdin: s.stdin,
            },
          },
        })),

      setStdin: (stdin) =>
        set((s) => ({
          ...markStale(Boolean(s.trace)),
          stdin,
          testCases: s.testCases.map((tc) =>
            tc.id === s.activeTestCaseId ? { ...tc, stdin } : tc
          ),
          drafts: {
            ...s.drafts,
            [s.language]: {
              selectedPresetId: s.selectedPresetId,
              code: s.code,
              stdin,
            },
          },
        })),

      setLanguage: (nextLang) => {
        const { language, selectedPresetId, code, stdin, drafts, testCases, activeTestCaseId } = get();
        if (nextLang === language) return;

        if (nextLang === 'cpp') {
          workbenchRunner.releasePython();
        }
        const reset = invalidate();

        const updatedDrafts: Record<Language, LanguageDraft> = {
          cpp: drafts?.cpp ? { ...drafts.cpp } : { ...DEFAULT_DRAFTS.cpp },
          python: drafts?.python ? { ...drafts.python } : { ...DEFAULT_DRAFTS.python },
        };
        updatedDrafts[language] = { selectedPresetId, code, stdin };
        const nextDraft = updatedDrafts[nextLang] ?? DEFAULT_DRAFTS[nextLang];

        set({
          language: nextLang,
          selectedPresetId: nextDraft.selectedPresetId,
          code: nextDraft.code,
          stdin: nextDraft.stdin,
          ...reset,
          batchResults: {},
          savedCases: { ...get().savedCases, [language]: { testCases, activeTestCaseId } },
          ...(get().savedCases[nextLang] ?? {
            testCases: [{ id: 'tc_1', name: 'Test 1', stdin: nextDraft.stdin }],
            activeTestCaseId: 'tc_1',
          }),
          drafts: updatedDrafts,
          breakpoints: [],
          pinnedVars: [],
          hiddenVars: [],
          viewOverrides: {},
          maximizedPanel: null,
          pyodideError: null,
        });

        if (!get().sharedBackup) void get().runTrace();
      },

      setLocale: (locale) => set({ locale }),
      toggleTheme: () =>
        set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
      toggleFocusMode: () => set((s) => ({ focusMode: !s.focusMode })),
      setCodeViewMode: (codeViewMode) => set({ codeViewMode }),
      setPlaySpeed: (playSpeed) => set({ playSpeed }),
      setIsPlaying: (isPlaying) => set({ isPlaying }),
      togglePlay: () =>
        set((s) => {
          const total = s.trace?.steps.length ?? 0;
          if (total <= 1) return { isPlaying: false };
          if (!s.isPlaying && s.stepIndex >= total - 1) {
            return { stepIndex: 0, isPlaying: true, pendingPredictionStep: null };
          }
          return { isPlaying: !s.isPlaying, pendingPredictionStep: null };
        }),

      setStepIndex: (index) =>
        set((s) => {
          const max = Math.max(0, (s.trace?.steps.length ?? 1) - 1);
          return {
            isPlaying: false,
            pendingPredictionStep: null,
            stepIndex: Math.max(0, Math.min(index, max)),
          };
        }),

      advancePlaybackStep: (breakpoints) =>
        set((s) => {
          if (!s.isPlaying || !s.trace || s.trace.steps.length === 0) {
            return { isPlaying: false };
          }
          const max = s.trace.steps.length - 1;
          if (s.stepIndex >= max) {
            return { isPlaying: false };
          }
          const next = Math.min(max, s.stepIndex + 1);
          const nextLine = s.trace.steps[next]?.line;
          const hitBp = Boolean(nextLine && breakpoints.has(nextLine));
          return {
            stepIndex: next,
            isPlaying: next < max && !hitBp,
          };
        }),

      stepForward: () => {
        const { trace, stepIndex, predictMode, pendingPredictionStep, locale } = get();
        const max = Math.max(0, (trace?.steps.length ?? 1) - 1);
        if (stepIndex >= max) return;

        if (predictMode && pendingPredictionStep !== stepIndex) {
          const prompt = buildPredictionPrompt(trace, stepIndex, locale);
          if (prompt) {
            set({ isPlaying: false, pendingPredictionStep: stepIndex });
            return;
          }
        }

        set({
          isPlaying: false,
          pendingPredictionStep: null,
          stepIndex: Math.min(max, stepIndex + 1),
        });
      },

      stepBackward: () =>
        set((s) => ({
          isPlaying: false,
          pendingPredictionStep: null,
          stepIndex: Math.max(0, s.stepIndex - 1),
        })),

      stepOver: () => {
        const { trace, stepIndex } = get();
        if (!trace || trace.steps.length === 0) return;
        const resolved = resolveStepState(trace, stepIndex);
        if (!resolved) return;
        const baseDepth = resolved.callStack.length;
        for (let i = stepIndex + 1; i < trace.steps.length; i++) {
          const st = resolveStepState(trace, i);
          if (st && st.callStack.length <= baseDepth) {
            set({ isPlaying: false, pendingPredictionStep: null, stepIndex: i });
            return;
          }
        }
        set({
          isPlaying: false,
          pendingPredictionStep: null,
          stepIndex: trace.steps.length - 1,
        });
      },

      jumpToNextBreakpoint: () => {
        const { trace, stepIndex, breakpoints } = get();
        if (!trace || breakpoints.length === 0) return;
        const bpSet = new Set(breakpoints);
        for (let i = stepIndex + 1; i < trace.steps.length; i++) {
          if (bpSet.has(trace.steps[i].line)) {
            set({ isPlaying: false, pendingPredictionStep: null, stepIndex: i });
            return;
          }
        }
      },

      jumpToNextWrite: (varName, direction = 'next') => {
        const { trace, stepIndex } = get();
        if (!trace || trace.steps.length === 0) return false;
        if (direction === 'prev') {
          for (let i = stepIndex - 1; i >= 0; i--) {
            if (trace.steps[i].mutations.some((m) => m.variableName === varName)) {
              set({ isPlaying: false, pendingPredictionStep: null, stepIndex: i });
              return true;
            }
          }
          return false;
        }
        for (let i = stepIndex + 1; i < trace.steps.length; i++) {
          if (trace.steps[i].mutations.some((m) => m.variableName === varName)) {
            set({ isPlaying: false, pendingPredictionStep: null, stepIndex: i });
            return true;
          }
        }
        return false;
      },

      jumpToCondition: (exprArg) => {
        const { trace, stepIndex, conditionalBreakpoint } = get();
        const expr = (exprArg ?? conditionalBreakpoint).trim();
        if (!trace || !expr) return null;
        for (let i = stepIndex + 1; i < trace.steps.length; i++) {
          const resolved = resolveStepState(trace, i);
          const ev = evaluateWatchExpression(expr, trace, resolved);
          if (ev.ok && ev.truthy) {
            set({ isPlaying: false, pendingPredictionStep: null, stepIndex: i });
            return i;
          }
        }
        return null;
      },

      addWatchExpr: (expr) =>
        set((s) => {
          const clean = expr.trim();
          if (!clean || s.watchExprs.includes(clean)) return s;
          return { watchExprs: [...s.watchExprs, clean] };
        }),

      removeWatchExpr: (expr) =>
        set((s) => ({
          watchExprs: s.watchExprs.filter((w) => w !== expr),
        })),

      setConditionalBreakpoint: (conditionalBreakpoint) => set({ conditionalBreakpoint }),

      showToast: (message, kind = 'info') => {
        const id = ++toastSeq;
        set({ toast: { id, message, kind } });
        setTimeout(() => {
          if (get().toast?.id === id) set({ toast: null });
        }, 3600);
      },

      clearToast: () => set({ toast: null }),

      toggleBreakpoint: (lineNum) =>
        set((s) => {
          const exists = s.breakpoints.includes(lineNum);
          return {
            breakpoints: exists
              ? s.breakpoints.filter((b) => b !== lineNum)
              : [...s.breakpoints, lineNum],
          };
        }),

      togglePin: (varName) =>
        set((s) => {
          const exists = s.pinnedVars.includes(varName);
          return {
            pinnedVars: exists
              ? s.pinnedVars.filter((v) => v !== varName)
              : [...s.pinnedVars, varName],
          };
        }),

      toggleHide: (varName) =>
        set((s) => {
          const exists = s.hiddenVars.includes(varName);
          return {
            hiddenVars: exists
              ? s.hiddenVars.filter((v) => v !== varName)
              : [...s.hiddenVars, varName],
          };
        }),

      setViewOverride: (varName, mode) =>
        set((s) => ({
          viewOverrides: { ...s.viewOverrides, [varName]: mode },
        })),

      setLayoutPct: (key, value) =>
        set((s) => ({
          layout: { ...s.layout, [key]: value },
        })),

      resetLayoutPct: (key) =>
        set((s) => ({
          layout: { ...s.layout, [key]: DEFAULT_LAYOUT[key] },
        })),

      toggleMaximize: (panelId) =>
        set((s) => ({
          maximizedPanel:
            panelId === null ? null : s.maximizedPanel === panelId ? null : panelId,
        })),

      setActiveDrawerTab: (activeDrawerTab) =>
        set({ activeDrawerTab, drawerCollapsed: false }),

      toggleDrawerCollapsed: () =>
        set((s) => ({ drawerCollapsed: !s.drawerCollapsed })),

      addTestCase: () =>
        set((s) => {
          let nextNum = 1;
          while (s.testCases.some(tc => tc.name === 'Test ' + nextNum)) nextNum++;
          const id = `tc_${Date.now()}_${nextNum}`;
          const nextItem: TestCaseItem = {
            id,
            name: `Test ${nextNum}`,
            stdin: '',
          };
          return {
            ...invalidate(),
            drafts: { ...s.drafts, [s.language]: { ...s.drafts[s.language], stdin: '' } },
            testCases: [...s.testCases, nextItem],
            activeTestCaseId: id,
            stdin: '',
          };
        }),

      selectTestCase: (id) => {
        const { testCases } = get();
        const found = testCases.find((tc) => tc.id === id);
        if (!found) return;
        set((s) => ({
          ...invalidate(),
          activeTestCaseId: found.id,
          stdin: found.stdin,
          drafts: {
            ...s.drafts,
            [s.language]: {
              selectedPresetId: s.selectedPresetId,
              code: s.code,
              stdin: found.stdin,
            },
          },
        }));
        if (!get().sharedBackup) void get().runTrace();
      },

      deleteTestCase: (id) =>
        set((s) => {
          if (s.testCases.length <= 1) return s;
          const filtered = s.testCases.filter((tc) => tc.id !== id);
          const nextActive =
            s.activeTestCaseId === id ? filtered[0] : filtered.find((t) => t.id === s.activeTestCaseId) ?? filtered[0];
          return {
            ...(nextActive.id !== s.activeTestCaseId ? invalidate() : {}),
            drafts: { ...s.drafts, [s.language]: { ...s.drafts[s.language], stdin: nextActive.stdin } },
            testCases: filtered,
            activeTestCaseId: nextActive.id,
            stdin: nextActive.stdin,
          };
        }),

      setTestCaseExpected: (id, expectedOutput) =>
        set((s) => ({
          testCases: s.testCases.map((tc) =>
            tc.id === id ? { ...tc, expectedOutput } : tc
          ),
        })),

      runAllTestCases: async () => {
        const { language, code, testCases, limits, strictIntOverflow } = get();
        if (testCases.length === 0) return;
        set({ isRunningBatch: true, batchResults: {} });
        const results: Record<string, BatchTestResult> = {};
        const normalizeOut = (s: string) =>
          s
            .replace(/\r\n/g, '\n')
            .split('\n')
            .map((l) => l.trimEnd())
            .join('\n')
            .trim();

        for (const tc of testCases) {
          const payload = await batchRunner.run(
            language,
            code,
            tc.stdin,
            limits,
            undefined,
            { strictIntOverflow }
          );
          const actual = payload.fullStdout;
          const hasExpected = Boolean(tc.expectedOutput && tc.expectedOutput.trim().length > 0);
          let status: BatchTestResult['status'];
          if (payload.status !== 'ok') {
            status = 'ERR';
          } else if (hasExpected) {
            status =
              normalizeOut(actual) === normalizeOut(tc.expectedOutput!) ? 'AC' : 'WA';
          } else {
            status = 'OK';
          }
          results[tc.id] = {
            status,
            actual,
            steps: payload.steps.length,
            timeMs: payload.metadata.executionTimeMs,
            errorMessage:
              payload.runtimeError?.message ??
              payload.compileErrors?.[0]?.message ??
              (payload.status !== 'ok' ? payload.status : undefined),
          };
          set({ batchResults: { ...results } });
        }
        set({ isRunningBatch: false });
      },

      applyGeneratedTestCase: (kind) => {
        const generated = generateCpTestCase(kind);
        get().setStdin(generated);
        if (!get().sharedBackup) void get().runTrace();
      },

      togglePredictMode: () =>
        set((s) => ({
          predictMode: !s.predictMode,
          pendingPredictionStep: null,
          isPlaying: false,
        })),

      clearPendingPrediction: () =>
        set((s) => {
          const max = Math.max(0, (s.trace?.steps.length ?? 1) - 1);
          return {
            pendingPredictionStep: null,
            stepIndex: Math.min(max, s.stepIndex + 1),
          };
        }),

      recordPredictionResult: (wasCorrect) =>
        set((s) => {
          const max = Math.max(0, (s.trace?.steps.length ?? 1) - 1);
          return {
            pendingPredictionStep: null,
            predictStats: {
              correct: s.predictStats.correct + (wasCorrect ? 1 : 0),
              total: s.predictStats.total + 1,
            },
            stepIndex: Math.min(max, s.stepIndex + 1),
          };
        }),

      toggleVersusMode: () =>
        set((s) => ({
          versusMode: !s.versusMode,
          isPlaying: false,
          maximizedPanel: null,
        })),

      restoreSharedState: async (shared) => {
        const { drafts, testCases, activeTestCaseId } = get();
        const backup = get().sharedBackup ?? workspace(get());
        const updatedDrafts: Record<Language, LanguageDraft> = {
          cpp: drafts?.cpp ? { ...drafts.cpp } : { ...DEFAULT_DRAFTS.cpp },
          python: drafts?.python ? { ...drafts.python } : { ...DEFAULT_DRAFTS.python },
        };
        updatedDrafts[shared.l] = {
          selectedPresetId: shared.p,
          code: shared.c,
          stdin: shared.i,
        };
        set({
          ...invalidate(),
          sharedBackup: backup,
          sharedStep: shared.s,
          codeViewMode: 'full',
          breakpoints: [], pinnedVars: [], hiddenVars: [], viewOverrides: {},
          language: shared.l,
          selectedPresetId: shared.p,
          code: shared.c,
          stdin: shared.i,
          testCases: testCases.map((tc) =>
            tc.id === activeTestCaseId ? { ...tc, stdin: shared.i } : tc
          ),
          drafts: updatedDrafts,
          versusMode: false,
          maximizedPanel: null,
          isPlaying: false,
        });
      },
    }),
    {
      name: 'visualmania_workbench_v1',
      storage: debouncedStorage,
      partialize: (state) => ({
        ...(state.sharedBackup ?? workspace(state)),
        limits: state.limits,
        strictIntOverflow: state.strictIntOverflow,
        locale: state.locale,
        theme: state.theme,
        focusMode: state.focusMode,
        codeViewMode: state.codeViewMode,
        playSpeed: state.playSpeed,
        layout: state.layout,
        activeDrawerTab: state.activeDrawerTab,
        drawerCollapsed: state.drawerCollapsed,
      }),
      merge: (persisted, current) => {
        const p = (persisted as Partial<WorkbenchState>) || {};
        const validTab: DrawerTab =
          p.activeDrawerTab === 'variables' ||
          p.activeDrawerTab === 'stdin' ||
          p.activeDrawerTab === 'stdout' ||
          p.activeDrawerTab === 'watch'
            ? p.activeDrawerTab
            : 'variables';
        return {
          ...current,
          ...p,
          limits: normalizeLimits(p.limits),
          sharedBackup: null,
          drafts: {
            cpp: p.drafts?.cpp ?? { ...DEFAULT_DRAFTS.cpp },
            python: p.drafts?.python ?? { ...DEFAULT_DRAFTS.python },
          },
          testCases:
            Array.isArray(p.testCases) && p.testCases.length > 0
              ? p.testCases
              : DEFAULT_TEST_CASES.map((tc) => ({ ...tc })),
          activeTestCaseId: p.activeTestCaseId ?? 'tc_1',
          layout: {
            ...DEFAULT_LAYOUT,
            ...(p.layout ?? {}),
          },
          activeDrawerTab: validTab,
          drawerCollapsed: typeof p.drawerCollapsed === 'boolean' ? p.drawerCollapsed : false,
        };
      },
    }
  )
);
