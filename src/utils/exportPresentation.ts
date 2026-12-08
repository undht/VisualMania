import { t } from '../i18n';
import type { CallGraphNode, Locale, ThemeMode, TracePayload } from '../types/trace';
import {
  formatTraceValueShort,
  getStepEventType,
  getStepLine,
  getStdoutAtStep,
  readArrayElements,
  resolveStepState,
} from '../types/traceHelpers';

export type ExportOrientation = 'horizontal' | 'vertical';
export type ExportSpeed = 0.25 | 0.5 | 1;
export type ExportFormat = 'html' | 'webm' | 'gif';
export type ExportStyle = 'manim' | 'studio';

export interface ExportStudioOptions {
  format: ExportFormat;
  style: ExportStyle;
  orientation: ExportOrientation;
  speed: ExportSpeed;
  dynamicZoom: boolean;
  typewriter: boolean;
}

export interface SmartCameraTarget {
  /** Normalized focal center X in [0..1] of visualization bounds. */
  cx: number;
  /** Normalized focal center Y in [0..1] of visualization bounds. */
  cy: number;
  /** Zoom multiplier (>= 1.0). */
  zoom: number;
}

export interface ProgressiveCodeLine {
  lineNum: number;
  text: string;
  isCurrent: boolean;
  isNext: boolean;
  /** True ONLY the very first time this line is revealed in the export sequence. */
  isNew: boolean;
}

export interface ExportVarItem {
  name: string;
  typeName: string;
  value: string;
  oldValue?: string;
  mutated: boolean;
  /** Structured 1D array cells for clean Manim-style white-bordered boxes. */
  arrayCells?: string[];
  mutatedIndices?: number[];
}

export interface StepExportSnapshot {
  stepIndex: number;
  totalSteps: number;
  line: number;
  nextLine: number | null;
  activeFnName: string | null;
  codeLines: ProgressiveCodeLine[];
  variables: ExportVarItem[];
  narration: string;
  stdout: string;
  camera: SmartCameraTarget;
}

export interface PresentationSlide extends StepExportSnapshot {
  svgMarkup: string;
  svgWidth: number;
  svgHeight: number;
}

export interface CodeToken {
  text: string;
  kind: 'keyword' | 'type' | 'number' | 'string' | 'comment' | 'func' | 'plain';
}

const CODE_KEYWORDS = new Set([
  'for', 'while', 'if', 'else', 'elif', 'return', 'break', 'continue', 'def', 'class',
  'import', 'from', 'as', 'in', 'not', 'and', 'or', 'is', 'try', 'except', 'finally',
  'with', 'yield', 'lambda', 'pass', 'True', 'False', 'None', 'true', 'false', 'nullptr',
  'struct', 'const', 'static', 'public', 'private', 'using', 'namespace', 'switch', 'case',
]);

const CODE_TYPES = new Set([
  'int', 'long', 'double', 'float', 'bool', 'char', 'void', 'auto', 'string', 'vector',
  'map', 'set', 'pair', 'queue', 'stack', 'deque', 'priority_queue', 'unordered_map',
  'size_t', 'int64_t', 'list', 'dict', 'tuple', 'range', 'len',
]);

export function tokenizeCodeLine(line: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  let i = 0;
  const n = line.length;

  while (i < n) {
    // Comments (// or #)
    if ((line[i] === '/' && line[i + 1] === '/') || line[i] === '#') {
      tokens.push({ text: line.slice(i), kind: 'comment' });
      break;
    }
    // String or char literal
    if (line[i] === '"' || line[i] === "'") {
      const q = line[i];
      let j = i + 1;
      while (j < n) {
        if (line[j] === '\\' && j + 1 < n) {
          j += 2;
          continue;
        }
        if (line[j] === q) {
          j++;
          break;
        }
        j++;
      }
      tokens.push({ text: line.slice(i, j), kind: 'string' });
      i = j;
      continue;
    }
    // Number
    if (line[i] >= '0' && line[i] <= '9') {
      let j = i + 1;
      while (j < n && /[0-9a-fA-FxXoObB._']/.test(line[j])) j++;
      tokens.push({ text: line.slice(i, j), kind: 'number' });
      i = j;
      continue;
    }
    // Identifier / keyword / type / function call
    if (/[A-Za-z_]/.test(line[i])) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(line[j])) j++;
      const word = line.slice(i, j);
      let k = j;
      while (k < n && line[k] === ' ') k++;
      if (CODE_KEYWORDS.has(word)) {
        tokens.push({ text: word, kind: 'keyword' });
      } else if (CODE_TYPES.has(word)) {
        tokens.push({ text: word, kind: 'type' });
      } else if (line[k] === '(' || word === 'cout' || word === 'cin' || word === 'print') {
        tokens.push({ text: word, kind: 'func' });
      } else {
        tokens.push({ text: word, kind: 'plain' });
      }
      i = j;
      continue;
    }
    // Punctuation / whitespace
    let j = i + 1;
    while (
      j < n &&
      !/[A-Za-z0-9_"'#]/.test(line[j]) &&
      !(line[j] === '/' && line[j + 1] === '/')
    ) {
      j++;
    }
    tokens.push({ text: line.slice(i, j), kind: 'plain' });
    i = j;
  }

  return tokens;
}

/**
 * Remaps VisualMania SVG markup into a pure-black Manim / 3Blue1Brown palette so
 * trees, arrays, graphs, and DP tables float seamlessly over `#000000`.
 */
export function restyleSvgForManim(svgMarkup: string): string {
  let out = svgMarkup;
  // Turn stage/panel backgrounds pure black
  out = out
    .replaceAll('#141416', '#000000')
    .replaceAll('#0F0F0F', '#000000')
    .replaceAll('#0f0f0f', '#000000')
    .replaceAll('#FAFAFB', '#000000')
    .replaceAll('#F0F1F4', '#000000')
    .replaceAll('#FFFFFF', '#08080A')
    .replaceAll('#1A1A1C', '#0A0A0D')
    .replaceAll('#222226', '#101015')
    .replaceAll('#27272A', '#3B3B45')
    .replaceAll('#E2E4E9', '#3B3B45')
    .replaceAll('#18181B', '#FFFFFF')
    .replaceAll('#52525B', '#D4D4D8')
    // Semantic Manim palette accents
    .replaceAll('#3B82F6', '#58C4DD')
    .replaceAll('#22C55E', '#83C167')
    .replaceAll('#F67070', '#FC6255')
    .replaceAll('#EAB308', '#F4D03F');

  // Switch inline fonts inside SVG to mathematical serif for Manim look
  out = out.replace(/font-family="[^"]*"/g, 'font-family="Georgia, \'Times New Roman\', serif"');
  return out;
}

