import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import type { Diagnostic } from '@codemirror/lint';
import {
  Compartment,
  EditorState,
  RangeSet,
  RangeSetBuilder,
  StateEffect,
  StateField,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  drawSelection,
  gutter,
  highlightSpecialChars,
  hoverTooltip,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { getLineFirstSeenMaps } from '../utils/traceStepIndex';
import {
  formatTraceValueShort,
  resolveStepState,
} from '../types/traceHelpers';
import type { CodeViewMode, Locale, TracePayload, TraceValue } from '../types/trace';
import { CodeIcon, DownloadIcon, XIcon, ZoomInIcon } from './Icons';
import {
  buildCodeFilename,
  downloadSourceCode,
  suggestCodeFilenameBase,
} from '../utils/downloadCode';
const LazyCodeZoom = lazy(() => import('../oie/OieCodeZoom').then((m) => ({ default: m.OieCodeZoom })));
import { PanelHeader } from './PanelHeader';

// Effects for execution line & breakpoint gutter sync
const setExecLinesEffect = StateEffect.define<{
  currentLine: number | null;
  nextLine: number | null;
}>();

const setBreakpointsEffect = StateEffect.define<number[]>();

class BreakpointMarker extends GutterMarker {
  toDOM(): HTMLElement {
    const dot = document.createElement('span');
    dot.style.width = '7px';
    dot.style.height = '7px';
    dot.style.borderRadius = '50%';
    dot.style.backgroundColor = '#F67070';
    dot.style.display = 'inline-block';
    return dot;
  }
}

const bpMarkerInstance = new BreakpointMarker();

const breakpointField = StateField.define<RangeSet<GutterMarker>>({
  create() {
    return RangeSet.empty;
  },
  update(set, tr) {
    let next = set.map(tr.changes);
    for (const eff of tr.effects) {
      if (eff.is(setBreakpointsEffect)) {
        const builder = new RangeSetBuilder<GutterMarker>();
        const sorted = [...eff.value].sort((a, b) => a - b);
        for (const ln of sorted) {
          if (ln >= 1 && ln <= tr.state.doc.lines) {
            const lineObj = tr.state.doc.line(ln);
            builder.add(lineObj.from, lineObj.from, bpMarkerInstance);
          }
        }
        next = builder.finish();
      }
    }
    return next;
  },
});

const currentLineDeco = Decoration.line({ class: 'cm-exec-current' });
const nextLineDeco = Decoration.line({ class: 'cm-exec-next' });

const execLinesField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const eff of tr.effects) {
      if (eff.is(setExecLinesEffect)) {
        const builder = new RangeSetBuilder<Decoration>();
        const { currentLine, nextLine } = eff.value;
        const lines: Array<{ ln: number; deco: Decoration }> = [];
        if (currentLine && currentLine >= 1 && currentLine <= tr.state.doc.lines) {
          lines.push({ ln: currentLine, deco: currentLineDeco });
        }
        if (
          nextLine &&
          nextLine !== currentLine &&
          nextLine >= 1 &&
          nextLine <= tr.state.doc.lines
        ) {
          lines.push({ ln: nextLine, deco: nextLineDeco });
        }
        lines.sort((a, b) => a.ln - b.ln);
        for (const item of lines) {
          const lineObj = tr.state.doc.line(item.ln);
          builder.add(lineObj.from, lineObj.from, item.deco);
        }
        next = builder.finish();
      }
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function buildHighlightStyle(isDark: boolean) {
  return HighlightStyle.define([
    { tag: tags.keyword, color: isDark ? '#7AA2F7' : '#2563EB', fontWeight: '600' },
    { tag: tags.typeName, color: isDark ? '#2AC3DE' : '#0284C7', fontWeight: '400' },
    { tag: tags.string, color: isDark ? '#73DACA' : '#15803D' },
    { tag: tags.number, color: isDark ? '#EAB308' : '#B45309' },
    { tag: tags.comment, color: isDark ? '#525766' : '#9398A5', fontStyle: 'italic' },
    { tag: tags.meta, color: isDark ? '#C099FF' : '#7C3AED' },
    { tag: tags.function(tags.variableName), color: isDark ? '#EDEDEF' : '#14151A' },
    { tag: tags.operator, color: isDark ? '#8B909E' : '#636875' },
  ]);
}

function buildEditorTheme(isDark: boolean) {
  return EditorView.theme(
    {
      '&': {
        backgroundColor: 'var(--bg-panel)',
        color: 'var(--text-primary)',
      },
      '.cm-content': {
        caretColor: '#3B82F6',
        padding: '6px 0',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: '#3B82F6',
      },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
        backgroundColor: isDark ? 'rgba(59, 130, 246, 0.25)' : 'rgba(59, 130, 246, 0.18)',
      },
    },
    { dark: isDark }
  );
}

