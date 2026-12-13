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

function escapeSvgXml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Remaps VisualMania SVG markup into a pure-black Manim / 3Blue1Brown palette so
 * trees, arrays, graphs, and DP tables float seamlessly over #000000.
 */
export function restyleSvgForManim(svgMarkup: string, theme: ThemeMode = 'dark'): string {
  if (svgMarkup.includes('data-manim-styled="1"')) return svgMarkup;
  let out = svgMarkup
    .replaceAll('#141416', '#000000')
    .replaceAll('#0F0F0F', '#000000')
    .replaceAll('#0f0f0f', '#000000')
    .replaceAll('#1A1A1C', '#0A0A0D')
    .replaceAll('#222226', '#101015')
    .replaceAll('#27272A', '#3B3B45')
    .replaceAll('#3B82F6', '#58C4DD')
    .replaceAll('#22C55E', '#83C167')
    .replaceAll('#F67070', '#FC6255')
    .replaceAll('#EAB308', '#F4D03F');

  if (theme === 'light') {
    out = out
      .replaceAll('#FAFAFB', '#000000')
      .replaceAll('#F0F1F4', '#000000')
      .replaceAll('#FFFFFF', '#0A0A0D')
      .replaceAll('#F7F8FA', '#101015')
      .replaceAll('#E2E4E9', '#3B3B45')
      .replaceAll('#C9CED8', '#525260')
      .replaceAll('#18181B', '#FFFFFF')
      .replaceAll('#52525B', '#D4D4D8');
  }

  out = out.replace(/font-family="[^"]*"/g, 'font-family="Georgia, \'Times New Roman\', serif"');
  return out;
}

export interface StableRecursionLayout {
  allNodes: CallGraphNode[];
  byId: Record<string, CallGraphNode>;
  childrenMap: Record<string, CallGraphNode[]>;
  posById: Record<string, { x: number; y: number }>;
  nodeW: number;
  nodeH: number;
  totalW: number;
  totalH: number;
}

const stableLayoutCache = new WeakMap<TracePayload, Map<string, StableRecursionLayout>>();

