import { saveRun } from '../utils/runHistory';
import { t } from '../i18n';
import { create } from 'zustand';
import { type StateStorage, createJSONStorage, persist } from 'zustand/middleware';
import { evaluateWatchExpression } from '../analysis/watchEval';
import { buildPredictionPrompt } from '../analysis/predictionPrompt';
import { CPP_PRESETS } from '../presets/cppPresets';
import { PYTHON_PRESETS } from '../presets/pythonPresets';
import type {
  CodeViewMode,
  Language,
  Locale,
  ThemeMode,
  TracePayload,
} from '../types/trace';
import { clearStepCache, getStepLine, isDisplayReady, pinDisplay, prepareDisplay, resolveStepState } from '../types/traceHelpers';
import { attachTraceZram } from '../types/traceZram';
import { type TestCaseKind, generateCpTestCase } from '../utils/testCaseGen';
import { type PyodideStatus, createTraceRunner, workbenchRunner } from '../workers/traceClient';
import { DEFAULT_LIMITS, normalizeLimits, type TraceLimits } from '../engines/limits';

let generation = 0;
let stepJumpSeq = 0;
let toastSeq = 0;
const batchRunner = createTraceRunner();

function invalidate(prevTrace?: TracePayload | null) {
  generation++;
  stepJumpSeq++;
  workbenchRunner.cancel();
  prevTrace?.zram?.dispose();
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
  stepJumpSeq++;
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
  exerciseId?: string;
  language: Language;
  drafts: Record<Language, LanguageDraft>;
  savedCases: Partial<Record<Language, Cases>>;
};
function workspace(s: WorkbenchState): Workspace {
  const { exerciseId, language, code, stdin, selectedPresetId, drafts, testCases, activeTestCaseId, savedCases } = s;
  return { exerciseId, language, code, stdin, selectedPresetId, drafts, testCases, activeTestCaseId, savedCases };
}

export interface WorkbenchState {
  limits: TraceLimits;
  setLimits: (limits: TraceLimits) => void;
  strictIntOverflow: boolean;
  setStrictIntOverflow: (enabled: boolean) => void;
  interactiveStdinMode: boolean;
  interactiveBuffer: string;
  interactiveEofClosed: boolean;
  setInteractiveStdinMode: (enabled: boolean) => void;
  submitInteractiveLine: (line: string) => Promise<void>;
  closeInteractiveEof: () => Promise<void>;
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
  mascotEnabled: boolean;
  compilerOnlyMode: boolean;
  isCustomCode: boolean;

  // Actions
  runTrace: (targetStepIndex?: number) => Promise<void>;
  stopTrace: () => void;
  selectPreset: (presetId: string) => void;
  exerciseId?: string;
  loadOieLesson: (lesson: { exerciseId?: string; id: string; code: string; stdin: string; expectedOutput?: string; interactive?: boolean; cases?: Array<{ name: string; stdin: string; expectedOutput?: string }> }) => void;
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
  jumpToCondition: (expr?: string) => Promise<number | null>;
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
  reclaimBackgroundMemory: (reclaimWorkers?: boolean) => void;