interface FocusedCodeSliceProps {
  code: string;
  codeViewMode: CodeViewMode;
  trace: TracePayload | null;
  breakpoints: number[];
  locale: Locale;
  toggleBreakpoint: (lineNum: number) => void;
  setCodeViewMode: (mode: CodeViewMode) => void;
}

const FocusedCodeSlice = React.memo(function FocusedCodeSlice({
  code,
  codeViewMode,
  trace,
  breakpoints,
  locale,
  toggleBreakpoint,
  setCodeViewMode,
}: FocusedCodeSliceProps) {
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const activeLineSliceRef = useRef<HTMLDivElement | null>(null);

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const currentStep = resolved?.step ?? null;
  const codeLines = useMemo(() => code.split('\n'), [code]);

  const sliceState = useMemo(() => {
    if (codeViewMode === 'full' || !trace || !currentStep || !resolved) {
      return { activeFnName: null as string | null, items: [], hiddenAheadCount: 0 };
    }
    const topFrame = resolved.callStack[resolved.callStack.length - 1];
    const activeFnName = topFrame?.functionName ?? null;
    const range = activeFnName ? trace.functionRanges[activeFnName] : undefined;
    if (!range) {
      if (codeViewMode === 'progressive') {
        const shownTop = new Set<number>();
        const firstSeen = getLineFirstSeenMaps(trace).any;
        for (const [ln, firstStep] of firstSeen) {
          if (firstStep <= stepIndex && ln >= 1 && ln <= codeLines.length) shownTop.add(ln);
        }
        if (currentStep.line >= 1 && currentStep.line <= codeLines.length) shownTop.add(currentStep.line);
        if (currentStep.nextLine && currentStep.nextLine >= 1 && currentStep.nextLine <= codeLines.length) {
          shownTop.add(currentStep.nextLine);
        }
        const sortedTop = Array.from(shownTop).sort((a, b) => a - b);
        const topItems: Array<
          | { type: 'line'; lineNum: number; text: string }
          | { type: 'gap'; from: number; to: number }
        > = [];
        for (let i = 0; i < sortedTop.length; i++) {
          const ln = sortedTop[i];
          if (i > 0 && ln - sortedTop[i - 1] > 1) {
            topItems.push({ type: 'gap', from: sortedTop[i - 1] + 1, to: ln - 1 });
          }
          topItems.push({ type: 'line', lineNum: ln, text: codeLines[ln - 1] ?? '' });
        }
        const maxTop = sortedTop[sortedTop.length - 1] || 1;
        return {
          activeFnName,
          items: topItems,
          hiddenAheadCount: Math.max(0, codeLines.length - maxTop),
        };
      }
      return {
        activeFnName,
        items: codeLines.map((text, idx) => ({ type: 'line' as const, lineNum: idx + 1, text })),
        hiddenAheadCount: 0,
      };
    }

    if (codeViewMode === 'active_fn') {
      const items: Array<{ type: 'line'; lineNum: number; text: string }> = [];
      for (let ln = range.startLine; ln <= Math.min(range.endLine, codeLines.length); ln++) {
        items.push({ type: 'line', lineNum: ln, text: codeLines[ln - 1] ?? '' });
      }
      return { activeFnName, items, hiddenAheadCount: 0 };
    }

    const shownLines = new Set<number>([range.startLine]);
    const firstNonCall = getLineFirstSeenMaps(trace).nonCall;
    for (const [ln, firstStep] of firstNonCall) {
      if (firstStep <= stepIndex && ln >= range.startLine && ln <= range.endLine) {
        shownLines.add(ln);
      }
    }

    if (currentStep.line >= range.startLine && currentStep.line <= range.endLine) {
      shownLines.add(currentStep.line);
    }
    if (
      currentStep.nextLine &&
      currentStep.nextLine >= range.startLine &&
      currentStep.nextLine <= range.endLine
    ) {
      shownLines.add(currentStep.nextLine);
    }

    const sorted = Array.from(shownLines).sort((a, b) => a - b);
    const items: Array<
      | { type: 'line'; lineNum: number; text: string }
      | { type: 'gap'; from: number; to: number }
    > = [];
    for (let i = 0; i < sorted.length; i++) {
      const ln = sorted[i];
      if (i > 0 && ln - sorted[i - 1] > 1) {
        items.push({ type: 'gap', from: sorted[i - 1] + 1, to: ln - 1 });
      }
      items.push({ type: 'line', lineNum: ln, text: codeLines[ln - 1] ?? '' });
    }
    const maxShown = sorted[sorted.length - 1] || range.startLine;
    const hiddenAheadCount = Math.max(0, Math.min(range.endLine, codeLines.length) - maxShown);
    return { activeFnName, items, hiddenAheadCount };
  }, [code, codeViewMode, trace, currentStep, resolved, stepIndex]);

  useEffect(() => {
    if (codeViewMode !== 'full' && activeLineSliceRef.current) {
      activeLineSliceRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [stepIndex, codeViewMode]);

  const bpSet = useMemo(() => new Set(breakpoints), [breakpoints]);

  return (
    <div className="flex-1 min-h-0 overflow-auto font-code code-no-ligatures text-[13px] leading-[22px] py-1.5">
      {sliceState.activeFnName && (
        <div className="mx-2.5 mb-1.5 px-2.5 py-1 border border-subtle bg-elevated rounded-md text-[11px] font-sans flex items-center justify-between gap-2">
          <span className="text-secondary truncate">
            {t(locale, 'panel.focusingFn')}{' '}
            <code className="font-mono font-semibold text-primary">
              {sliceState.activeFnName}()
            </code>{' '}
            ·{' '}
            {codeViewMode === 'progressive'
              ? t(locale, 'panel.executedPlusNext')
              : t(locale, 'panel.isolatedFn')}
          </span>
          <button
            type="button"
            onClick={() => setCodeViewMode('full')}
            className="text-[11px] text-secondary hover:text-primary hover:underline shrink-0"
          >
            {t(locale, 'panel.viewAll')}
          </button>
        </div>
      )}

      {sliceState.items.map((item) => {
        if (item.type === 'gap') {
          const count = item.to - item.from + 1;
          return (
            <div
              key={`gap_${item.from}_${item.to}`}
              className="flex items-center px-3 py-0.5 text-[11px] font-sans text-muted select-none"
            >
              <span className="w-10 shrink-0 text-right pr-3 font-mono">:</span>
              <span className="px-1.5 py-0.5 bg-elevated border border-subtle rounded text-[10px]">
                {count === 1
                  ? t(locale, 'panel.omittedLine', { from: item.from })
                  : t(locale, 'panel.omittedLines', { from: item.from, to: item.to })}
              </span>
            </div>
          );
        }

        const isCurrent = currentStep?.line === item.lineNum;
        const isNext = currentStep?.nextLine === item.lineNum && !isCurrent;
        const hasBp = bpSet.has(item.lineNum);

        return (
          <div
            key={item.lineNum}
            ref={isCurrent ? activeLineSliceRef : null}
            className={`flex items-center px-2 ${
              isCurrent ? 'cm-exec-current' : isNext ? 'cm-exec-next' : ''
            }`}
          >
            <button
              type="button"
              onClick={() => toggleBreakpoint(item.lineNum)}
              title={t(locale, 'panel.breakpointTip')}
              className="w-14 shrink-0 flex items-center justify-end gap-1 pr-2.5 select-none text-[11px] text-muted hover:text-accent-danger tabular-nums"
            >
              <span
                className="w-3 text-center text-[10px] font-bold leading-none"
                style={{
                  color: isCurrent ? '#3B82F6' : isNext ? '#EAB308' : 'transparent',
                }}
              >
                {isCurrent ? '▶' : isNext ? '→' : '·'}
              </span>
              <span
                className="w-[7px] h-[7px] rounded-full shrink-0"
                style={{ backgroundColor: hasBp ? '#F67070' : 'transparent' }}
              />
              <span>{item.lineNum}</span>
            </button>
            <pre className="code-no-ligatures whitespace-pre pr-4 text-primary">{item.text || ' '}</pre>
          </div>
        );
      })}

      {codeViewMode === 'progressive' && sliceState.hiddenAheadCount > 0 && (
        <div className="px-3 pt-1.5">
          <button
            type="button"
            onClick={() => setCodeViewMode('active_fn')}
            className="text-[11px] font-sans px-2.5 py-1 bg-control hover:bg-hover text-primary rounded-md"
          >
            {t(locale, 'panel.remainingLines', {
              count: sliceState.hiddenAheadCount,
              fn: sliceState.activeFnName ?? '',
            })}
          </button>
        </div>
      )}
    </div>
  );
});

interface CodeEditorPanelProps {
  isMaximized?: boolean;
  enableTemplateButton?: boolean;
  enableConceptZoom?: boolean;
  onResetTemplate?: () => void;
  overlaySlot?: React.ReactNode;
}

const CLEAN_CPP_TEMPLATE = `#include <iostream>
using namespace std;

int main() {

    return 0;
}
`;

export const CodeEditorPanel = React.memo(function CodeEditorPanel({
  isMaximized = false,
  enableTemplateButton = false,
  enableConceptZoom = false,
  onResetTemplate,
  overlaySlot,
}: CodeEditorPanelProps) {
  const code = useWorkbenchStore((s) => s.code);
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const theme = useWorkbenchStore((s) => s.theme);
  const trace = useWorkbenchStore((s) => s.trace);
  const codeViewMode = useWorkbenchStore((s) => s.codeViewMode);
  const [conceptZoom, setConceptZoom] = useState(false);
  const breakpoints = useWorkbenchStore((s) => s.breakpoints);
  const selectedPresetId = useWorkbenchStore((s) => s.selectedPresetId);
  const exerciseId = useWorkbenchStore((s) => s.exerciseId);
  const isCustomCode = useWorkbenchStore((s) => s.isCustomCode);
  const compilerOnlyMode = useWorkbenchStore((s) => s.compilerOnlyMode);

  const setCode = useWorkbenchStore((s) => s.setCode);
  const setStdin = useWorkbenchStore((s) => s.setStdin);
  const setCodeViewMode = useWorkbenchStore((s) => s.setCodeViewMode);
  const toggleBreakpoint = useWorkbenchStore((s) => s.toggleBreakpoint);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);
  const runTrace = useWorkbenchStore((s) => s.runTrace);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveFilenameInput, setSaveFilenameInput] = useState('');
  const lastSavedNameRef = useRef<Record<string, string>>({});
  const saveDialogRef = useRef<HTMLDialogElement | null>(null);
  const saveInputRef = useRef<HTMLInputElement | null>(null);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const langCompartmentRef = useRef(new Compartment());
  const autocompleteCompartmentRef = useRef(new Compartment());
  const autocompleteLoadedRef = useRef(false);
  const lintLoadedRef = useRef(false);
  const syncingDocRef = useRef(false);

  // Keep live variable context in a ref for hoverTooltip without recreating editor
  const liveVarsRef = useRef<{
    activeVarVids: Record<string, number>;
    valuePool: readonly TraceValue[];
  }>({ activeVarVids: {}, valuePool: [] });

  const toggleBpRef = useRef(toggleBreakpoint);
  toggleBpRef.current = toggleBreakpoint;
  const runTraceRef = useRef(runTrace);
  runTraceRef.current = runTrace;
  const setCodeRef = useRef(setCode);
  setCodeRef.current = setCode;

  // Initialize CodeMirror 6 once
  useEffect(() => {
    if (!hostRef.current) return;
    let cancelled = false;
    const isDark = theme === 'dark';

    const loadAutocompleteOnce = () => {
      if (autocompleteLoadedRef.current) return;
      autocompleteLoadedRef.current = true;
      void import('@codemirror/autocomplete')
        .then(({ autocompletion, closeBrackets, closeBracketsKeymap }) => {
          if (cancelled || !viewRef.current) return;
          viewRef.current.dispatch({
            effects: autocompleteCompartmentRef.current.reconfigure([
              closeBrackets(),
              autocompletion(),
              keymap.of(closeBracketsKeymap),
            ]),
          });
        })
        .catch(() => {
          autocompleteLoadedRef.current = false;
        });
    };

    const bpGutter = gutter({
      class: 'cm-bp-gutter',
      markers: (v) => v.state.field(breakpointField),
      domEventHandlers: {
        mousedown(view, line) {
          const ln = view.state.doc.lineAt(line.from).number;
          toggleBpRef.current(ln);
          return true;
        },
      },
    });

    const varHover = hoverTooltip((view, pos) => {
      const line = view.state.doc.lineAt(pos);
      const offset = pos - line.from;
      const text = line.text;
      let start = offset;
      let end = offset;
      while (start > 0 && /[a-zA-Z0-9_]/.test(text[start - 1])) start--;
      while (end < text.length && /[a-zA-Z0-9_]/.test(text[end])) end++;
      if (start === end) return null;
      const word = text.slice(start, end);
      const { activeVarVids, valuePool } = liveVarsRef.current;
      const vid = activeVarVids[word];
      if (vid === undefined) return null;
      const val = valuePool[vid];
      if (!val) return null;
      const formatted = formatTraceValueShort(valuePool, vid);
      const typeName = val.typeName;

      return {
        pos: line.from + start,
        end: line.from + end,
        above: true,
        create() {
          const dom = document.createElement('div');
          dom.textContent = `${word} : ${typeName} = ${formatted}`;
          return { dom };
        },
      };
    });

    const state = EditorState.create({
      doc: code,
      extensions: [
        bpGutter,
        lineNumbers(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        autocompleteCompartmentRef.current.of([]),
        langCompartmentRef.current.of(cpp()),
        breakpointField,
        execLinesField,
        varHover,
        themeCompartmentRef.current.of([
          buildEditorTheme(isDark),
          syntaxHighlighting(buildHighlightStyle(isDark)),
        ]),
        EditorView.domEventHandlers({
          focus() {
            loadAutocompleteOnce();
          },
        }),
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              void runTraceRef.current();
              return true;
            },
          },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !syncingDocRef.current) {
            setCodeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;

    return () => {
      cancelled = true;
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update theme dynamically
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const isDark = theme === 'dark';
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure([
        buildEditorTheme(isDark),
        syntaxHighlighting(buildHighlightStyle(isDark)),
      ]),
    });
  }, [theme]);

  // Switch CodeMirror language grammar dynamically (lazy-load Python grammar only when selected)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    let cancelled = false;

    if (language === 'cpp') {
      view.dispatch({
        effects: langCompartmentRef.current.reconfigure(cpp()),
      });
      return;
    }

    void import('@codemirror/lang-python').then(({ python }) => {
      if (cancelled || !viewRef.current) return;
      viewRef.current.dispatch({
        effects: langCompartmentRef.current.reconfigure(python()),
      });
    });

    return () => {
      cancelled = true;
    };
  }, [language]);

  // Sync external code changes (preset selection, etc.)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    if (currentDoc !== code) {
      syncingDocRef.current = true;
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: code },
      });
      syncingDocRef.current = false;
    }
  }, [code]);

  // Imperatively sync active / next line highlights & hover context without React re-renders
  useEffect(() => {
    const applyStepHighlight = (
      activeTrace: TracePayload | null,
      idx: number,
      mode: CodeViewMode
    ) => {
      const resolvedStep = resolveStepState(activeTrace, idx);
      liveVarsRef.current = {
        activeVarVids: resolvedStep?.activeVarVids ?? {},
        valuePool: activeTrace?.valuePool ?? [],
      };
      const view = viewRef.current;
      if (!view) return;
      const st = resolvedStep?.step ?? null;
      const currentLine = st?.line ?? null;
      const nextLine = st?.nextLine ?? null;
      const effects: StateEffect<unknown>[] = [
        setExecLinesEffect.of({ currentLine, nextLine }),
      ];
      if (
        mode === 'full' &&
        currentLine &&
        currentLine >= 1 &&
        currentLine <= view.state.doc.lines
      ) {
        const lineObj = view.state.doc.line(currentLine);
        effects.push(EditorView.scrollIntoView(lineObj.from, { y: 'nearest' }));
      }
      view.dispatch({ effects });
    };

    const initial = useWorkbenchStore.getState();
    applyStepHighlight(initial.trace, initial.stepIndex, initial.codeViewMode);

    let prevTrace = initial.trace;
    let prevIdx = initial.stepIndex;
    let prevMode = initial.codeViewMode;

    return useWorkbenchStore.subscribe((state) => {
      if (
        state.trace === prevTrace &&
        state.stepIndex === prevIdx &&
        state.codeViewMode === prevMode
      ) {
        return;
      }
      prevTrace = state.trace;
      prevIdx = state.stepIndex;
      prevMode = state.codeViewMode;
      applyStepHighlight(state.trace, state.stepIndex, state.codeViewMode);
    });
  }, []);

  // Sync breakpoints gutter
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: setBreakpointsEffect.of(breakpoints) });
  }, [breakpoints]);

  // Lazy-load CodeMirror lint and sync compile/runtime error diagnostics underlines
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const diags: Diagnostic[] = [];
    if (trace?.status === 'compile_error' && trace.compileErrors) {
      for (const err of trace.compileErrors) {
        const ln = Math.max(1, Math.min(err.line, view.state.doc.lines));
        const lineObj = view.state.doc.line(ln);
        diags.push({
          from: lineObj.from,
          to: Math.max(lineObj.from, lineObj.to),
          severity: 'error',
          message: err.message,
        });
      }
    } else if (trace?.status === 'runtime_error' && trace.runtimeError) {
      const ln = Math.max(1, Math.min(trace.runtimeError.line, view.state.doc.lines));
      const lineObj = view.state.doc.line(ln);
      diags.push({
        from: lineObj.from,
        to: Math.max(lineObj.from, lineObj.to),
        severity: 'error',
        message: trace.runtimeError.message,
      });
    }
    if (diags.length === 0 && !lintLoadedRef.current) return;
    let cancelled = false;
    void import('@codemirror/lint').then(({ setDiagnostics }) => {
      if (cancelled || !viewRef.current) return;
      lintLoadedRef.current = true;
      viewRef.current.dispatch(setDiagnostics(viewRef.current.state, diags));
    });
    return () => {
      cancelled = true;
    };
  }, [trace]);

  useEffect(() => {
    if (language !== 'cpp' && conceptZoom) setConceptZoom(false);
  }, [language, conceptZoom]);

  useEffect(() => {
    if (!saveDialogOpen) return;
    const dlg = saveDialogRef.current;
    if (dlg && !dlg.open) {
      dlg.showModal();
    }
    requestAnimationFrame(() => {
      saveInputRef.current?.focus();
      saveInputRef.current?.select();
    });
  }, [saveDialogOpen]);

  const openSaveDialog = () => {
    const suggested = suggestCodeFilenameBase({
      language,
      lastSavedName: lastSavedNameRef.current[language],
      exerciseId,
      presetId: selectedPresetId,
      isCustomCode,
    });
    setSaveFilenameInput(suggested);
    setSaveDialogOpen(true);
  };

  const closeSaveDialog = () => {
    if (saveDialogRef.current?.open) {
      saveDialogRef.current.close();
    }
    setSaveDialogOpen(false);
  };

  const handleConfirmSave = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const saved = downloadSourceCode(code, language, saveFilenameInput);
    lastSavedNameRef.current[language] = saved;
    closeSaveDialog();
    showToast(t(locale, 'panel.saveFileSaved', { filename: saved }), 'info');
  };

  const showZoomBtn = enableConceptZoom && language === 'cpp' && !compilerOnlyMode;
  const zoomActive = showZoomBtn && conceptZoom;
  const effectiveCodeViewMode = compilerOnlyMode ? 'full' : codeViewMode;
  const fileExt = language === 'python' ? 'py' : 'cpp';
  const fileLabel = lastSavedNameRef.current[language] || (language === 'python' ? 'Solution.py' : 'Solution.cpp');
  const previewFilename = buildCodeFilename(language, saveFilenameInput);

  return (
    <div className="relative h-full min-h-0 flex flex-col bg-panel rounded-lg border border-subtle overflow-hidden">
      <PanelHeader
        icon={<CodeIcon className="w-3.5 h-3.5" />}
        title={fileLabel}
        meta={
          !compilerOnlyMode && trace
            ? t(locale, trace.metadata.totalSteps === 1 ? 'panel.oneStep' : 'panel.stepsCount', {
                count: trace.metadata.totalSteps,
              })
            : undefined
        }
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize('code')}
        rightSlot={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={openSaveDialog}
              title={
                locale === 'es'
                  ? `Guardar archivo (.${fileExt})`
                  : `Save file (.${fileExt})`
              }
              aria-label={
                locale === 'es'
                  ? `Guardar archivo (.${fileExt})`
                  : `Save file (.${fileExt})`
              }
              className="px-2 py-0.5 text-[11px] font-medium rounded border bg-elevated border-subtle text-secondary hover:text-primary hover:border-active inline-flex items-center gap-1"
            >
              <DownloadIcon className="w-3 h-3 shrink-0" />
              <span>.{fileExt}</span>
            </button>
            {enableTemplateButton && (
              <button
                type="button"
                onClick={() => {
                  onResetTemplate?.();
                  setConceptZoom(false);
                  setCode(CLEAN_CPP_TEMPLATE);
                  setStdin('');
                }}
                title="Cargar plantilla limpia de C++ para experimentar desde cero"
                className="px-2 py-0.5 text-[11px] font-medium rounded border bg-elevated border-subtle text-secondary hover:text-primary hover:border-active"
              >
                Plantilla
              </button>
            )}
            {showZoomBtn && (
              <button
                type="button"
                onClick={() => setConceptZoom((z) => !z)}
                title={t(locale, 'panel.codeZoomTip')}
                aria-label={t(locale, 'panel.codeZoomTip')}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${
                  zoomActive
                    ? 'bg-control border-active text-primary'
                    : 'bg-elevated border-subtle text-secondary hover:text-primary'
                }`}
                style={zoomActive ? { color: 'var(--accent-primary)' } : undefined}
              >
                <span className="inline-flex items-center gap-1">
                  <ZoomInIcon className="w-3 h-3 shrink-0" />
                  <span className="hidden sm:inline">{t(locale, zoomActive ? 'panel.codeZoomOn' : 'panel.codeZoom')}</span>
                </span>
              </button>
            )}
            {!compilerOnlyMode && (
              <div className="flex items-center bg-stage rounded-md p-0.5">
                {(
                  [
                    { id: 'full', label: t(locale, 'panel.modeAll'), tip: t(locale, 'panel.modeAllTip') },
                    {
                      id: 'active_fn',
                      label: t(locale, 'panel.modeFunction'),
                      tip: t(locale, 'panel.modeFunctionTip'),
                    },
                    {
                      id: 'progressive',
                      label: t(locale, 'panel.modeStep'),
                      tip: t(locale, 'panel.modeStepTip'),
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.tip}
                    onClick={() => {
                      setConceptZoom(false);
                      setCodeViewMode(opt.id);
                    }}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors duration-100 ${
                      !zoomActive && codeViewMode === opt.id
                        ? 'bg-control text-primary'
                        : 'text-secondary hover:text-primary'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        }
      />

      {/* CodeMirror 6 host — always mounted so edit state/history never resets */}
      <div
        ref={hostRef}
        className={`cm-workbench-host flex-1 min-h-0 overflow-hidden ${
          !zoomActive && effectiveCodeViewMode === 'full' ? 'block' : 'hidden'
        }`}
      />

      {/* Focused Function / Step-by-step / Concept Zoom read-only slice */}
      {zoomActive && (
        <Suspense fallback={null}>
          <LazyCodeZoom onEditFull={() => setConceptZoom(false)} />
        </Suspense>
      )}
      {!zoomActive && effectiveCodeViewMode !== 'full' && (
        <FocusedCodeSlice
          code={code}
          codeViewMode={effectiveCodeViewMode}
          trace={trace}
          breakpoints={breakpoints}
          locale={locale}
          toggleBreakpoint={toggleBreakpoint}
          setCodeViewMode={setCodeViewMode}
        />
      )}
      {overlaySlot}

      <dialog
        ref={saveDialogRef}
        onClose={() => setSaveDialogOpen(false)}
        onClick={(e) => {
          if (e.target === saveDialogRef.current) closeSaveDialog();
        }}
        aria-labelledby="vm-save-file-title"
        className="m-auto w-[min(92vw,24rem)] rounded-lg border border-active bg-elevated text-primary p-4 shadow-xl backdrop:bg-black/60"
      >
        <form onSubmit={handleConfirmSave} className="flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h2 id="vm-save-file-title" className="text-sm font-semibold m-0">
              {t(locale, 'panel.saveFileTitle')}
            </h2>
            <button
              type="button"
              onClick={closeSaveDialog}
              aria-label={t(locale, 'limits.dismiss')}
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <XIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="vm-save-filename-input" className="text-secondary font-medium">
              {t(locale, 'panel.saveFileLabel')}
            </label>
            <div className="flex items-center rounded-md border border-subtle bg-panel focus-within:border-active overflow-hidden">
              <input
                ref={saveInputRef}
                id="vm-save-filename-input"
                type="text"
                value={saveFilenameInput}
                onChange={(e) => setSaveFilenameInput(e.target.value)}
                placeholder={t(locale, 'panel.saveFilePlaceholder')}
                autoComplete="off"
                spellCheck={false}
                className="flex-1 min-w-0 h-8 bg-transparent px-2.5 font-mono text-xs text-primary outline-none"
              />
              <span className="h-8 px-2.5 flex items-center bg-stage border-l border-subtle font-mono text-[11px] text-secondary select-none">
                .{fileExt}
              </span>
            </div>
            <p className="text-[11px] text-muted m-0 font-mono truncate">
              {t(locale, 'panel.saveFileHint', { filename: previewFilename })}
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={closeSaveDialog}
              className="h-8 px-3 rounded-md border border-subtle bg-panel text-secondary hover:text-primary hover:border-active font-medium"
            >
              {t(locale, 'panel.saveFileCancel')}
            </button>
            <button
              type="submit"
              className="h-8 px-3.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white font-semibold inline-flex items-center gap-1.5"
            >
              <DownloadIcon className="w-3.5 h-3.5" />
              <span>{t(locale, 'panel.saveFileConfirm')}</span>
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
});