export function getStableRecursionLayout(
  trace: TracePayload,
  fnName: string
): StableRecursionLayout | null {
  let perTrace = stableLayoutCache.get(trace);
  if (!perTrace) {
    perTrace = new Map<string, StableRecursionLayout>();
    stableLayoutCache.set(trace, perTrace);
  }
  const cached = perTrace.get(fnName);
  if (cached) return cached;

  const allNodes = Object.values(trace.callGraphNodes)
    .filter((n) => n.functionName === fnName)
    .sort((a, b) => a.createdAtStep - b.createdAtStep);
  if (allNodes.length === 0) return null;

  const byId: Record<string, CallGraphNode> = {};
  const childrenMap: Record<string, CallGraphNode[]> = {};
  for (const n of allNodes) {
    byId[n.frameId] = n;
    childrenMap[n.frameId] = [];
  }
  const roots: CallGraphNode[] = [];
  for (const n of allNodes) {
    if (n.parentFrameId && byId[n.parentFrameId]) {
      childrenMap[n.parentFrameId].push(n);
    } else {
      roots.push(n);
    }
  }

  const sampleLabelLen = Math.max(
    12,
    ...allNodes.map((n) => (n.functionName + '(' + n.argsSummary + ')').length)
  );
  const nodeW = Math.min(204, Math.max(114, sampleLabelLen * 7.4 + 24));
  const nodeH = 44;
  const xGap = nodeW + 22;
  const yGap = 86;

  const posById: Record<string, { x: number; y: number }> = {};
  let leafCursor = 0;

  const assignPos = (node: CallGraphNode, depth: number): number => {
    const kids = childrenMap[node.frameId] || [];
    let x: number;
    if (kids.length === 0) {
      x = leafCursor * xGap + nodeW / 2 + 36;
      leafCursor++;
    } else {
      const kidXs = kids.map((k) => assignPos(k, depth + 1));
      x = (kidXs[0] + kidXs[kidXs.length - 1]) / 2;
    }
    const y = depth * yGap + 46;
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
  const totalW = Math.max(520, Math.ceil(maxX + 44));
  const totalH = Math.max(220, Math.ceil(maxY + 46));

  const layout: StableRecursionLayout = {
    allNodes,
    byId,
    childrenMap,
    posById,
    nodeW,
    nodeH,
    totalW,
    totalH,
  };
  perTrace.set(fnName, layout);
  return layout;
}

/**
 * Pure, DOM-free SVG generator for RecursionTreeVisualizer using pre-computed full-tree
 * positions so nodes never jump horizontally as new branches appear.
 */
export function buildStableRecursionTreeSvg(
  trace: TracePayload,
  stepIndex: number,
  fnName: string,
  locale: Locale,
  style: ExportStyle,
  theme: ThemeMode
): { svg: string; width: number; height: number } | null {
  const layout = getStableRecursionLayout(trace, fnName);
  if (!layout) return null;

  const resolved = resolveStepState(trace, stepIndex);
  const activeFrameIds = new Set((resolved?.callStack ?? []).map((f) => f.frameId));
  const topFrameId = resolved?.callStack[resolved.callStack.length - 1]?.frameId ?? null;

  const isManim = style === 'manim';
  const pal = isManim
    ? {
        bgStage: '#000000',
        bgPanel: '#0A0A0D',
        bgElevated: '#121218',
        borderSubtle: '#3B3B45',
        borderActive: '#5E5E6E',
        textPrimary: '#FFFFFF',
        textSecondary: '#D4D4D8',
        blue: '#58C4DD',
        blueFill: 'rgba(88, 196, 221, 0.16)',
        green: '#83C167',
        greenFill: 'rgba(131, 193, 103, 0.14)',
        amber: '#F4D03F',
        amberFill: 'rgba(244, 208, 63, 0.14)',
        font: "Georgia, 'Times New Roman', serif",
      }
    : theme === 'light'
    ? {
        bgStage: '#FAFAFB',
        bgPanel: '#FFFFFF',
        bgElevated: '#F7F8FA',
        borderSubtle: '#E2E4E9',
        borderActive: '#C9CED8',
        textPrimary: '#18181B',
        textSecondary: '#52525B',
        blue: '#3B82F6',
        blueFill: 'rgba(59, 130, 246, 0.12)',
        green: '#22C55E',
        greenFill: 'rgba(34, 197, 94, 0.12)',
        amber: '#EAB308',
        amberFill: 'rgba(234, 179, 8, 0.12)',
        font: 'Inter, system-ui, sans-serif',
      }
    : {
        bgStage: '#141416',
        bgPanel: '#1A1A1C',
        bgElevated: '#222226',
        borderSubtle: '#27272A',
        borderActive: '#3A3A40',
        textPrimary: '#F4F4F5',
        textSecondary: '#A1A1AA',
        blue: '#3B82F6',
        blueFill: 'rgba(59, 130, 246, 0.14)',
        green: '#22C55E',
        greenFill: 'rgba(34, 197, 94, 0.12)',
        amber: '#EAB308',
        amberFill: 'rgba(234, 179, 8, 0.12)',
        font: 'Inter, system-ui, sans-serif',
      };

  const w = layout.totalW;
  const h = layout.totalH;
  const hw = layout.nodeW / 2;
  const hh = layout.nodeH / 2;
  const baseLabel = t(locale, 'viz.baseCase');
  const memoPrefix = t(locale, 'viz.memoPrefix');

  const visibleNodes = layout.allNodes.filter((n) => n.createdAtStep <= stepIndex);
  const visibleIds = new Set(visibleNodes.map((n) => n.frameId));

  const parts: string[] = [
    '<svg xmlns="http://www.w3.org/2000/svg"' +
      (isManim ? ' data-manim-styled="1"' : '') +
      ' width="' +
      w +
      '" height="' +
      h +
      '" viewBox="0 0 ' +
      w +
      ' ' +
      h +
      '">',
    '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="' + pal.bgStage + '"/>',
  ];

  // Edges
  for (const node of visibleNodes) {
    if (!node.parentFrameId || !visibleIds.has(node.parentFrameId)) continue;
    const fromPos = layout.posById[node.parentFrameId];
    const toPos = layout.posById[node.frameId];
    if (!fromPos || !toPos) continue;

    const isActiveBranch =
      activeFrameIds.has(node.parentFrameId) && activeFrameIds.has(node.frameId);
    const isRet = node.returnedAtStep !== null && node.returnedAtStep <= stepIndex;
    const midX = (fromPos.x + toPos.x) / 2;
    const midY = (fromPos.y + toPos.y) / 2;
    const stroke = isActiveBranch ? pal.blue : isRet ? pal.borderActive : pal.borderSubtle;
    const sw = isActiveBranch ? 2.4 : 1.7;

    parts.push(
      '<path d="M ' +
        fromPos.x +
        ' ' +
        (fromPos.y + hh) +
        ' C ' +
        fromPos.x +
        ' ' +
        midY +
        ', ' +
        toPos.x +
        ' ' +
        midY +
        ', ' +
        toPos.x +
        ' ' +
        (toPos.y - hh) +
        '" fill="none" stroke="' +
        stroke +
        '" stroke-width="' +
        sw +
        '"' +
        (isActiveBranch ? ' stroke-dasharray="5 4"' : '') +
        '/>'
    );

    if (isRet && node.returnValueSummary && node.returnValueSummary !== 'void') {
      const badgeTxt = '↑ ' + node.returnValueSummary;
      const bw = Math.max(46, badgeTxt.length * 7.2 + 14);
      parts.push(
        '<rect x="' +
          (midX - bw / 2) +
          '" y="' +
          (midY - 10) +
          '" width="' +
          bw +
          '" height="20" rx="4" fill="' +
          pal.bgPanel +
          '" stroke="' +
          pal.amber +
          '" stroke-width="1.2"/>',
        '<text x="' +
          midX +
          '" y="' +
          (midY + 4) +
          '" text-anchor="middle" font-family="' +
          pal.font +
          '" font-size="11" font-weight="600" fill="' +
          pal.amber +
          '">' +
          escapeSvgXml(badgeTxt) +
          '</text>'
      );
    }
  }

  // Nodes
  for (const node of visibleNodes) {
    const pos = layout.posById[node.frameId];
    if (!pos) continue;
    const isTop = node.frameId === topFrameId;
    const isOnStack = activeFrameIds.has(node.frameId);
    const isRet = node.returnedAtStep !== null && node.returnedAtStep <= stepIndex;
    const isMemo = isRet && node.outcome === 'memo_hit';
    const isBase = isRet && node.outcome === 'base_case';

    let fill = pal.bgPanel;
    let stroke = pal.borderSubtle;
    let sw = 1.7;
    if (isTop) {
      fill = pal.blueFill;
      stroke = pal.blue;
      sw = 2.6;
    } else if (isOnStack) {
      fill = pal.bgElevated;
      stroke = pal.blue;
      sw = 2;
    } else if (isMemo) {
      fill = pal.amberFill;
      stroke = pal.amber;
      sw = 2;
    } else if (isBase) {
      fill = pal.greenFill;
      stroke = pal.green;
      sw = 2;
    }

    if (isTop) {
      parts.push(
        '<rect x="' +
          (pos.x - hw - 4) +
          '" y="' +
          (pos.y - hh - 4) +
          '" width="' +
          (layout.nodeW + 8) +
          '" height="' +
          (layout.nodeH + 8) +
          '" rx="9" fill="none" stroke="' +
          pal.blue +
          '" stroke-opacity="0.34" stroke-width="2.5"/>'
      );
    }

    const retLabel = isMemo
      ? memoPrefix + ' → ' + node.returnValueSummary
      : node.returnValueSummary === 'void'
      ? isBase
        ? baseLabel
        : 'done'
      : 'ret = ' + node.returnValueSummary;

    parts.push(
      '<rect x="' +
        (pos.x - hw) +
        '" y="' +
        (pos.y - hh) +
        '" width="' +
        layout.nodeW +
        '" height="' +
        layout.nodeH +
        '" rx="6" fill="' +
        fill +
        '" stroke="' +
        stroke +
        '" stroke-width="' +
        sw +
        '"/>',
      '<text x="' +
        pos.x +
        '" y="' +
        (pos.y + (isRet ? -4 : 4)) +
        '" text-anchor="middle" font-family="' +
        pal.font +
        '" font-size="12" font-weight="600" fill="' +
        pal.textPrimary +
        '">' +
        escapeSvgXml(node.functionName) +
        '(' +
        escapeSvgXml(node.argsSummary) +
        ')</text>'
    );

    if (isRet) {
      const retColor = isMemo ? pal.amber : isBase ? pal.green : pal.textSecondary;
      parts.push(
        '<text x="' +
          pos.x +
          '" y="' +
          (pos.y + 13) +
          '" text-anchor="middle" font-family="' +
          pal.font +
          '" font-size="10.5" font-weight="600" fill="' +
          retColor +
          '">' +
          escapeSvgXml(retLabel) +
          '</text>'
      );
    }
  }

  parts.push('</svg>');
  return { svg: parts.join(''), width: w, height: h };
}

/**
 * Computes the exact camera focus rectangle for RecursionTreeVisualizer frames using
 * stable full-tree coordinates and viewport-aspect-aware zoom:
 * - While expanding a branch: zooms tightly onto the active frame + parent + visible siblings/children.
 * - On return: shifts smoothly upward to the parent receiving the return value.
 * - On completion: zooms out cleanly to 1.0x to reveal the full tree.
 */
export function computeRecursionFocusCamera(
  trace: TracePayload,
  stepIndex: number,
  fnName: string,
  orientation: ExportOrientation = 'horizontal'
): SmartCameraTarget {
  const resolved = resolveStepState(trace, stepIndex);
  if (!resolved) return { cx: 0.5, cy: 0.5, zoom: 1 };

  const layout = getStableRecursionLayout(trace, fnName);
  if (!layout) return { cx: 0.5, cy: 0.5, zoom: 1 };

  const relevant = layout.allNodes.filter((n) => n.createdAtStep <= stepIndex);
  if (relevant.length === 0) return { cx: 0.5, cy: 0.5, zoom: 1 };

  if (!resolved.callStack.some((f) => f.functionName === fnName)) {
    return { cx: 0.5, cy: 0.5, zoom: 1 };
  }

  const visibleIds = new Set(relevant.map((n) => n.frameId));
  const topFrame = resolved.callStack[resolved.callStack.length - 1];
  const step = resolved.step;
  const focusIds = new Set<string>();

  const addVisibleSiblings = (parentId: string) => {
    for (const sib of layout.childrenMap[parentId] ?? []) {
      if (visibleIds.has(sib.frameId)) focusIds.add(sib.frameId);
    }
  };

  if (step.eventType === 'return') {
    const returningNode =
      relevant.find((n) => n.returnedAtStep === stepIndex) ??
      (topFrame && visibleIds.has(topFrame.frameId) ? layout.byId[topFrame.frameId] : undefined);
    if (returningNode) {
      focusIds.add(returningNode.frameId);
      if (returningNode.parentFrameId && visibleIds.has(returningNode.parentFrameId)) {
        focusIds.add(returningNode.parentFrameId);
        addVisibleSiblings(returningNode.parentFrameId);
      }
    }
  } else if (topFrame && visibleIds.has(topFrame.frameId)) {
    const cur = layout.byId[topFrame.frameId];
    focusIds.add(cur.frameId);
    if (cur.parentFrameId && visibleIds.has(cur.parentFrameId)) {
      focusIds.add(cur.parentFrameId);
      addVisibleSiblings(cur.parentFrameId);
    }
    for (const kid of layout.childrenMap[cur.frameId] ?? []) {
      if (visibleIds.has(kid.frameId)) focusIds.add(kid.frameId);
    }
  } else {
    const latest = relevant[relevant.length - 1];
    if (latest) {
      focusIds.add(latest.frameId);
      if (latest.parentFrameId && visibleIds.has(latest.parentFrameId)) {
        focusIds.add(latest.parentFrameId);
      }
    }
  }

  if (focusIds.size === 0) return { cx: 0.5, cy: 0.5, zoom: 1 };

  const padX = Math.max(96, layout.nodeW * 0.85);
  const padY = 82;
  let minFx = Infinity;
  let maxFx = -Infinity;
  let minFy = Infinity;
  let maxFy = -Infinity;
  for (const fid of focusIds) {
    const p = layout.posById[fid];
    if (!p) continue;
    minFx = Math.min(minFx, p.x - layout.nodeW / 2 - padX);
    maxFx = Math.max(maxFx, p.x + layout.nodeW / 2 + padX);
    minFy = Math.min(minFy, p.y - layout.nodeH / 2 - padY);
    maxFy = Math.max(maxFy, p.y + layout.nodeH / 2 + padY);
  }
  if (!Number.isFinite(minFx)) return { cx: 0.5, cy: 0.5, zoom: 1 };

  const boxW = Math.max(layout.nodeW * 2.3, maxFx - minFx);
  const boxH = Math.max(layout.nodeH * 3.4, maxFy - minFy);

  // Match the real export visualization viewport aspect ratio so wide trees zoom deeply
  const vpW = orientation === 'vertical' ? 1.35 : 0.96;
  const vpH = 1.0;
  const baseScale = Math.min(vpW / layout.totalW, vpH / layout.totalH);
  const idealZoom = Math.min(vpW / (boxW * baseScale), vpH / (boxH * baseScale));
  const maxZoom = orientation === 'vertical' ? 5.5 : 3.5;
  const zoom = Math.max(1, Math.min(maxZoom, idealZoom));

  const fullDrawW = layout.totalW * baseScale * zoom;
  const fullDrawH = layout.totalH * baseScale * zoom;
  const rawCx = (minFx + maxFx) / 2 / layout.totalW;
  const rawCy = (minFy + maxFy) / 2 / layout.totalH;

  let cx = 0.5;
  if (fullDrawW > vpW) {
    const halfX = Math.min(0.5, 0.5 * (vpW / fullDrawW));
    cx = Math.max(halfX, Math.min(1 - halfX, rawCx));
  }
  let cy = 0.5;
  if (fullDrawH > vpH) {
    const halfY = Math.min(0.5, 0.5 * (vpH / fullDrawH));
    cy = Math.max(halfY, Math.min(1 - halfY, rawCy));
  }

  return { cx, cy, zoom };
}

/**
 * Extracts progressive active-function code (revealed line by line, dedented for 9:16
 * readability and typing each line ONCE), live variables, narration, stdout, and camera.
 */
export function collectStepExportData(
  trace: TracePayload,
  stepIndex: number,
  locale: Locale,
  previouslyRevealed?: Set<number>,
  orientation: ExportOrientation = 'horizontal'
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
  const rawExpanded = sortedLines.map((ln) => (sourceLines[ln - 1] ?? '').replace(/\t/g, '  '));
  let minIndent = Infinity;
  for (const txt of rawExpanded) {
    if (txt.trim().length === 0) continue;
    const match = txt.match(/^ */);
    const spaces = match ? match[0].length : 0;
    if (spaces < minIndent) minIndent = spaces;
  }
  const trimIndent = Number.isFinite(minIndent) ? minIndent : 0;

  const codeLines: ProgressiveCodeLine[] = sortedLines.map((ln, idx) => {
    const isCurrent = step.line === ln;
    const isNext = step.nextLine === ln && !isCurrent;
    const isNew = previouslyRevealed ? !previouslyRevealed.has(ln) : isCurrent;
    return {
      lineNum: ln,
      text: rawExpanded[idx].slice(trimIndent),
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

  const recView = trace.detectedViews.find((v) => v.type === 'recursion_tree');
  const camera: SmartCameraTarget = recView?.primaryVars[0]
    ? computeRecursionFocusCamera(trace, stepIndex, recView.primaryVars[0], orientation)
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
    svgMarkup: style === 'manim' ? restyleSvgForManim(s.svgMarkup, theme) : s.svgMarkup,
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
      zoom: 'Zoom',
      guide: isEs ? 'Guía 9:16' : '9:16 Guide',
      clean: isEs ? 'Limpio (H)' : 'Clean (H)',
      cleanHint: isEs ? 'Pulsa H o Esc para mostrar controles' : 'Press H or Esc to show controls',
      styleManim: 'Manim',
      styleStudio: isEs ? 'Estudio' : 'Studio',
      fullscreen: isEs ? 'Pantalla completa' : 'Fullscreen',
    },
  }).replaceAll('<', '\\u003c');

  const safeTitle = title
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

  return `<!doctype html>
<html lang="${locale}" data-theme="${theme}" data-style="${style}">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'" />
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
    background: #070709; color: var(--text-primary);
    font-family: Georgia, 'Times New Roman', serif;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  [data-style='studio'] body {
    font-family: 'Inter', system-ui, -apple-system, sans-serif;
  }
  .deck { display: flex; flex-direction: column; width: 100%; height: 100%; background: #070709; }
  .deck.clean .controls { display: none; }

  .stage-wrap {
    flex: 1; min-height: 0; padding: 12px;
    display: flex; align-items: center; justify-content: center;
    overflow: hidden; position: relative;
    container-type: size;
  }
  .deck.clean .stage-wrap { padding: 0; }

  .frame-shell {
    width: 100%; height: 100%;
    background: var(--bg-canvas);
    display: flex; flex-direction: column;
    position: relative; overflow: hidden;
    padding: 14px 20px 8px;
    container-type: size;
  }
  .frame-shell.vertical {
    width: min(100cqw, calc(100cqh * 9 / 16));
    height: min(100cqh, calc(100cqw * 16 / 9));
    padding: 9.2cqh 4.8cqw 18.2cqh;
    border: 1px solid #222229;
    border-radius: 14px;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.72);
  }
  .deck.clean .frame-shell.vertical {
    border: none; border-radius: 0; box-shadow: none;
  }
  @media (max-aspect-ratio: 10/16) {
    .stage-wrap { padding: 0; }
    .frame-shell.vertical {
      border: none; border-radius: 0; box-shadow: none;
    }
  }

  .narration-line {
    font-size: 18px; font-weight: 400; color: var(--text-secondary);
    text-align: center; margin-bottom: 10px; min-height: 24px; letter-spacing: 0.01em;
    transition: opacity 240ms ease;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    flex-shrink: 0;
  }
  .frame-shell.vertical .narration-line {
    font-size: 2.55cqw;
    min-height: 2.2cqh;
    margin-bottom: 1cqh;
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
    grid-template-columns: 1fr;
    grid-template-rows: minmax(0, 17%) minmax(0, 29%) minmax(0, 1fr);
    grid-template-areas: "vars" "code" "viz";
    gap: 1.1cqh;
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
  .frame-shell.vertical .pane-hdr {
    height: 2.6cqh; padding: 0 2.4cqw; font-size: 1.9cqw;
  }

  .pane-code { grid-area: code; justify-content: center; }
  .pane-viz { grid-area: viz; }
  .pane-vars { grid-area: vars; justify-content: center; }

  /* Code styling */
  .code-body {
    flex: 1; min-height: 0; overflow: auto; padding: 8px 6px;
    display: flex; flex-direction: column; justify-content: center;
    font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, Menlo, monospace;
    font-variant-ligatures: none; font-size: 15px; line-height: 26px;
    scrollbar-width: none;
  }
  .code-body::-webkit-scrollbar { display: none; }
  .frame-shell.vertical .code-body {
    padding: 0.6cqh 1cqw;
    font-size: 2.55cqw;
    line-height: 1.56;
  }
  .code-line {
    display: flex; align-items: center; padding: 1px 10px; white-space: pre;
    border-radius: 4px; opacity: 0.6; transition: opacity 220ms ease, background-color 220ms ease;
  }
  .frame-shell.vertical .code-line {
    padding: 0.15cqh 1.8cqw;
    border-radius: 0.8cqw;
  }
  .code-line.current {
    opacity: 1; background: rgba(88, 196, 221, 0.14);
    box-shadow: inset 3px 0 0 0 var(--accent-blue);
  }
  .code-line.next {
    opacity: 0.82; box-shadow: inset 2px 0 0 0 rgba(244, 208, 63, 0.55);
  }
  .ln-mark {
    width: 18px; flex-shrink: 0; font-size: 12px; font-weight: 700;
    display: inline-block; user-select: none;
  }
  .frame-shell.vertical .ln-mark { width: 3cqw; font-size: 2.1cqw; }
  .tok-keyword { color: #FC6255; font-weight: 600; }
  .tok-type { color: #58C4DD; }
  .tok-number { color: #F4D03F; }
  .tok-string { color: #83C167; }
  .tok-func { color: #58C4DD; }
  .tok-comment { color: #6B7280; font-style: italic; }
  .tok-plain { color: var(--text-primary); }
  .caret {
    display: inline-block; width: 2px; height: 1.1em; background: var(--accent-blue);
    vertical-align: text-bottom; margin-left: 2px; animation: blink 0.65s step-end infinite;
  }
  @keyframes blink { 50% { opacity: 0; } }

  /* Visualization camera viewport */
  .viz-viewport {
    flex: 1; min-height: 0; background: var(--bg-stage); position: relative;
    overflow: hidden; display: flex; align-items: center; justify-content: center;
  }
  [data-style='manim'] .viz-viewport::after {
    content: ''; position: absolute; inset: 0; pointer-events: none;
    box-shadow: inset 0 0 24px 10px #000000;
  }
  .viz-camera {
    width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;
    transform-origin: 50% 50%;
    transition: transform 560ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease;
    will-change: transform;
  }
  .viz-camera img {
    object-fit: contain;
    width: 100%; height: 100%; max-width: 100%; max-height: 100%; display: block;
  }

  /* Variables & white-bordered array boxes */
  .vars-body {
    padding: 8px 6px; display: flex; flex-direction: column; gap: 12px;
    align-items: center; justify-content: center; overflow: hidden;
  }
  .frame-shell.vertical .vars-body { padding: 0.4cqh 1cqw; gap: 0.8cqh; }
  .scalars-row {
    display: flex; flex-wrap: wrap; gap: 14px 22px; justify-content: center; align-items: baseline;
  }
  .frame-shell.vertical .scalars-row { gap: 0.8cqh 3.8cqw; }
  .scalar-eq {
    font-size: 22px; line-height: 1.2; color: var(--text-primary);
    transition: color 220ms ease, transform 220ms ease;
  }
  .frame-shell.vertical .scalar-eq { font-size: 3.1cqw; }
  .scalar-eq .vname { color: var(--accent-blue); font-style: italic; }
  .scalar-eq.mut .vname, .scalar-eq.mut .vval { color: var(--accent-red); }
  .scalar-eq .vold { text-decoration: line-through; color: var(--text-muted); font-size: 0.78em; margin-right: 6px; }

  .arr-block { display: flex; flex-direction: column; align-items: center; gap: 4px; width: 100%; }
  .arr-title { font-size: 15px; color: var(--text-secondary); font-style: italic; }
  .frame-shell.vertical .arr-title { font-size: 2.2cqw; }
  .arr-cells { display: flex; justify-content: center; flex-wrap: wrap; row-gap: 5px; max-width: 100%; }
  .arr-entry { max-width: 100%; display: grid; justify-items: stretch; }
  .arr-cell {
    min-width: 30px; min-height: 34px; padding: 0 4px; overflow-wrap: anywhere;
    display: flex; align-items: center; justify-content: center;
    border: 1px solid var(--text-secondary); font-size: 16px; color: var(--text-primary);
    font-variant-numeric: tabular-nums; position: relative;
    transition: background-color 220ms ease, box-shadow 220ms ease;
  }
  .frame-shell.vertical .arr-cell {
    min-width: 6.4cqw; height: 5.8cqw; padding: 0 1cqw; font-size: 2.6cqw;
  }
  .arr-cell.mut {
    box-shadow: inset 0 0 0 2px #FC6255; background: rgba(252, 98, 85, 0.18); color: #FC6255;
  }
  .arr-idx { text-align: center; font-size: 11px; color: var(--text-secondary); font-family: system-ui, sans-serif; }
  .frame-shell.vertical .arr-idx { min-width: 6.4cqw; font-size: 1.6cqw; }

  .stdout-math {
    font-size: 20px; color: var(--accent-green); text-align: center;
    padding-top: 4px; white-space: pre-wrap;
  }
  .frame-shell.vertical .stdout-math { font-size: 2.8cqw; padding-top: 0.2cqh; }

  .watermark {
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 22px; letter-spacing: 0.03em; color: rgba(255, 255, 255, 0.22);
    text-align: center; padding: 2px 0 4px; user-select: none;
  }
  .frame-shell.vertical .watermark {
    position: absolute; top: 5.8cqh; left: 0; right: 0;
    font-size: 2.5cqw; padding: 0; pointer-events: none;
  }
  [data-style='studio'] .watermark { display: none; }

  /* Optional TikTok / Reels / Shorts Safe-Zone Guide Overlay */
  .safe-overlay {
    display: none; position: absolute; inset: 0; pointer-events: none; z-index: 20;
  }
  .frame-shell.vertical.show-safe .safe-overlay { display: block; }
  .safe-top {
    position: absolute; top: 0; left: 0; right: 0; height: 9.2%;
    background: rgba(246, 112, 112, 0.14); border-bottom: 1px dashed rgba(246, 112, 112, 0.65);
  }
  .safe-bottom {
    position: absolute; bottom: 0; left: 0; right: 0; height: 18.2%;
    background: rgba(246, 112, 112, 0.14); border-top: 1px dashed rgba(246, 112, 112, 0.65);
  }
  .safe-right {
    position: absolute; right: 0; top: 48%; bottom: 18.2%; width: 13%;
    background: rgba(246, 112, 112, 0.12); border-left: 1px dashed rgba(246, 112, 112, 0.5);
    display: flex; flex-direction: column; align-items: center; justify-content: space-evenly;
  }
  .safe-dot {
    width: 5.5cqw; height: 5.5cqw; border-radius: 50%; background: rgba(255, 255, 255, 0.18);
  }
  .safe-tag {
    position: absolute; top: 9.8%; left: 4.5%;
    font-family: 'Inter', system-ui, sans-serif; font-size: 2cqw; font-weight: 600;
    color: rgba(246, 112, 112, 0.85);
  }

  .clean-toast {
    position: fixed; top: 12px; left: 50%; transform: translateX(-50%);
    background: rgba(12, 12, 16, 0.88); border: 1px solid #3B3B45; color: #E4E4E7;
    padding: 6px 12px; border-radius: 999px; font-family: 'Inter', system-ui, sans-serif;
    font-size: 12px; pointer-events: none; opacity: 0; transition: opacity 240ms ease; z-index: 40;
  }
  .clean-toast.visible { opacity: 1; }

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
  .scrubber { flex: 1; max-width: 340px; accent-color: var(--accent-blue); cursor: pointer; }
  .step-txt { font-size: 11.5px; color: #A1A1AA; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
</head>
<body>
<div id="deck" class="deck">
  <main class="stage-wrap">
    <div id="frameShell" class="frame-shell ${orientation}">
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

      <div class="safe-overlay" aria-hidden="true">
        <div class="safe-top"></div>
        <div class="safe-bottom"></div>
        <div class="safe-right">
          <div class="safe-dot"></div>
          <div class="safe-dot"></div>
          <div class="safe-dot"></div>
          <div class="safe-dot"></div>
        </div>
        <div class="safe-tag">TikTok / Reels / Shorts Safe Zone</div>
      </div>
    </div>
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
      <button id="guideBtn" type="button"></button>
      <button id="zoomBtn" type="button"></button>
      <button id="cleanBtn" type="button"></button>
      <button id="fsBtn" type="button">⛶</button>
    </div>
  </footer>
</div>
<div id="cleanToast" class="clean-toast"></div>

<script>
(() => {
  const DATA = ${safeJson};
  const slides = DATA.slides || [];
  const params = new URLSearchParams(window.location.search);

  let idx = 0;
  let playing = false;
  let speed = DATA.speed || 0.5;
  let orientation = params.get('orient') === 'vertical'
    ? 'vertical'
    : params.get('orient') === 'horizontal'
    ? 'horizontal'
    : DATA.orientation || 'horizontal';
  let dynamicZoom = DATA.dynamicZoom !== false;
  let typewriterEnabled = DATA.typewriter !== false;
  let showSafe = params.get('safe') === '1';
  let cleanMode = params.get('clean') === '1';
  let playTimer = null;
  let typeTimer = null;
  let toastTimer = null;

  const $ = (id) => document.getElementById(id);
  $('codeHdr').textContent = DATA.labels.code;
  $('vizHdr').textContent = DATA.labels.viz;
  $('varsHdr').textContent = DATA.labels.vars;
  $('fsBtn').title = DATA.labels.fullscreen;
  $('cleanToast').textContent = DATA.labels.cleanHint;

  const clearTimers = () => {
    if (playTimer) { clearTimeout(playTimer); playTimer = null; }
    if (typeTimer) { clearInterval(typeTimer); typeTimer = null; }
  };

  const applyCamera = (s) => {
    const camEl = $('vizCamera');
    const vpEl = camEl ? camEl.parentElement : null;
    if (!camEl || !vpEl) return;
    if (!dynamicZoom || !s || !s.camera || s.camera.zoom <= 1.01) {
      camEl.style.transform = 'translate(0px, 0px) scale(1)';
      $('camBadge').textContent = '100%';
      return;
    }
    const rect = vpEl.getBoundingClientRect();
    const sw = Math.max(1, s.svgWidth || 640);
    const sh = Math.max(1, s.svgHeight || 360);
    const baseScale = Math.min(rect.width / sw, rect.height / sh);
    const drawW = sw * baseScale;
    const drawH = sh * baseScale;
    const z = s.camera.zoom;
    const tx = (0.5 - s.camera.cx) * drawW * z;
    const ty = (0.5 - s.camera.cy) * drawH * z;
    camEl.style.transform = 'translate(' + tx.toFixed(1) + 'px, ' + ty.toFixed(1) + 'px) scale(' + z.toFixed(3) + ')';
    $('camBadge').textContent = Math.round(z * 100) + '%';
  };

  const flashCleanHint = () => {
    const el = $('cleanToast');
    if (!el) return;
    el.classList.add('visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('visible'), 1800);
  };

  const syncButtons = () => {
    $('deck').className = 'deck' + (cleanMode ? ' clean' : '');
    $('frameShell').className =
      'frame-shell ' + orientation + (orientation === 'vertical' && showSafe ? ' show-safe' : '');
    $('slide').className = 'slide ' + orientation;
    $('playBtn').textContent = playing ? '❚❚ ' + DATA.labels.pause : '▶ ' + DATA.labels.play;
    $('orientBtn').textContent = orientation === 'horizontal' ? DATA.labels.horizontal : DATA.labels.vertical;
    $('guideBtn').textContent = DATA.labels.guide;
    $('guideBtn').style.display = orientation === 'vertical' ? 'inline-flex' : 'none';
    $('guideBtn').className = showSafe ? 'active' : '';
    $('zoomBtn').textContent = DATA.labels.zoom;
    $('zoomBtn').className = dynamicZoom ? 'active' : '';
    $('cleanBtn').textContent = DATA.labels.clean;
    $('spd025').className = speed === 0.25 ? 'active' : '';
    $('spd05').className = speed === 0.5 ? 'active' : '';
    $('spd1').className = speed === 1 ? 'active' : '';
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

    // Visualization + exact aspect-aware camera zoom
    const camEl = $('vizCamera');
    const diagram = new Image();
    diagram.alt = DATA.labels.viz;
    diagram.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s.svgMarkup);
    camEl.replaceChildren(diagram);
    applyCamera(s);

    // Variables panel
    const varsBody = $('varsBody');
    varsBody.replaceChildren();
    $('varsCount').textContent = String(s.variables.length);

    const arrays = s.variables.filter((v) => v.arrayCells && v.arrayCells.length > 0).slice(0, orientation === 'vertical' ? 1 : 2);
    const scalarCap = orientation === 'vertical' ? (arrays.length > 0 ? 3 : 6) : 8;
    const scalars = s.variables.filter((v) => !v.arrayCells).slice(0, scalarCap);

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
        const ix = document.createElement('div');
        ix.className = 'arr-idx';
        ix.textContent = String(ci);
        const entry = document.createElement('div');
        entry.className = 'arr-entry';
        entry.append(c, ix);
        row.appendChild(entry);
      });
      wrap.appendChild(row);
      varsBody.appendChild(wrap);
    }

    if (s.stdout) {
      const outEl = document.createElement('div');
      outEl.className = 'stdout-math';
      outEl.textContent = s.stdout.trim();
      varsBody.appendChild(outEl);
    }

    // Syntax-highlighted progressive code
    const codeBody = $('codeBody');
    codeBody.replaceChildren();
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
      if (ln.isCurrent) div.scrollIntoView({ block: 'center' });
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
        target.el.replaceChildren();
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

  const toggleClean = () => {
    cleanMode = !cleanMode;
    syncButtons();
    if (cleanMode) flashCleanHint();
    requestAnimationFrame(() => applyCamera(slides[idx]));
  };

  $('prevBtn').onclick = () => { playing = false; clearTimers(); renderSlide(idx - 1); };
  $('nextBtn').onclick = () => { playing = false; clearTimers(); renderSlide(idx + 1); };
  $('playBtn').onclick = togglePlay;
  $('scrubber').oninput = (e) => { playing = false; clearTimers(); renderSlide(Number(e.target.value)); };
  $('spd025').onclick = () => { speed = 0.25; syncButtons(); if (playing) { clearTimeout(playTimer); scheduleNext(); } };
  $('spd05').onclick = () => { speed = 0.5; syncButtons(); if (playing) { clearTimeout(playTimer); scheduleNext(); } };
  $('spd1').onclick = () => { speed = 1; syncButtons(); if (playing) { clearTimeout(playTimer); scheduleNext(); } };
  $('orientBtn').onclick = () => {
    orientation = orientation === 'horizontal' ? 'vertical' : 'horizontal';
    syncButtons();
    requestAnimationFrame(() => applyCamera(slides[idx]));
  };
  $('guideBtn').onclick = () => { showSafe = !showSafe; syncButtons(); };
  $('zoomBtn').onclick = () => { dynamicZoom = !dynamicZoom; renderSlide(idx); };
  $('cleanBtn').onclick = toggleClean;
  $('fsBtn').onclick = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  };

  window.addEventListener('resize', () => {
    if (slides[idx]) applyCamera(slides[idx]);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); playing = false; clearTimers(); renderSlide(idx + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); playing = false; clearTimers(); renderSlide(idx - 1); }
    else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'h' || e.key === 'H') { e.preventDefault(); toggleClean(); }
    else if (e.key === 'Escape' && cleanMode) { e.preventDefault(); toggleClean(); }
    else if (e.key === 'g' || e.key === 'G') { e.preventDefault(); showSafe = !showSafe; syncButtons(); }
    else if (e.key === 'f' || e.key === 'F') { $('fsBtn').click(); }
  });

  window.__VM_DECK__ = {
    count: slides.length,
    goTo: (n) => { playing = false; clearTimers(); renderSlide(n); },
    setOrientation: (o) => {
      orientation = o === 'vertical' ? 'vertical' : 'horizontal';
      syncButtons();
      requestAnimationFrame(() => applyCamera(slides[idx]));
    },
    setClean: (flag) => {
      cleanMode = Boolean(flag);
      syncButtons();
      requestAnimationFrame(() => applyCamera(slides[idx]));
    },
    setSafeZones: (flag) => { showSafe = Boolean(flag); syncButtons(); },
  };

  syncButtons();
  renderSlide(0);
})();
</script>
</body>
</html>`;
}