/**
 * Computes the exact camera focus rectangle for RecursionTreeVisualizer frames:
 * - While expanding a branch: zooms into the active frame + parent + visible children.
 * - On `return`: shifts focus smoothly UPWARD to the parent receiving the return value.
 * - On the final step: zooms out to show the full completed tree.
 */
export function computeRecursionFocusCamera(
  trace: TracePayload,
  stepIndex: number,
  fnName: string
): SmartCameraTarget {
  const resolved = resolveStepState(trace, stepIndex);
  if (!resolved) return { cx: 0.5, cy: 0.5, zoom: 1 };

  const relevant = Object.values(trace.callGraphNodes).filter(
    (n) => n.functionName === fnName && n.createdAtStep <= stepIndex
  );
  if (relevant.length === 0) return { cx: 0.5, cy: 0.5, zoom: 1 };

  if (!resolved.callStack.some((f) => f.functionName === fnName)) {
    return { cx: 0.5, cy: 0.5, zoom: 1 };
  }

  const byId: Record<string, CallGraphNode> = {};
  const childrenMap: Record<string, CallGraphNode[]> = {};
  for (const n of relevant) {
    byId[n.frameId] = n;
    childrenMap[n.frameId] = [];
  }
  const roots: CallGraphNode[] = [];
  for (const n of relevant) {
    if (n.parentFrameId && byId[n.parentFrameId]) {
      childrenMap[n.parentFrameId].push(n);
    } else {
      roots.push(n);
    }
  }

  const sampleLabelLen = Math.max(
    12,
    ...relevant.map((n) => `${n.functionName}(${n.argsSummary})`.length)
  );
  const nodeW = Math.min(200, Math.max(106, sampleLabelLen * 7 + 22));
  const nodeH = 42;
  const xGap = nodeW + 20;
  const yGap = 80;

  const posById: Record<string, { x: number; y: number }> = {};
  let leafCursor = 0;

  const assignPos = (node: CallGraphNode, depth: number): number => {
    const kids = childrenMap[node.frameId] || [];
    let x: number;
    if (kids.length === 0) {
      x = leafCursor * xGap + nodeW / 2 + 24;
      leafCursor++;
    } else {
      const kidXs = kids.map((k) => assignPos(k, depth + 1));
      x = (kidXs[0] + kidXs[kidXs.length - 1]) / 2;
    }
    const y = depth * yGap + 38;
    posById[node.frameId] = { x, y };
    return x;
  };
  roots.forEach((r) => assignPos(r, 0));

  let maxX = 0;
  let maxY = 0;
  for (const p of Object.values(posById)) {
    if (p.x + nodeW / 2 > maxX) maxX = p.x + nodeW / 2;
    if (p.y + nodeH / 2 > maxY) maxY = p.y + nodeH / 2;
  }
  const totalW = Math.max(520, maxX + 32);
  const totalH = Math.max(200, maxY + 36);

  const topFrame = resolved.callStack[resolved.callStack.length - 1];
  const step = resolved.step;
  const focusIds = new Set<string>();

  if (step.eventType === 'return') {
    const returningNode =
      relevant.find((n) => n.returnedAtStep === stepIndex) ??
      (topFrame && byId[topFrame.frameId] ? byId[topFrame.frameId] : undefined);
    if (returningNode) {
      focusIds.add(returningNode.frameId);
      if (returningNode.parentFrameId && byId[returningNode.parentFrameId]) {
        focusIds.add(returningNode.parentFrameId);
        const pNode = byId[returningNode.parentFrameId];
        for (const sib of childrenMap[pNode.frameId] ?? []) {
          focusIds.add(sib.frameId);
        }
      }
    }
  } else if (topFrame && byId[topFrame.frameId]) {
    const cur = byId[topFrame.frameId];
    focusIds.add(cur.frameId);
    if (cur.parentFrameId && byId[cur.parentFrameId]) {
      focusIds.add(cur.parentFrameId);
      for (const sib of childrenMap[cur.parentFrameId] ?? []) {
        focusIds.add(sib.frameId);
      }
    }
    for (const kid of childrenMap[cur.frameId] ?? []) {
      focusIds.add(kid.frameId);
    }
  } else {
    const latest = relevant[relevant.length - 1];
    if (latest) {
      focusIds.add(latest.frameId);
      if (latest.parentFrameId && byId[latest.parentFrameId]) {
        focusIds.add(latest.parentFrameId);
      }
    }
  }

  if (focusIds.size === 0) return { cx: 0.5, cy: 0.5, zoom: 1 };

  let minFx = Infinity;
  let maxFx = -Infinity;
  let minFy = Infinity;
  let maxFy = -Infinity;
  for (const fid of focusIds) {
    const p = posById[fid];
    if (!p) continue;
    minFx = Math.min(minFx, p.x - nodeW / 2 - 110);
    maxFx = Math.max(maxFx, p.x + nodeW / 2 + 110);
    minFy = Math.min(minFy, p.y - nodeH / 2 - 72);
    maxFy = Math.max(maxFy, p.y + nodeH / 2 + 72);
  }
  if (!Number.isFinite(minFx)) return { cx: 0.5, cy: 0.5, zoom: 1 };

  const boxW = Math.max(nodeW + 260, maxFx - minFx);
  const boxH = Math.max(nodeH + 180, maxFy - minFy);
  const rawZoom = Math.min(totalW / boxW, totalH / boxH);
  const zoom = relevant.length === 1 ? 1.08 : Math.max(1, Math.min(1.18, rawZoom));
  const half = 0.5 / zoom;
  const cx = Math.max(half, Math.min(1 - half, (minFx + maxFx) / 2 / totalW));
  const cy = Math.max(half, Math.min(1 - half, (minFy + maxFy) / 2 / totalH));
  return { cx, cy, zoom };
}

