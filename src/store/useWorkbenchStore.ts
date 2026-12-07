import { create } from 'zustand';
import { type StateStorage, createJSONStorage, persist } from 'zustand/middleware';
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
import {
  type PyodideStatus,
  cancelActiveTrace,
  runCppTraceInWorker,
  runPythonTraceInWorker,
  schedulePythonReleaseOnSwitch,
} from '../workers/traceClient';

function createDebouncedLocalStorage(delayMs = 400): StateStorage {
  const pending = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (typeof window === 'undefined' || !window.localStorage) return;
    for (const [k, v] of pending.entries()) {
      try {
        window.localStorage.setItem(k, v);
      } catch {
        // Ignore storage quota errors silently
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
      return typeof window !== 'undefined' ? window.localStorage.getItem(name) : null;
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

export interface LanguageDraft {
  selectedPresetId: string;
  code: string;
  stdin: string;
}

export interface TestCaseItem {
  id: string;
  name: string;
  stdin: string;
}

export const DEFAULT_LAYOUT: LayoutPercentages = {
  leftPanePct: 38,
  codePanePct: 74,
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

export interface WorkbenchState {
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

  // Transient execution & inspection state
  trace: TracePayload | null;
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
  toggleBreakpoint: (lineNum: number) => void;
  togglePin: (varName: string) => void;
  toggleHide: (varName: string) => void;
  setViewOverride: (varName: string, mode: string) => void;
  setLayoutPct: (key: keyof LayoutPercentages, value: number) => void;
  resetLayoutPct: (key: keyof LayoutPercentages) => void;
  toggleMaximize: (panelId: string | null) => void;

  // Paso 4 actions
  addTestCase: () => void;
  selectTestCase: (id: string) => void;
  deleteTestCase: (id: string) => void;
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

      trace: null,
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

      predictMode: false,
      pendingPredictionStep: null,
      predictStats: { correct: 0, total: 0 },
      versusMode: false,

      runTrace: async (targetStepIndex) => {
        const { language, code, stdin } = get();
        set({
          isRunning: true,
          isPlaying: false,
          pyodideError: null,
          pendingPredictionStep: null,
        });

        const payload =
          language === 'python'
            ? await runPythonTraceInWorker(code, stdin, 2500, (status, message) => {
                set({
                  pyodideStatus: status,
                  pyodideError: status === 'error' ? message ?? null : null,
                });
              })
            : await runCppTraceInWorker(code, stdin);

        if (get().language !== language) return;

        const maxIdx = Math.max(0, payload.steps.length - 1);
        const nextStep =
          targetStepIndex !== undefined
            ? Math.max(0, Math.min(targetStepIndex, maxIdx))
            : 0;

        set({
          trace: payload,
          isRunning: false,
          stepIndex: nextStep,
          isPlaying: false,
        });
      },

      stopTrace: () => {
        cancelActiveTrace();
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

        cancelActiveTrace();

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
          testCases: testCases.map((tc) =>
            tc.id === activeTestCaseId ? { ...tc, stdin: nextDraft.stdin } : tc
          ),
          drafts: updatedDrafts,
          breakpoints: [],
          pinnedVars: [],
          hiddenVars: [],
          viewOverrides: {},
          maximizedPanel: null,
          isPlaying: false,
          isRunning: false,
          pyodideError: null,
          pendingPredictionStep: null,
        });

        if (nextLang === 'cpp') {
          schedulePythonReleaseOnSwitch(() => {
            if (get().language === 'cpp') {
              set({ pyodideStatus: 'idle', pyodideError: null });
            }
          }, 3000);
        }
        clearStepCache();
        void get().runTrace();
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

      addTestCase: () =>
        set((s) => {
          const nextNum = s.testCases.length + 1;
          const id = `tc_${Date.now()}_${nextNum}`;
          const nextItem: TestCaseItem = {
            id,
            name: `Test ${nextNum}`,
            stdin: '',
          };
          return {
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
        void get().runTrace();
      },

      deleteTestCase: (id) =>
        set((s) => {
          if (s.testCases.length <= 1) return s;
          const filtered = s.testCases.filter((tc) => tc.id !== id);
          const nextActive =
            s.activeTestCaseId === id ? filtered[0] : filtered.find((t) => t.id === s.activeTestCaseId) ?? filtered[0];
          return {
            testCases: filtered,
            activeTestCaseId: nextActive.id,
            stdin: nextActive.stdin,
          };
        }),

      applyGeneratedTestCase: (kind) => {
        const generated = generateCpTestCase(kind);
        get().setStdin(generated);
        void get().runTrace();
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
        await get().runTrace(shared.s);
      },
    }),
    {
      name: 'visualmania_workbench_v1',
      storage: debouncedStorage,
      partialize: (state) => ({
        language: state.language,
        locale: state.locale,
        theme: state.theme,
        selectedPresetId: state.selectedPresetId,
        code: state.code,
        stdin: state.stdin,
        drafts: state.drafts,
        testCases: state.testCases,
        activeTestCaseId: state.activeTestCaseId,
        focusMode: state.focusMode,
        codeViewMode: state.codeViewMode,
        playSpeed: state.playSpeed,
        layout: state.layout,
      }),
      merge: (persisted, current) => {
        const p = (persisted as Partial<WorkbenchState>) || {};
        return {
          ...current,
          ...p,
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
        };
      },
    }
  )
);