  // Paso 4 & batch test actions
  addTestCase: () => void;
  selectTestCase: (id: string) => void;
  deleteTestCase: (id: string) => void;
  setTestCaseExpected: (id: string, expectedOutput: string) => void;
  runAllTestCases: (examples?: TestCaseItem[]) => Promise<void>;
  applyGeneratedTestCase: (kind: TestCaseKind) => void;
  togglePredictMode: () => void;
  clearPendingPrediction: () => void;
  recordPredictionResult: (wasCorrect: boolean) => void;
  toggleVersusMode: () => void;
  toggleMascot: () => void;
  setCompilerOnlyMode: (enabled: boolean) => void;
  toggleCompilerOnlyMode: () => void;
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
    (set, get) => {
      let pending: { seq: number; target: number } | null = null;
      const requestedStep = () => pending?.seq === stepJumpSeq
        ? pending.target : get().stepIndex;

      const loadFailed = (seq: number, trace: TracePayload) => {
        if (seq !== stepJumpSeq || get().trace !== trace) return;
        pending = null;
        set({ isPlaying: false, pendingPredictionStep: null });
        get().showToast(t(get().locale, 'timeline.pageError'), 'warn');
      };

      const navigateToStep = (target: number, play = false) => {
        // Even a synchronous jump supersedes every outstanding read.
        const seq = ++stepJumpSeq;
        pending = null;
        const { trace } = get();
        if (!trace || trace.steps.length === 0) {
          set({ isPlaying: false, pendingPredictionStep: null, stepIndex: 0 });
          return;
        }
        const max = trace.steps.length - 1;
        const clamped = Math.max(0, Math.min(Math.trunc(target) || 0, max));
        const commit = (previous: ReturnType<typeof resolveStepState> = null) => {
          if (seq !== stepJumpSeq || get().trace !== trace) return;
          if (!trace.steps[clamped]) return loadFailed(seq, trace);
          pending = null;
          pinDisplay(trace, clamped, previous);
          set({ isPlaying: play, pendingPredictionStep: null, stepIndex: clamped });
        };
        if (isDisplayReady(trace, clamped)) {
          commit();
          return;
        }
        pending = { seq, target: clamped };
        set({ isPlaying: play, pendingPredictionStep: null });
        void prepareDisplay(trace, clamped).then(commit, () => loadFailed(seq, trace));
      };

      return {
      limits: DEFAULT_LIMITS,
      setLimits: limits => set({ limits: normalizeLimits(limits) }),
      strictIntOverflow: false,
      setStrictIntOverflow: (strictIntOverflow) => set({ strictIntOverflow }),
      interactiveStdinMode: false,
      interactiveBuffer: '',
      interactiveEofClosed: false,
      setInteractiveStdinMode: (enabled) => {
        set({
          interactiveStdinMode: enabled,
          interactiveBuffer: '',
          interactiveEofClosed: false,
          isPlaying: false,
        });
        if (!get().sharedBackup) void get().runTrace();
      },
      submitInteractiveLine: async (line) => {
        const nextBuf = get().interactiveBuffer + line + '\n';
        set({ interactiveBuffer: nextBuf, interactiveEofClosed: false });
        await get().runTrace();
      },
      closeInteractiveEof: async () => {
        set({ interactiveEofClosed: true });
        await get().runTrace();
      },
      savedCases: {},
      sharedBackup: null,
      closeShared: () => {
        const backup = get().sharedBackup;
        if (backup) {
          if (backup.language !== 'python') workbenchRunner.releasePython();
          set({ ...backup, ...invalidate(get().trace), sharedBackup: null, sharedStep: undefined, versusMode: false, batchResults: {} });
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
      mascotEnabled: false,
      compilerOnlyMode: false,
      isCustomCode: false,

      runTrace: async (targetStepIndex) => {
        const {
          language,
          code,
          stdin,
          limits,
          strictIntOverflow,
          sharedStep,
          interactiveStdinMode,
          interactiveBuffer,
          interactiveEofClosed,
          compilerOnlyMode,
        } = get();
        const effectiveStdin = interactiveStdinMode ? interactiveBuffer : stdin;
        if (!get().sharedBackup) saveRun(language, code, effectiveStdin, get().exerciseId);
        const id = ++generation;
        stepJumpSeq++;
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
          effectiveStdin,
          limits,
          (status, message) => {
            if (id === generation) {
              set({
                pyodideStatus: status,
                pyodideError: status === 'error' ? message ?? null : null,
              });
            }
          },
          {
            strictIntOverflow,
            interactiveStdinMode,
            eofClosed: interactiveEofClosed,
            outputOnly: compilerOnlyMode,
          }
        );
        if (id !== generation) {
          payload.zram?.dispose();
          return;
        }

        const maxIdx = Math.max(0, payload.steps.length - 1);
        const nextStep =
          payload.status === 'waiting_for_input' && targetStepIndex === undefined
            ? maxIdx
            : targetStepIndex !== undefined
            ? Math.max(0, Math.min(targetStepIndex, maxIdx))
            : 0;

        let previous = null;
        if (payload.zram && !isDisplayReady(payload, nextStep)) {
          try {
            previous = await prepareDisplay(payload, nextStep);
          } catch {
            payload.zram.dispose();
            if (id === generation) {
              set({ isRunning: false, isStale: true });
              get().showToast(t(get().locale, 'timeline.pageError'), 'warn');
            }
            return;
          }
          if (id !== generation) {
            payload.zram.dispose();
            return;
          }
        }
        pinDisplay(payload, nextStep, previous);
        get().trace?.zram?.dispose();

        set((s) => ({
          sharedStep: undefined,
          trace: payload,
          isStale: false,
          isRunning: false,
          stepIndex: nextStep,
          isPlaying: false,
          ...(payload.status === 'waiting_for_input'
            ? { activeDrawerTab: 'stdin' as DrawerTab, drawerCollapsed: false }
            : { activeDrawerTab: s.activeDrawerTab }),
        }));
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

      loadOieLesson: ({ exerciseId, id, code, stdin, expectedOutput, interactive = false, cases }) => {
        const { trace, drafts } = get();
        const builtCases: TestCaseItem[] = cases && cases.length > 0
          ? cases.map((c, i) => ({ id: 'tc_' + (i + 1), name: c.name, stdin: c.stdin, ...(c.expectedOutput ? { expectedOutput: c.expectedOutput } : {}) }))
          : [{ id: 'tc_1', name: 'Ejemplo OIE', stdin, ...(expectedOutput ? { expectedOutput } : {}) }];
        set({
          ...invalidate(trace),
          exerciseId, language: 'cpp', locale: 'es', selectedPresetId: id, code,
          stdin: builtCases[0].stdin, testCases: builtCases, activeTestCaseId: builtCases[0].id,
          interactiveStdinMode: interactive, interactiveBuffer: '', interactiveEofClosed: false,
          batchResults: {},
          drafts: { ...drafts, cpp: { selectedPresetId: id, code, stdin: builtCases[0].stdin } },
          breakpoints: [], pinnedVars: [], hiddenVars: [], viewOverrides: {},
          maximizedPanel: null, isPlaying: false, pendingPredictionStep: null,
          isCustomCode: false,
        });
        void get().runTrace();
      },

      selectPreset: (presetId) => {
        const { language, drafts, testCases, activeTestCaseId, trace } = get();
        const catalog = language === 'python' ? PYTHON_PRESETS : CPP_PRESETS;
        const preset = catalog.find((p) => p.id === presetId);
        if (!preset) return;
        const nextTestCases = testCases.map((tc) =>
          tc.id === activeTestCaseId ? { ...tc, stdin: preset.stdin } : tc
        );
        set({
          ...invalidate(trace),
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
          isCustomCode: false,
        });
        void get().runTrace();
      },

      setCode: (code) =>
        set((s) => ({
          ...markStale(Boolean(s.trace)),
          batchResults: {},
          code,
          isCustomCode: true,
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
        const { language, selectedPresetId, code, stdin, drafts, testCases, activeTestCaseId, trace } = get();
        if (nextLang === language) return;

        if (nextLang === 'cpp') {
          workbenchRunner.releasePython();
        }
        const reset = invalidate(trace);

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
      setIsPlaying: (isPlaying) => {
        stepJumpSeq++;
        pending = null;
        set({ isPlaying, pendingPredictionStep: null });
      },
      togglePlay: () => {
        const s = get();
        const total = s.trace?.steps.length ?? 0;
        if (total > 1 && !s.isPlaying && s.stepIndex >= total - 1) {
          navigateToStep(0, true);
        } else {
          s.setIsPlaying(total > 1 && !s.isPlaying);
        }
      },

      setStepIndex: (index) => navigateToStep(index),

      advancePlaybackStep: (breakpoints) => {
        const st = get();
        if (pending?.seq === stepJumpSeq) return;
        if (!st.isPlaying || !st.trace || st.trace.steps.length === 0) {
          if (st.isPlaying) set({ isPlaying: false });
          return;
        }
        const max = st.trace.steps.length - 1;
        if (st.stepIndex >= max) {
          set({ isPlaying: false });
          return;
        }
        const next = Math.min(max, st.stepIndex + 1);
        const nextLine = getStepLine(st.trace, next);
        const hitBp = Boolean(nextLine && breakpoints.has(nextLine));
        navigateToStep(next, next < max && !hitBp);
      },

      stepForward: () => {
        const { trace, stepIndex, predictMode, pendingPredictionStep, locale } = get();
        const max = Math.max(0, (trace?.steps.length ?? 1) - 1);
        if (!predictMode) {
          navigateToStep(requestedStep() + 1);
          return;
        }
        if (stepIndex >= max) return;

        if (predictMode && pendingPredictionStep !== stepIndex) {
          const nextIdx = stepIndex + 1;
          if (trace?.zram && !trace.zram.isStepHot(nextIdx)) {
            const seq = ++stepJumpSeq;
            set({ isPlaying: false });
            void trace.zram.ensureStepHot(nextIdx).then(() => {
              if (seq !== stepJumpSeq || get().trace !== trace) return;
              const prompt = buildPredictionPrompt(trace, stepIndex, locale);
              if (prompt) {
                set({ isPlaying: false, pendingPredictionStep: stepIndex });
              } else {
                navigateToStep(nextIdx);
              }
            }, () => loadFailed(seq, trace));
            return;
          }
          const prompt = buildPredictionPrompt(trace, stepIndex, locale);
          if (prompt) {
            stepJumpSeq++;
            set({ isPlaying: false, pendingPredictionStep: stepIndex });
            return;
          }
        }

        navigateToStep(stepIndex + 1);
      },

      stepBackward: () => navigateToStep(requestedStep() - 1),

      stepOver: () => {
        const { trace, stepIndex } = get();
        if (!trace || trace.steps.length === 0) return;

        const runAsyncFrom = (startStep: number, baseDepthArg: number | null) => {
          if (!trace.zram) return;
          const seq = ++stepJumpSeq;
          set({ isPlaying: false, pendingPredictionStep: null });
          void (async () => {
            let baseDepth = baseDepthArg;
            if (baseDepth === null) {
              if (!trace.zram!.isStepHot(stepIndex)) {
                await trace.zram!.ensureStepHot(stepIndex);
              }
              if (seq !== stepJumpSeq || get().trace !== trace) return;
              const initSt = resolveStepState(trace, stepIndex);
              if (!initSt) return;
              baseDepth = initSt.callStack.length;
            }
            for (let i = startStep; i < trace.steps.length; i++) {
              if (seq !== stepJumpSeq || get().trace !== trace) return;
              if (!trace.zram!.isStepHot(i)) {
                await trace.zram!.ensureStepHot(i);
                if (seq !== stepJumpSeq || get().trace !== trace) return;
              }
              const st = resolveStepState(trace, i);
              if (st && st.callStack.length <= baseDepth) {
                navigateToStep(i);
                return;
              }
            }
            if (seq === stepJumpSeq && get().trace === trace) {
              navigateToStep(trace.steps.length - 1);
            }
          })().catch(() => loadFailed(seq, trace));
        };

        const resolved = resolveStepState(trace, stepIndex);
        if (!resolved) {
          runAsyncFrom(stepIndex + 1, null);
          return;
        }
        const baseDepth = resolved.callStack.length;
        for (let i = stepIndex + 1; i < trace.steps.length; i++) {
          if (trace.zram && !trace.zram.isStepHot(i)) {
            runAsyncFrom(i, baseDepth);
            return;
          }
          const st = resolveStepState(trace, i);
          if (st && st.callStack.length <= baseDepth) {
            navigateToStep(i);
            return;
          }
        }
        navigateToStep(trace.steps.length - 1);
      },

      jumpToNextBreakpoint: () => {
        const { trace, stepIndex, breakpoints } = get();
        if (!trace || breakpoints.length === 0) return;
        const bpSet = new Set(breakpoints);
        for (let i = stepIndex + 1; i < trace.steps.length; i++) {
          if (bpSet.has(getStepLine(trace, i))) {
            navigateToStep(i);
            return;
          }
        }
      },

      jumpToNextWrite: (varName, direction = 'next') => {
        const { trace, stepIndex } = get();
        if (!trace || trace.steps.length === 0) return false;
        const n = trace.steps.length;

        const runAsyncWrite = (startIdx: number): boolean => {
          const zram = trace.zram;
          if (!zram) return false;
          const ps = zram.pageSize;
          const step = direction === 'prev' ? -1 : 1;
          let hasCandidate = false;
          for (let j = startIdx; j >= 0 && j < n; j += step) {
            const pIdx = Math.floor(j / ps);
            if (!zram.isPageHot(pIdx)) {
              if (zram.pageHasVarMutation(pIdx, varName)) {
                hasCandidate = true;
                break;
              }
              j = direction === 'prev' ? pIdx * ps : Math.min(n - 1, (pIdx + 1) * ps - 1);
            } else if (trace.steps[j]?.mutations.some((m) => m.variableName === varName)) {
              hasCandidate = true;
              break;
            }
          }
          if (!hasCandidate) return false;

          const seq = ++stepJumpSeq;
          set({ isPlaying: false, pendingPredictionStep: null });
          void (async () => {
            for (let j = startIdx; j >= 0 && j < n; j += step) {
              if (seq !== stepJumpSeq || get().trace !== trace) return;
              const pIdx = Math.floor(j / ps);
              if (!zram.isPageHot(pIdx)) {
                if (!zram.pageHasVarMutation(pIdx, varName)) {
                  j = direction === 'prev' ? pIdx * ps : Math.min(n - 1, (pIdx + 1) * ps - 1);
                  continue;
                }
                await zram.ensureStepHot(j);
                if (seq !== stepJumpSeq || get().trace !== trace) return;
              }
              if (trace.steps[j]?.mutations.some((m) => m.variableName === varName)) {
                navigateToStep(j);
                return;
              }
            }
          })().catch(() => loadFailed(seq, trace));
          return true;
        };

        if (direction === 'prev') {
          for (let i = stepIndex - 1; i >= 0; i--) {
            if (trace.zram && !trace.zram.isStepHot(i)) {
              const pIdx = Math.floor(i / trace.zram.pageSize);
              if (!trace.zram.pageHasVarMutation(pIdx, varName)) {
                i = pIdx * trace.zram.pageSize;
                continue;
              }
              return runAsyncWrite(i);
            }
            if (trace.steps[i]?.mutations.some((m) => m.variableName === varName)) {
              navigateToStep(i);
              return true;
            }
          }
          return false;
        }
        for (let i = stepIndex + 1; i < n; i++) {
          if (trace.zram && !trace.zram.isStepHot(i)) {
            const pIdx = Math.floor(i / trace.zram.pageSize);
            if (!trace.zram.pageHasVarMutation(pIdx, varName)) {
              i = Math.min(n - 1, (pIdx + 1) * trace.zram.pageSize - 1);
              continue;
            }
            return runAsyncWrite(i);
          }
          if (trace.steps[i]?.mutations.some((m) => m.variableName === varName)) {
            navigateToStep(i);
            return true;
          }
        }
        return false;
      },

      jumpToCondition: async (exprArg) => {
        const { trace, stepIndex, conditionalBreakpoint } = get();
        const expr = (exprArg ?? conditionalBreakpoint).trim();
        if (!trace || !expr) return null;
        const seq = ++stepJumpSeq;
        let stoppedPlayback = false;
        for (let i = stepIndex + 1; i < trace.steps.length; i++) {
          if (seq !== stepJumpSeq || get().trace !== trace) return null;
          if (trace.zram && !trace.zram.isStepHot(i)) {
            if (!stoppedPlayback) {
              stoppedPlayback = true;
              set({ isPlaying: false, pendingPredictionStep: null });
            }
            try {
              await trace.zram.ensureStepHot(i);
            } catch {
              loadFailed(seq, trace);
              return null;
            }
            if (seq !== stepJumpSeq || get().trace !== trace) return null;
          }
          const resolved = resolveStepState(trace, i);
          const ev = evaluateWatchExpression(expr, trace, resolved);
          if (ev.ok && ev.truthy) {
            navigateToStep(i);
            return i;
          }
        }
        return null;
      },

      reclaimBackgroundMemory: (reclaimWorkers = true) => {
        clearStepCache();
        if (reclaimWorkers) {
          workbenchRunner.reclaimIdleMemory();
          batchRunner.reclaimIdleMemory();
        }
        const { trace, stepIndex } = get();
        if (!trace || trace.steps.length < 64) return;
        const zram =
          trace.zram ??
          attachTraceZram(trace, {
            minSteps: 64,
            keepStepIndex: stepIndex,
            autoCompress: false,
          });
        if (zram) {
          void zram.compressAllCold(stepIndex, 1);
        }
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
            ...invalidate(s.trace),
            drafts: { ...s.drafts, [s.language]: { ...s.drafts[s.language], stdin: '' } },
            testCases: [...s.testCases, nextItem],
            activeTestCaseId: id,
            stdin: '',
          };
        }),

      selectTestCase: (id) => {
        const { testCases, trace } = get();
        const found = testCases.find((tc) => tc.id === id);
        if (!found) return;
        set((s) => ({
          ...invalidate(trace),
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
            ...(nextActive.id !== s.activeTestCaseId ? invalidate(s.trace) : {}),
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

      runAllTestCases: async (examples) => {
        const { language, code, limits, strictIntOverflow, exerciseId, sharedBackup } = get();
        const testCases = examples ?? get().testCases;
        if (get().isRunningBatch) return;
        if (!sharedBackup) saveRun(language, code, get().stdin, exerciseId);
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
          if (get().code !== code || get().language !== language || get().exerciseId !== exerciseId ||
              get().sharedBackup !== sharedBackup || (!examples && get().testCases !== testCases)) {
            payload.zram?.dispose();
            set({ batchResults: {} });
            break;
          }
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
          payload.zram?.dispose();
          set({ batchResults: { ...results } });
        }
        batchRunner.reclaimIdleMemory();
        set({ isRunningBatch: false });
      },

      applyGeneratedTestCase: (kind) => {
        const generated = generateCpTestCase(kind);
        get().setStdin(generated);
        if (!get().sharedBackup) void get().runTrace();
      },

      togglePredictMode: () => {
        stepJumpSeq++;
        set((s) => ({
          predictMode: !s.predictMode,
          pendingPredictionStep: null,
          isPlaying: false,
        }));
      },

      clearPendingPrediction: () => {
        const nextIdx = get().stepIndex + 1;
        set({ pendingPredictionStep: null });
        navigateToStep(nextIdx);
      },

      recordPredictionResult: (wasCorrect) => {
        const { predictStats, stepIndex } = get();
        set({
          pendingPredictionStep: null,
          predictStats: {
            correct: predictStats.correct + (wasCorrect ? 1 : 0),
            total: predictStats.total + 1,
          },
        });
        navigateToStep(stepIndex + 1);
      },

      toggleVersusMode: () =>
        set((s) => ({
          versusMode: !s.versusMode,
          compilerOnlyMode: !s.versusMode ? false : s.compilerOnlyMode,
          isPlaying: false,
          maximizedPanel: null,
        })),

      toggleMascot: () =>
        set((s) => ({
          mascotEnabled: !s.mascotEnabled,
        })),

      setCompilerOnlyMode: (enabled) => {
        const prev = get();
        if (prev.compilerOnlyMode === enabled) return;
        set({
          compilerOnlyMode: enabled,
          versusMode: enabled ? false : prev.versusMode,
          isPlaying: false,
          pendingPredictionStep: null,
          maximizedPanel: null,
        });
        if (!enabled && prev.trace && prev.trace.steps.length === 0 && prev.trace.status === 'ok') {
          void get().runTrace();
        }
      },

      toggleCompilerOnlyMode: () => {
        get().setCompilerOnlyMode(!get().compilerOnlyMode);
      },

      restoreSharedState: async (shared) => {
        const { drafts, testCases, activeTestCaseId, trace } = get();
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
          ...invalidate(trace),
          exerciseId: undefined,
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
      };
    },
    {
      name: typeof __VM_EDITION__ !== 'undefined' && __VM_EDITION__ === 'oie' ? 'visualmania_oie_v1' : 'visualmania_workbench_v1',
      storage: debouncedStorage,
      partialize: (state) => ({
        ...(state.sharedBackup ?? workspace(state)),
        limits: state.limits,
        strictIntOverflow: state.strictIntOverflow,
        interactiveStdinMode: state.interactiveStdinMode,
        locale: state.locale,
        theme: state.theme,
        focusMode: state.focusMode,
        codeViewMode: state.codeViewMode,
        playSpeed: state.playSpeed,
        layout: state.layout,
        activeDrawerTab: state.activeDrawerTab,
        drawerCollapsed: state.drawerCollapsed,
        mascotEnabled: state.mascotEnabled,
        compilerOnlyMode: state.compilerOnlyMode,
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
          compilerOnlyMode: typeof p.compilerOnlyMode === 'boolean' ? p.compilerOnlyMode : false,
        };
      },
    }
  )
);