/**
 * Extracts progressive active-function code (revealed line by line, typing each line ONCE),
 * live variables (with structured 1D array cells for Manim box rendering), narration,
 * stdout, and smart camera focus for `stepIndex`.
 */
export function collectStepExportData(
  trace: TracePayload,
  stepIndex: number,
  locale: Locale,
  previouslyRevealed?: Set<number>
): StepExportSnapshot {
  const resolved = resolveStepState(trace, stepIndex);
  const sourceLines = trace.sourceCode.split('\n');
  const totalSteps = trace.steps.length;

  if (!resolved) {
    return {
      stepIndex,
      totalSteps,
      line: 1,
      nextLine: null,
      activeFnName: null,
      codeLines: [],
      variables: [],
      narration: '',
      stdout: '',
      camera: { cx: 0.5, cy: 0.5, zoom: 1 },
    };
  }

  const step = resolved.step;
  const topFrame = resolved.callStack[resolved.callStack.length - 1];
  const activeFnName = topFrame?.functionName ?? null;
  const range = activeFnName ? trace.functionRanges[activeFnName] : undefined;

  const startBound = range ? range.startLine : 1;
  const endBound = range ? Math.min(range.endLine, sourceLines.length) : sourceLines.length;

  const shown = new Set<number>();
  if (range) shown.add(range.startLine);

  for (let i = 0; i <= stepIndex; i++) {
    const ln = getStepLine(trace, i);
    if (ln >= startBound && ln <= endBound) {
      if (getStepEventType(trace, i) !== 'call' || i === stepIndex) {
        shown.add(ln);
      }
    }
  }
  if (step.line >= startBound && step.line <= endBound) shown.add(step.line);
  if (step.nextLine && step.nextLine >= startBound && step.nextLine <= endBound) {
    shown.add(step.nextLine);
  }

  const sortedLines = Array.from(shown).sort((a, b) => a - b);
  const codeLines: ProgressiveCodeLine[] = sortedLines.map((ln) => {
    const isCurrent = step.line === ln;
    const isNext = step.nextLine === ln && !isCurrent;
    // Animate typing strictly when a line appears for the FIRST time in the export
    const isNew = previouslyRevealed ? !previouslyRevealed.has(ln) : isCurrent;
    return {
      lineNum: ln,
      text: sourceLines[ln - 1] ?? '',
      isCurrent,
      isNext,
      isNew,
    };
  });

  const mutMap = new Map<string, { oldSummary?: string; indices: number[] }>();
  for (const m of step.mutations) {
    const prev = mutMap.get(m.variableName);
    const idxs = prev ? [...prev.indices, ...m.indices] : [...m.indices];
    mutMap.set(m.variableName, { oldSummary: m.oldSummary ?? prev?.oldSummary, indices: idxs });
  }

  const orderedEntries: Array<[string, number]> = [
    ...Object.entries(resolved.globals),
    ...Object.entries(topFrame?.args ?? {}),
    ...Object.entries(topFrame?.locals ?? {}),
  ];
  const dedup = new Map<string, number>();
  for (const [k, vid] of orderedEntries) dedup.set(k, vid);

  const variables: ExportVarItem[] = [];
  for (const [name, vid] of dedup.entries()) {
    const val = trace.valuePool[vid];
    if (!val) continue;
    const mut = mutMap.get(name);
    let arrayCells: string[] | undefined;
    if (val.kind === 'array' && !val.is2D) {
      const elems = readArrayElements(val);
      if (elems.length > 0 && elems.length <= 14) {
        arrayCells = elems.map((eid) => formatTraceValueShort(trace.valuePool, eid));
      }
    }
    variables.push({
      name,
      typeName: val.typeName,
      value: formatTraceValueShort(trace.valuePool, vid),
      oldValue: mut?.oldSummary,
      mutated: Boolean(mut),
      ...(arrayCells ? { arrayCells } : {}),
      ...(mut?.indices.length ? { mutatedIndices: mut.indices } : {}),
    });
  }
  // Keep stable declaration/scope order so variables never jump horizontally

  const recView = trace.detectedViews.find((v) => v.type === 'recursion_tree');
  const camera: SmartCameraTarget = recView?.primaryVars[0]
    ? computeRecursionFocusCamera(trace, stepIndex, recView.primaryVars[0])
    : { cx: 0.5, cy: 0.5, zoom: 1 };

  return {
    stepIndex,
    totalSteps,
    line: step.line,
    nextLine: step.nextLine,
    activeFnName,
    codeLines,
    variables,
    narration: t(locale, step.narration.key, step.narration.params).replace(/\\n/g, '↵'),
    stdout: getStdoutAtStep(trace, stepIndex),
    camera,
  };
}

export function buildInteractivePresentationHtml(options: {
  slides: PresentationSlide[];
  title: string;
  locale: Locale;
  theme: ThemeMode;
  style: ExportStyle;
  orientation: ExportOrientation;
  speed: ExportSpeed;
  dynamicZoom: boolean;
  typewriter: boolean;
}): string {
  const { slides, title, locale, theme, style, orientation, speed, dynamicZoom, typewriter } =
    options;
  const isEs = locale === 'es';
  const preparedSlides = slides.map((s) => ({
    ...s,
    svgMarkup: style === 'manim' ? restyleSvgForManim(s.svgMarkup) : s.svgMarkup,
    tokenizedLines: s.codeLines.map((ln) => ({
      ...ln,
      tokens: tokenizeCodeLine(ln.text),
    })),
  }));

  const safeJson = JSON.stringify({
    slides: preparedSlides,
    style,
    orientation,
    speed,
    dynamicZoom,
    typewriter,
    theme,
    labels: {
      code: isEs ? 'Código (función activa)' : 'Code (active function)',
      viz: isEs ? 'Visualización' : 'Visualization',
      vars: isEs ? 'Variables y valores' : 'Variables & values',
      output: isEs ? 'Salida' : 'Output',
      step: isEs ? 'Paso' : 'Step',
      play: isEs ? 'Reproducir' : 'Play',
      pause: isEs ? 'Pausa' : 'Pause',
      horizontal: '16:9',
      vertical: '9:16',
      zoom: isEs ? 'Zoom' : 'Zoom',
      styleManim: 'Manim',
      styleStudio: isEs ? 'Estudio' : 'Studio',
      fullscreen: isEs ? 'Pantalla completa' : 'Fullscreen',
    },
  }).replace(/<\/script/gi, '<\\/script');

  const safeTitle = title
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

  return `<!doctype html>
<html lang="${locale}" data-theme="${theme}" data-style="${style}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>VisualMania · ${safeTitle}</title>
<style>
  :root {
    --bg-canvas: #000000;
    --bg-stage: #000000;
    --bg-panel: #000000;
    --bg-elevated: #0A0A0D;
    --bg-control: #1A1A20;
    --border-subtle: #222229;
    --border-active: #3B3B45;
    --text-primary: #FFFFFF;
    --text-secondary: #D4D4D8;
    --text-muted: #71717A;
    --accent-blue: #58C4DD;
    --accent-red: #FC6255;
    --accent-green: #83C167;
    --accent-amber: #F4D03F;
    --accent-run: #249650;
  }
  [data-style='studio'][data-theme='dark'] {
    --bg-canvas: #0F0F0F;
    --bg-stage: #141416;
    --bg-panel: #1A1A1C;
    --bg-elevated: #222226;
    --bg-control: #2A2A2E;
    --border-subtle: #27272A;
    --border-active: #3A3A40;
    --text-primary: #F4F4F5;
    --text-secondary: #A1A1AA;
    --accent-blue: #3B82F6;
    --accent-red: #F67070;
    --accent-green: #22C55E;
    --accent-amber: #EAB308;
  }
  [data-style='studio'][data-theme='light'] {
    --bg-canvas: #F0F1F4;
    --bg-stage: #FAFAFB;
    --bg-panel: #FFFFFF;
    --bg-elevated: #F7F8FA;
    --bg-control: #E8EBEF;
    --border-subtle: #E2E4E9;
    --border-active: #C9CED8;
    --text-primary: #18181B;
    --text-secondary: #52525B;
    --text-muted: #8B909E;
    --accent-blue: #3B82F6;
    --accent-red: #F67070;
    --accent-green: #22C55E;
    --accent-amber: #EAB308;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: var(--bg-canvas); color: var(--text-primary);
    font-family: Georgia, 'Times New Roman', serif;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  [data-style='studio'] body {
    font-family: 'Inter', system-ui, -apple-system, sans-serif;
  }
  .deck { display: flex; flex-direction: column; width: 100%; height: 100%; }

  .stage-wrap {
    flex: 1; min-height: 0; padding: 14px 20px 6px;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    overflow: hidden; position: relative;
  }
  .narration-line {
    font-size: 18px; font-weight: 400; color: var(--text-secondary);
    text-align: center; margin-bottom: 10px; min-height: 24px; letter-spacing: 0.01em;
    transition: opacity 240ms ease;
  }
  .slide {
    width: 100%; flex: 1; min-height: 0; display: grid; gap: 16px;
  }
  .slide.horizontal {
    grid-template-columns: minmax(280px, 31%) 1fr minmax(250px, 25%);
    grid-template-rows: 1fr;
    grid-template-areas: "code viz vars";
  }
  .slide.vertical {
    max-width: 640px;
    grid-template-columns: 1fr;
    grid-template-rows: auto 1fr minmax(140px, 28%);
    grid-template-areas: "vars" "viz" "code";
  }

  .pane {
    min-width: 0; min-height: 0; display: flex; flex-direction: column;
    overflow: hidden;
  }
  [data-style='studio'] .pane {
    background: var(--bg-panel); border: 1px solid var(--border-subtle);
    border-radius: 10px;
  }
  .pane-hdr {
    display: none;
    height: 32px; flex-shrink: 0; background: var(--bg-elevated);
    border-bottom: 1px solid var(--border-subtle); padding: 0 12px;
    align-items: center; justify-content: space-between;
    font-family: 'Inter', system-ui, sans-serif; font-size: 12px; font-weight: 600;
  }
  [data-style='studio'] .pane-hdr { display: flex; }

  .pane-code { grid-area: code; justify-content: center; }
  .pane-viz { grid-area: viz; }
  .pane-vars { grid-area: vars; justify-content: center; }

  /* Manim clean code styling */
  .code-body {
    flex: 1; min-height: 0; overflow: auto; padding: 8px 6px;
    display: flex; flex-direction: column; justify-content: center;
    font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, Menlo, monospace;
    font-variant-ligatures: none; font-size: 15px; line-height: 26px;
  }
  .code-line {
    display: flex; align-items: center; padding: 1px 10px; white-space: pre;
    border-radius: 4px; opacity: 0.6; transition: opacity 220ms ease, background-color 220ms ease;
  }
  .code-line.current {
    opacity: 1; background: rgba(88, 196, 221, 0.12);
    box-shadow: inset 3px 0 0 0 var(--accent-blue);
  }
  .code-line.next {
    opacity: 0.82; box-shadow: inset 2px 0 0 0 rgba(244, 208, 63, 0.55);
  }
  .ln-mark {
    width: 18px; flex-shrink: 0; font-size: 12px; font-weight: 700;
    display: inline-block; user-select: none;
  }
  .tok-keyword { color: #FC6255; font-weight: 600; }
  .tok-type { color: #58C4DD; }
  .tok-number { color: #F4D03F; }
  .tok-string { color: #83C167; }
  .tok-func { color: #58C4DD; }
  .tok-comment { color: #6B7280; font-style: italic; }
  .tok-plain { color: var(--text-primary); }
  .caret {
    display: inline-block; width: 2px; height: 17px; background: var(--accent-blue);
    vertical-align: text-bottom; margin-left: 2px; animation: blink 0.65s step-end infinite;
  }
  @keyframes blink { 50% { opacity: 0; } }

  /* Visualization camera viewport */
  .viz-viewport {
    flex: 1; min-height: 0; background: var(--bg-stage); position: relative;
    overflow: hidden; display: flex; align-items: center; justify-content: center;
  }
  .viz-camera {
    width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;
    transform-origin: 50% 50%;
    transition: transform 640ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease;
    will-change: transform;
  }
  .viz-camera svg {
    width: 100%; height: 100%; max-width: 100%; max-height: 100%; display: block;
  }

  /* Manim math variables & white-bordered array boxes */
  .vars-body {
    padding: 8px 6px; display: flex; flex-direction: column; gap: 12px;
    align-items: center; justify-content: center; overflow: auto;
  }
  .scalars-row {
    display: flex; flex-wrap: wrap; gap: 14px 22px; justify-content: center; align-items: baseline;
  }
  .scalar-eq {
    font-size: 22px; line-height: 1.2; color: var(--text-primary);
    transition: color 220ms ease, transform 220ms ease;
  }
  .scalar-eq .vname { color: var(--accent-blue); font-style: italic; }
  .scalar-eq.mut .vname, .scalar-eq.mut .vval { color: var(--accent-red); }
  .scalar-eq .vold { text-decoration: line-through; color: var(--text-muted); font-size: 16px; margin-right: 6px; }

  .arr-block { display: flex; flex-direction: column; align-items: center; gap: 5px; }
  .arr-title { font-size: 15px; color: var(--text-secondary); font-style: italic; }
  .arr-cells { display: inline-flex; border: 1.5px solid #E5E7EB; }
  .arr-cell {
    min-width: 38px; height: 38px; padding: 0 7px;
    display: flex; align-items: center; justify-content: center;
    border-right: 1px solid #E5E7EB; font-size: 18px; color: #FFFFFF;
    font-variant-numeric: tabular-nums; position: relative;
    transition: background-color 220ms ease, box-shadow 220ms ease;
  }
  .arr-cell:last-child { border-right: none; }
  .arr-cell.mut {
    box-shadow: inset 0 0 0 2px #FC6255; background: rgba(252, 98, 85, 0.18); color: #FC6255;
  }
  .arr-idx-row { display: inline-flex; }
  .arr-idx { min-width: 38px; text-align: center; font-size: 11px; color: var(--text-muted); font-family: 'Inter', sans-serif; }

  .stdout-math {
    font-size: 20px; color: var(--accent-green); text-align: center;
    padding-top: 4px; white-space: pre-wrap;
  }
  .watermark {
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 22px; letter-spacing: 0.03em; color: rgba(255, 255, 255, 0.22);
    text-align: center; padding: 2px 0 4px; user-select: none;
  }
  [data-style='studio'] .watermark { display: none; }

  .controls {
    height: 46px; flex-shrink: 0; background: #0B0B0E;
    border-top: 1px solid #1E1E24; padding: 0 14px;
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    font-family: 'Inter', system-ui, sans-serif;
  }
  .btn-group { display: flex; align-items: center; gap: 5px; }
  button {
    height: 28px; padding: 0 10px; border-radius: 6px; border: 1px solid #2A2A32;
    background: #141418; color: #E4E4E7; font-size: 11.5px; font-weight: 600;
    cursor: pointer; display: inline-flex; align-items: center; gap: 5px;
  }
  button:hover { background: #22222A; border-color: #3F3F46; }
  button.primary { background: var(--accent-run); border-color: transparent; color: #fff; }
  button.active { border-color: var(--accent-blue); color: var(--accent-blue); }
  .scrubber { flex: 1; max-width: 360px; accent-color: var(--accent-blue); cursor: pointer; }
  .step-txt { font-size: 11.5px; color: #A1A1AA; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
</head>
<body>
<div class="deck">
  <main class="stage-wrap">
    <div id="narration" class="narration-line"></div>
    <div id="slide" class="slide ${orientation}">
      <section class="pane pane-code">
        <div class="pane-hdr"><span id="codeHdr"></span><span id="fnBadge"></span></div>
        <div id="codeBody" class="code-body"></div>
      </section>

      <section class="pane pane-viz">
        <div class="pane-hdr"><span id="vizHdr"></span><span id="camBadge"></span></div>
        <div class="viz-viewport">
          <div id="vizCamera" class="viz-camera"></div>
        </div>
      </section>

      <section class="pane pane-vars">
        <div class="pane-hdr"><span id="varsHdr"></span><span id="varsCount"></span></div>
        <div id="varsBody" class="vars-body"></div>
      </section>
    </div>
    <div class="watermark">VisualMania</div>
  </main>

  <footer class="controls">
    <div class="btn-group">
      <button id="prevBtn" type="button">◀</button>
      <button id="playBtn" class="primary" type="button"></button>
      <button id="nextBtn" type="button">▶</button>
      <span id="stepBadge" class="step-txt"></span>
    </div>

    <input id="scrubber" class="scrubber" type="range" min="0" max="${Math.max(0, slides.length - 1)}" value="0" />

    <div class="btn-group">
      <button id="spd025" type="button">0.25x</button>
      <button id="spd05" type="button">0.5x</button>
      <button id="spd1" type="button">1x</button>
      <button id="orientBtn" type="button"></button>
      <button id="zoomBtn" type="button"></button>
      <button id="fsBtn" type="button">⛶</button>
    </div>
  </footer>
</div>

<script>
(() => {
  const DATA = ${safeJson};
  const slides = DATA.slides || [];
  let idx = 0;
  let playing = false;
  let speed = DATA.speed || 0.5;
  let orientation = DATA.orientation || 'horizontal';
  let dynamicZoom = DATA.dynamicZoom !== false;
  let typewriterEnabled = DATA.typewriter !== false;
  let playTimer = null;
  let typeTimer = null;

  const $ = (id) => document.getElementById(id);
  $('codeHdr').textContent = DATA.labels.code;
  $('vizHdr').textContent = DATA.labels.viz;
  $('varsHdr').textContent = DATA.labels.vars;
  $('fsBtn').title = DATA.labels.fullscreen;

  const clearTimers = () => {
    if (playTimer) { clearTimeout(playTimer); playTimer = null; }
    if (typeTimer) { clearInterval(typeTimer); typeTimer = null; }
  };

  const syncButtons = () => {
    $('playBtn').textContent = playing ? '❚❚ ' + DATA.labels.pause : '▶ ' + DATA.labels.play;
    $('orientBtn').textContent = orientation === 'horizontal' ? DATA.labels.horizontal : DATA.labels.vertical;
    $('zoomBtn').textContent = DATA.labels.zoom;
    $('zoomBtn').className = dynamicZoom ? 'active' : '';
    $('spd025').className = speed === 0.25 ? 'active' : '';
    $('spd05').className = speed === 0.5 ? 'active' : '';
    $('spd1').className = speed === 1 ? 'active' : '';
    $('slide').className = 'slide ' + orientation;
  };

  const appendTokens = (parent, tokens, limitChars) => {
    let rem = limitChars;
    for (const tk of tokens) {
      if (rem <= 0) break;
      const chunk = tk.text.slice(0, rem);
      rem -= chunk.length;
      const sp = document.createElement('span');
      sp.className = 'tok-' + tk.kind;
      sp.textContent = chunk;
      parent.appendChild(sp);
    }
  };

  const renderSlide = (newIdx) => {
    if (!slides.length) return;
    if (typeTimer) { clearInterval(typeTimer); typeTimer = null; }
    idx = Math.max(0, Math.min(slides.length - 1, newIdx));
    const s = slides[idx];

    $('narration').textContent = s.narration || '';
    $('stepBadge').textContent = (idx + 1) + ' / ' + slides.length;
    $('scrubber').value = String(idx);
    $('fnBadge').textContent = s.activeFnName ? s.activeFnName + '()' : 'L' + s.line;

    // Visualization + smooth Dynamic Camera Zoom
    const camEl = $('vizCamera');
    camEl.innerHTML = s.svgMarkup;
    if (dynamicZoom && s.camera && s.camera.zoom > 1.02) {
      const z = s.camera.zoom;
      const tx = (0.5 - s.camera.cx) * 100 * z;
      const ty = (0.5 - s.camera.cy) * 100 * z;
      camEl.style.transform = 'translate(' + tx.toFixed(2) + '%, ' + ty.toFixed(2) + '%) scale(' + z.toFixed(3) + ')';
      $('camBadge').textContent = Math.round(z * 100) + '%';
    } else {
      camEl.style.transform = 'translate(0%, 0%) scale(1)';
      $('camBadge').textContent = '100%';
    }

    // Variables panel (Manim serif math + white-bordered array boxes)
    const varsBody = $('varsBody');
    varsBody.innerHTML = '';
    $('varsCount').textContent = String(s.variables.length);

    const scalars = s.variables.filter((v) => !v.arrayCells).slice(0, 8);
    const arrays = s.variables.filter((v) => v.arrayCells && v.arrayCells.length > 0).slice(0, 2);

    if (scalars.length > 0) {
      const sRow = document.createElement('div');
      sRow.className = 'scalars-row';
      for (const v of scalars) {
        const eq = document.createElement('div');
        eq.className = 'scalar-eq' + (v.mutated ? ' mut' : '');
        const vn = document.createElement('span');
        vn.className = 'vname';
        vn.textContent = v.name;
        eq.appendChild(vn);
        eq.appendChild(document.createTextNode(' = '));
        if (v.oldValue) {
          const ov = document.createElement('span');
          ov.className = 'vold';
          ov.textContent = v.oldValue + ' →';
          eq.appendChild(ov);
        }
        const vv = document.createElement('span');
        vv.className = 'vval';
        vv.textContent = v.value;
        eq.appendChild(vv);
        sRow.appendChild(eq);
      }
      varsBody.appendChild(sRow);
    }

    for (const arr of arrays) {
      const wrap = document.createElement('div');
      wrap.className = 'arr-block';
      const ttl = document.createElement('div');
      ttl.className = 'arr-title';
      ttl.textContent = arr.name;
      wrap.appendChild(ttl);

      const mutSet = new Set(arr.mutatedIndices || []);
      const row = document.createElement('div');
      row.className = 'arr-cells';
      arr.arrayCells.forEach((cellVal, ci) => {
        const c = document.createElement('div');
        c.className = 'arr-cell' + (mutSet.has(ci) ? ' mut' : '');
        c.textContent = cellVal;
        row.appendChild(c);
      });
      wrap.appendChild(row);

      const idxRow = document.createElement('div');
      idxRow.className = 'arr-idx-row';
      arr.arrayCells.forEach((_, ci) => {
        const ix = document.createElement('div');
        ix.className = 'arr-idx';
        ix.textContent = String(ci);
        idxRow.appendChild(ix);
      });
      wrap.appendChild(idxRow);
      varsBody.appendChild(wrap);
    }

    if (s.stdout) {
      const outEl = document.createElement('div');
      outEl.className = 'stdout-math';
      outEl.textContent = s.stdout.trim();
      varsBody.appendChild(outEl);
    }

    // Syntax-highlighted progressive code (types ONLY newly revealed lines!)
    const codeBody = $('codeBody');
    codeBody.innerHTML = '';
    const toAnimate = [];

    for (const ln of s.tokenizedLines) {
      const div = document.createElement('div');
      div.className = 'code-line' + (ln.isCurrent ? ' current' : ln.isNext ? ' next' : '');

      const mk = document.createElement('span');
      mk.className = 'ln-mark';
      mk.style.color = ln.isCurrent ? 'var(--accent-blue)' : ln.isNext ? 'var(--accent-amber)' : 'transparent';
      mk.textContent = ln.isCurrent ? '▸' : ln.isNext ? '·' : '';
      div.appendChild(mk);

      const txtWrap = document.createElement('span');
      if (typewriterEnabled && ln.isNew && ln.text.trim().length > 0) {
        toAnimate.push({ el: txtWrap, tokens: ln.tokens, total: ln.text.length });
      } else {
        appendTokens(txtWrap, ln.tokens, ln.text.length);
      }
      div.appendChild(txtWrap);
      codeBody.appendChild(div);
      if (ln.isCurrent) div.scrollIntoView({ block: 'nearest' });
    }

    if (toAnimate.length > 0) {
      const target = toAnimate[toAnimate.length - 1];
      for (let i = 0; i < toAnimate.length - 1; i++) {
        appendTokens(toAnimate[i].el, toAnimate[i].tokens, toAnimate[i].total);
      }
      let cPos = 0;
      const caret = document.createElement('span');
      caret.className = 'caret';
      target.el.parentElement.appendChild(caret);
      const charsPerTick = Math.max(3, Math.ceil(target.total / 9));
      const stepMs = Math.max(10, Math.round(15 / speed));
      typeTimer = setInterval(() => {
        cPos = Math.min(target.total, cPos + charsPerTick);
        target.el.innerHTML = '';
        appendTokens(target.el, target.tokens, cPos);
        if (cPos >= target.total) {
          clearInterval(typeTimer);
          typeTimer = null;
          caret.remove();
        }
      }, stepMs);
    }

    syncButtons();
  };

  const scheduleNext = () => {
    if (!playing) return;
    const delayMs = Math.round(1100 / speed);
    playTimer = setTimeout(() => {
      if (!playing) return;
      if (idx < slides.length - 1) {
        renderSlide(idx + 1);
        scheduleNext();
      } else {
        playing = false;
        syncButtons();
      }
    }, delayMs);
  };

  const togglePlay = () => {
    playing = !playing;
    if (playTimer) { clearTimeout(playTimer); playTimer = null; }
    if (playing) {
      if (idx >= slides.length - 1) renderSlide(0);
      scheduleNext();
    }
    syncButtons();
  };

  $('prevBtn').onclick = () => { playing = false; clearTimers(); renderSlide(idx - 1); };
  $('nextBtn').onclick = () => { playing = false; clearTimers(); renderSlide(idx + 1); };
  $('playBtn').onclick = togglePlay;
  $('scrubber').oninput = (e) => { playing = false; clearTimers(); renderSlide(Number(e.target.value)); };
  $('spd025').onclick = () => { speed = 0.25; syncButtons(); if (playing) { clearTimeout(playTimer); scheduleNext(); } };
  $('spd05').onclick = () => { speed = 0.5; syncButtons(); if (playing) { clearTimeout(playTimer); scheduleNext(); } };
  $('spd1').onclick = () => { speed = 1; syncButtons(); if (playing) { clearTimeout(playTimer); scheduleNext(); } };
  $('orientBtn').onclick = () => { orientation = orientation === 'horizontal' ? 'vertical' : 'horizontal'; syncButtons(); };
  $('zoomBtn').onclick = () => { dynamicZoom = !dynamicZoom; renderSlide(idx); };
  $('fsBtn').onclick = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  };

  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); playing = false; clearTimers(); renderSlide(idx + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); playing = false; clearTimers(); renderSlide(idx - 1); }
    else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'f' || e.key === 'F') { $('fsBtn').click(); }
  });

  renderSlide(0);
})();
</script>
</body>
</html>`;
}
