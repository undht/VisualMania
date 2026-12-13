import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { ArrayValue, Locale, TracePayload, TraceValue } from '../types/trace';
import {
  formatTraceValueShort,
  parseTraceNumber,
  readArrayElements,
  resolveScopedPathVid,
  resolveStepState,
} from '../types/traceHelpers';
import { escapeXml, registerCanvasSvgExporter } from '../utils/exportVisualizer';
import { useHoverEntity, useStructureLens } from './lenses/HoverContext';
import { LensToolbar } from './lenses/LensToolbar';
import type { LensDefinition } from './lenses/types';
import { ZoomControls } from './ZoomControls';
import { useZoomPan } from './useZoomPan';

const MAX_RENDERED_ELEMENTS = 2000;
const MAX_MATRIX_DIM = 128;

const POINTER_COLOR_MAP: Record<string, string> = {
  l: '#3B82F6',
  lo: '#3B82F6',
  left: '#3B82F6',
  r: '#22C55E',
  hi: '#22C55E',
  right: '#22C55E',
  mid: '#EAB308',
  i: '#3B82F6',
  j: '#22C55E',
  a: '#3B82F6',
  e: '#22C55E',
  u: '#EAB308',
};

interface ArrayCellItem {
  idx: number;
  text: string;
  numVal: number;
  pointers: string[];
  isChanged: boolean;
  isRead: boolean;
  inRange: boolean;
  isEliminated: boolean;
}

interface MatrixCellItem {
  text: string;
  isMut: boolean;
  charKind: 'wall' | 'target' | 'muted' | 'normal';
}

interface ArrayFrameData {
  varName: string;
  isStringTarget: boolean;
  isMatrix: boolean;
  isBars: boolean;
  isBSearch: boolean;
  totalCount: number;
  winStart: number;
  winEnd: number;
  focusLocalIdx: number;
  maxTextLen: number;
  rangeBadge: string | null;
  headerMeta: string;
  items: ArrayCellItem[];
  matrixRows: MatrixCellItem[][];
  matrixCols: number;
}

function getNumericFromPool(
  pool: readonly TraceValue[],
  activeVarVids: Record<string, number>,
  name: string
): number | null {
  const vid = activeVarVids[name];
  if (vid === undefined) return null;
  return parseTraceNumber(pool[vid]);
}

function readPalette() {
  const styles = getComputedStyle(document.documentElement);
  return {
    bgStage: styles.getPropertyValue('--bg-stage').trim() || '#141416',
    bgPanel: styles.getPropertyValue('--bg-panel').trim() || '#1A1A1C',
    bgElevated: styles.getPropertyValue('--bg-elevated').trim() || '#222226',
    borderSubtle: styles.getPropertyValue('--border-subtle').trim() || '#27272A',
    borderActive: styles.getPropertyValue('--border-active').trim() || '#3A3A40',
    textPrimary: styles.getPropertyValue('--text-primary').trim() || '#F4F4F5',
    textSecondary: styles.getPropertyValue('--text-secondary').trim() || '#A1A1AA',
    textMuted: styles.getPropertyValue('--text-muted').trim() || '#71717A',
  };
}

function fitCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 8) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${text.slice(0, lo)}…` : '…';
}

function computeArrayFrame(
  trace: TracePayload | null,
  stepIndex: number,
  varName: string,
  mode: string,
  options: Record<string, string | number | boolean | string[]>,
  viewOverrides: Record<string, string>,
  manualStart: number | null,
  locale: Locale
): ArrayFrameData | null {
  if (!trace) return null;
  const resolved = resolveStepState(trace, stepIndex);
  if (!resolved) return null;

  const pool = trace.valuePool;
  const ownerFrameId =
    typeof options.ownerFrameId === 'string' ? options.ownerFrameId : undefined;
  const arrayVid =
    resolveScopedPathVid(trace, resolved, varName, ownerFrameId) ??
    resolved.activeVarVids[varName];
  const rawVal = arrayVid !== undefined ? pool[arrayVid] : undefined;
  const isStringTarget = rawVal?.kind === 'primitive' && rawVal.typeName === 'string';
  const arrayVal = rawVal?.kind === 'array' ? (rawVal as ArrayValue) : undefined;
  if (!arrayVal && !isStringTarget) return null;

  const effectiveMode = viewOverrides[varName] || mode;
  const isBars =
    !isStringTarget &&
    (effectiveMode === 'monotonic_bars' ||
      (!viewOverrides[varName] && options.style === 'bars'));
  const isBSearch = effectiveMode === 'binary_search';

  const stringChars = isStringTarget ? String(rawVal.value).split('') : [];
  const elementVids = arrayVal ? readArrayElements(arrayVal) : [];
  const totalCount = isStringTarget ? stringChars.length : elementVids.length;

  const firstChild = elementVids.length > 0 ? pool[elementVids[0]] : undefined;
  const isMatrix = Boolean(arrayVal && (arrayVal.is2D || firstChild?.kind === 'array'));

  const headerMeta = isStringTarget
    ? `len=${totalCount}`
    : arrayVal?.originalLength && arrayVal.originalLength > totalCount
    ? `${totalCount}/${arrayVal.originalLength} · ${t(locale, 'viz.partialView')}`
    : `size=${totalCount} cap=${arrayVal?.capacity ?? totalCount}`;

  if (isMatrix) {
    const rowsSliced = elementVids.slice(0, MAX_MATRIX_DIM);
    const matrixRows: MatrixCellItem[][] = [];
    let matrixCols = 0;
    let maxTextLen = 1;

    const mutPairs = new Set<string>();
    for (const m of resolved.step.mutations) {
      if (m.variableName === varName && m.indices.length >= 2) {
        mutPairs.add(`${m.indices[0]},${m.indices[1]}`);
      }
    }

    rowsSliced.forEach((rowVid, rIdx) => {
      const rowVal = pool[rowVid];
      if (rowVal?.kind !== 'array') return;
      const colsSliced = readArrayElements(rowVal).slice(0, MAX_MATRIX_DIM);
      matrixCols = Math.max(matrixCols, colsSliced.length);
      const cells: MatrixCellItem[] = colsSliced.map((cellVid, cIdx) => {
        const isMut = mutPairs.has(`${rIdx},${cIdx}`);
        const cellVal = pool[cellVid];
        const isCharCell = cellVal?.kind === 'primitive' && cellVal.typeName === 'char';
        const rawChar = isCharCell ? String(cellVal.value ?? '') : '';
        const text = isCharCell
          ? rawChar === ' ' || rawChar === '\0' || rawChar === ''
            ? ''
            : rawChar
          : formatTraceValueShort(pool, cellVid);
        if (text.length > maxTextLen) maxTextLen = text.length;

        let charKind: MatrixCellItem['charKind'] = 'normal';
        if (isCharCell) {
          if (rawChar === '#' || rawChar === 'x' || rawChar === 'X') charKind = 'wall';
          else if (rawChar === 'o' || rawChar === 'O') charKind = 'target';
          else if (rawChar === '-' || rawChar === ' ' || rawChar === '\0') charKind = 'muted';
        }
        return { text, isMut, charKind };
      });
      matrixRows.push(cells);
    });

    return {
      varName,
      isStringTarget: false,
      isMatrix: true,
      isBars: false,
      isBSearch: false,
      totalCount: matrixRows.length,
      winStart: 0,
      winEnd: matrixRows.length,
      focusLocalIdx: 0,
      maxTextLen,
      rangeBadge: null,
      headerMeta: `${matrixRows.length}×${matrixCols}`,
      items: [],
      matrixRows,
      matrixCols,
    };
  }

  let pointerNames: string[];
  if (Array.isArray(options.pointers) && options.pointers.length > 0) {
    pointerNames = options.pointers;
  } else if (isBSearch) {
    pointerNames = [
      String(options.low || 'lo'),
      String(options.mid || 'mid'),
      String(options.high || 'hi'),
    ];
  } else {
    pointerNames = [
      'l',
      'r',
      'lo',
      'hi',
      'mid',
      'i',
      'j',
      'left',
      'right',
      'a',
      'e',
      'u',
    ].filter((c) => getNumericFromPool(pool, resolved.activeVarVids, c) !== null);
  }

  const pointersByIndex: Record<number, string[]> = {};
  for (const pName of pointerNames) {
    const num = getNumericFromPool(pool, resolved.activeVarVids, pName);
    if (num !== null) {
      const idx = Math.trunc(num);
      if (idx >= 0 && idx < totalCount) {
        if (!pointersByIndex[idx]) pointersByIndex[idx] = [];
        pointersByIndex[idx].push(pName);
      }
    }
  }

  let rangeStart: number | null = null;
  let rangeEnd: number | null = null;
  if (Array.isArray(options.window) && options.window.length === 2) {
    rangeStart = getNumericFromPool(pool, resolved.activeVarVids, options.window[0]);
    rangeEnd = getNumericFromPool(pool, resolved.activeVarVids, options.window[1]);
  } else if (isBSearch) {
    rangeStart = getNumericFromPool(
      pool,
      resolved.activeVarVids,
      String(options.low || 'lo')
    );
    rangeEnd = getNumericFromPool(
      pool,
      resolved.activeVarVids,
      String(options.high || 'hi')
    );
  }

  const rangeBadge =
    rangeStart !== null && rangeEnd !== null && rangeStart <= rangeEnd
      ? `[${rangeStart}..${rangeEnd}] len=${rangeEnd - rangeStart + 1}`
      : null;

  const mutatedIndices = new Set(
    resolved.step.mutations
      .filter((m) => m.variableName === varName || m.variableName.endsWith(`.${varName}`))
      .flatMap((m) => m.indices)
  );
  const readIndices = new Set<number>();
  for (const ev of resolved.step.accesses ?? []) {
    if (ev.target !== varName && !ev.target.endsWith(`.${varName}`)) continue;
    if (ownerFrameId && ev.frameId && ev.frameId !== ownerFrameId) continue;
    if (ev.indices && ev.indices.length === 1) {
      if (ev.op === 'write') mutatedIndices.add(ev.indices[0]);
      else readIndices.add(ev.indices[0]);
    }
  }
  const wholeVarMutated =
    isStringTarget &&
    resolved.step.mutations.some((m) => m.variableName === varName && m.indices.length === 0);

  const isWindowed = totalCount > MAX_RENDERED_ELEMENTS;
  let winStart = 0;
  let winEnd = totalCount;
  const rawFocus =
    Array.from(mutatedIndices)[0] ?? Object.keys(pointersByIndex).map(Number)[0] ?? 0;

  if (isWindowed) {
    winStart = Math.max(
      0,
      Math.min(
        totalCount - MAX_RENDERED_ELEMENTS,
        manualStart ?? rawFocus - Math.floor(MAX_RENDERED_ELEMENTS / 2)
      )
    );
    winEnd = Math.min(totalCount, winStart + MAX_RENDERED_ELEMENTS);
  }

  const sliceLen = Math.max(0, winEnd - winStart);
  const items: ArrayCellItem[] = new Array(sliceLen);
  let maxTextLen = 1;
  let firstPointerLocal = -1;
  let firstMutLocal = -1;

  for (let offset = 0; offset < sliceLen; offset++) {
    const idx = winStart + offset;
    const text = isStringTarget
      ? stringChars[idx] === ' '
        ? ' '
        : String(stringChars[idx])
      : formatTraceValueShort(pool, elementVids[idx]);
    const numVal = isStringTarget
      ? 0
      : parseTraceNumber(pool[elementVids[idx]]) ?? 0;
    const ptrs = pointersByIndex[idx] || [];
    const isChanged = mutatedIndices.has(idx) || wholeVarMutated;
    const isRead = !isChanged && readIndices.has(idx);
    const inRange =
      rangeStart !== null && rangeEnd !== null && idx >= rangeStart && idx <= rangeEnd;
    const isEliminated =
      isBSearch &&
      rangeStart !== null &&
      rangeEnd !== null &&
      (idx < rangeStart || idx > rangeEnd);

    if (text.length > maxTextLen) maxTextLen = text.length;
    if (firstMutLocal === -1 && isChanged) firstMutLocal = offset;
    if (firstPointerLocal === -1 && ptrs.length > 0) firstPointerLocal = offset;

    items[offset] = {
      idx,
      text,
      numVal,
      pointers: ptrs,
      isChanged,
      isRead,
      inRange,
      isEliminated,
    };
  }

  const focusLocalIdx =
    firstMutLocal !== -1 ? firstMutLocal : firstPointerLocal !== -1 ? firstPointerLocal : 0;

  return {
    varName,
    isStringTarget,
    isMatrix: false,
    isBars,
    isBSearch,
    totalCount,
    winStart,
    winEnd,
    focusLocalIdx,
    maxTextLen,
    rangeBadge,
    headerMeta,
    items,
    matrixRows: [],
    matrixCols: 0,
  };
}

function buildArraySvg(frame: ArrayFrameData | null): string {
  const pal = readPalette();
  if (!frame || frame.totalCount === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160"><rect width="100%" height="100%" fill="${pal.bgStage}"/></svg>`;
  }

  if (frame.isMatrix) {
    const rows = frame.matrixRows.slice(0, 32);
    const cols = Math.min(32, frame.matrixCols);
    const cellW = 40;
    const cellH = 28;
    const gap = 4;
    const hdrW = 36;
    const hdrH = 20;
    const w = Math.max(240, hdrW + cols * (cellW + gap) + 16);
    const h = Math.max(120, hdrH + rows.length * (cellH + gap) + 16);
    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
      `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
    ];
    for (let c = 0; c < cols; c++) {
      parts.push(
        `<text x="${hdrW + c * (cellW + gap) + cellW / 2}" y="13" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="10" fill="${pal.textMuted}">[${c}]</text>`
      );
    }
    rows.forEach((row, r) => {
      const y = hdrH + r * (cellH + gap);
      parts.push(
        `<text x="${hdrW - 6}" y="${y + cellH / 2 + 3.5}" text-anchor="end" font-family="Inter, system-ui, sans-serif" font-size="10" fill="${pal.textMuted}">[${r}]</text>`
      );
      row.slice(0, cols).forEach((cell, c) => {
        const x = hdrW + c * (cellW + gap);
        const fill = cell.isMut ? 'rgba(246,112,112,0.14)' : pal.bgPanel;
        const stroke = cell.isMut ? '#F67070' : pal.borderSubtle;
        const textFill = cell.isMut ? '#F67070' : pal.textPrimary;
        parts.push(
          `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`,
          `<text x="${x + cellW / 2}" y="${y + cellH / 2 + 4}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="11" font-weight="600" fill="${textFill}">${escapeXml(cell.text)}</text>`
        );
      });
    });
    parts.push('</svg>');
    return parts.join('');
  }

  const items = frame.items.slice(0, 120);
  const cellW = Math.max(46, Math.min(72, frame.maxTextLen * 7 + 14));
  const gap = 6;
  const padX = 16;

  if (frame.isBars) {
    const barW = 34;
    const barGap = 8;
    const maxBarH = 100;
    const maxAbs = items.reduce((m, it) => Math.max(m, Math.abs(it.numVal)), 1);
    const w = Math.max(240, padX * 2 + items.length * (barW + barGap));
    const h = maxBarH + 74;
    const baseY = 24 + maxBarH;
    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
      `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
    ];
    items.forEach((it, idx) => {
      const x = padX + idx * (barW + barGap);
      const barH = Math.max(14, Math.round((Math.abs(it.numVal) / maxAbs) * maxBarH));
      const y = baseY - barH;
      const fill = it.isChanged
        ? '#f59e0b'
        : it.isRead
        ? '#38bdf8'
        : it.pointers.length > 0
        ? '#3B82F6'
        : pal.borderActive;
      parts.push(
        `<text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="11" font-weight="600" fill="${pal.textPrimary}">${escapeXml(it.text)}</text>`,
        `<rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="2" fill="${fill}"/>`,
        `<text x="${x + barW / 2}" y="${baseY + 14}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="10" fill="${pal.textMuted}">[${it.idx}]</text>`
      );
      it.pointers.forEach((p, ptrIdx) => {
        parts.push(
          `<text x="${x + barW / 2}" y="${baseY + 29 + ptrIdx * 13}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="10" font-weight="700" fill="${POINTER_COLOR_MAP[p] ?? '#38bdf8'}">${escapeXml(p)}</text>`
        );
      });
    });
    parts.push('</svg>');
    return parts.join('');
  }

  const cellH = 34;
  const w = Math.max(240, padX * 2 + items.length * (cellW + gap));
  const h = 104;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
  ];
  items.forEach((it, idx) => {
    const x = padX + idx * (cellW + gap);
    const y = 30;
    const op = it.isEliminated ? ' opacity="0.35"' : '';
    const fill = it.isChanged
      ? 'rgba(245,158,11,0.18)'
      : it.isRead || it.inRange
      ? 'rgba(56,189,248,0.14)'
      : pal.bgPanel;
    const stroke = it.isChanged ? '#f59e0b' : it.isRead || it.inRange ? '#38bdf8' : pal.borderSubtle;
    const color = it.isChanged ? '#fbbf24' : it.isRead ? '#7dd3fc' : pal.textPrimary;
    parts.push(
      `<g${op}>`,
      `<text x="${x + cellW / 2}" y="20" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="10" fill="${pal.textMuted}">[${it.idx}]</text>`,
      `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`,
      `<text x="${x + cellW / 2}" y="${y + cellH / 2 + 4}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="600" fill="${color}">${escapeXml(it.text)}</text>`
    );
    it.pointers.forEach((p, ptrIdx) => {
      parts.push(
        `<text x="${x + cellW / 2}" y="${y + cellH + 15 + ptrIdx * 13}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="10" font-weight="700" fill="${POINTER_COLOR_MAP[p] ?? '#38bdf8'}">${escapeXml(p)}</text>`
      );
    });
    parts.push('</g>');
  });
  parts.push('</svg>');
  return parts.join('');
}

interface HitLayoutMeta {
  camScale: number;
  camTx: number;
  camTy: number;
  baseOffX: number;
  baseOffY: number;
  baseScale: number;
  isMatrix: boolean;
  isBars: boolean;
  stride: number;
  cellW: number;
  cellH: number;
  matRowHdr: number;
  matColHdr: number;
  matW: number;
  matH: number;
  matGap: number;
  rows: number;
  cols: number;
  maxBarH: number;
  topOffset: number;
}

export interface ArrayPointersVisualizerProps {
  viewId: string;
  varName: string;
  mode: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function ArrayPointersVisualizer({
  viewId,
  varName,
  mode,
  options = {},
  isMaximized = false,
}: ArrayPointersVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const theme = useWorkbenchStore((s) => s.theme);
  const viewOverrides = useWorkbenchStore((s) => s.viewOverrides);
  const setViewOverride = useWorkbenchStore((s) => s.setViewOverride);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const [manualStart, setManualStart] = useState<number | null>(null);
  const [headerMeta, setHeaderMeta] = useState('');
  const [rangeBadge, setRangeBadge] = useState<string | null>(null);
  const [frameFlags, setFrameFlags] = useState({
    hasData: true,
    isEmpty: false,
    isMatrix: false,
    isBars: false,
    isBSearch: false,
    isStringTarget: false,
  });
  const [windowBounds, setWindowBounds] = useState<{
    min: number;
    max: number;
    winStart: number;
    winEnd: number;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverPillRef = useRef<HTMLDivElement | null>(null);
  const lastFrameRef = useRef<ArrayFrameData | null>(null);
  const hitMetaRef = useRef<HitLayoutMeta | null>(null);
  const drawRef = useRef<() => void>(() => {});

  const optionsRef = useRef(options);
  optionsRef.current = options;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const manualStartRef = useRef(manualStart);
  manualStartRef.current = manualStart;
  const isMaximizedRef = useRef(isMaximized);
  isMaximizedRef.current = isMaximized;

  const structureKey =
    typeof options.structureId === 'string' ? options.structureId : viewId;
  const { hoveredEntity, setHoveredEntity, clearHover } = useHoverEntity();
  const hovered = hoveredEntity?.structureId === structureKey ? hoveredEntity.indices : undefined;
  const ARRAY_LENSES: readonly LensDefinition[] = useMemo(
    () => [
      { id: 'array_pointers', labelKey: 'viz.cells', fallbackLabel: 'Cells' },
      { id: 'monotonic_bars', labelKey: 'viz.bars', fallbackLabel: 'Bars' },
    ],
    []
  );
  const { primaryLens, setPrimaryLens } = useStructureLens(
    structureKey,
    ['array_pointers', 'monotonic_bars'],
    mode === 'monotonic_bars' || options.style === 'bars' ? 'monotonic_bars' : 'array_pointers',
    'monotonic_bars'
  );
  const [followActive, setFollowActive] = useState(true);
  const followActiveRef = useRef(followActive);
  followActiveRef.current = followActive;

  const metaSigRef = useRef('');
  const scheduleDrawRef = useRef<() => void>(() => {});

  const effectiveMode = viewOverrides[varName] || (primaryLens === 'monotonic_bars' ? 'monotonic_bars' : mode);
  const effectiveOverrides = useMemo(
    () => (viewOverrides[varName] ? viewOverrides : { ...viewOverrides, [varName]: effectiveMode }),
    [viewOverrides, varName, effectiveMode]
  );
  const effectiveOverridesRef = useRef(effectiveOverrides);
  effectiveOverridesRef.current = effectiveOverrides;

  const { viewportRef, viewportElRef, zoomLabelRef, getState, zoomBy, fitToBounds, resetView } = useZoomPan({
    minScale: 0.2,
    maxScale: 6,
    onTransform: useCallback(() => {
      scheduleDrawRef.current();
    }, []),
    resetKey: viewId,
  });

  drawRef.current = () => {
    const canvas = canvasRef.current;
    const container = viewportElRef.current;
    if (!canvas || !container) return;

    const st = useWorkbenchStore.getState();
    const frame = computeArrayFrame(
      st.trace,
      st.stepIndex,
      varName,
      modeRef.current,
      optionsRef.current,
      st.viewOverrides[varName] ? st.viewOverrides : effectiveOverridesRef.current,
      manualStartRef.current,
      localeRef.current
    );
    lastFrameRef.current = frame;

    const wbMax =
      frame && !frame.isMatrix && frame.totalCount > MAX_RENDERED_ELEMENTS
        ? frame.totalCount - MAX_RENDERED_ELEMENTS
        : -1;
    const sig = frame
      ? `${frame.headerMeta}|${frame.rangeBadge ?? ''}|${frame.totalCount === 0}|${frame.isMatrix}|${frame.isBars}|${frame.isBSearch}|${frame.isStringTarget}|${wbMax}|${frame.winStart}|${frame.winEnd}`
      : 'empty';

    if (sig !== metaSigRef.current) {
      metaSigRef.current = sig;
      if (!frame) {
        setHeaderMeta('');
        setRangeBadge(null);
        setFrameFlags((prev) =>
          !prev.hasData
            ? prev
            : {
                hasData: false,
                isEmpty: false,
                isMatrix: false,
                isBars: false,
                isBSearch: false,
                isStringTarget: false,
              }
        );
        setWindowBounds(null);
      } else {
        setHeaderMeta(frame.headerMeta);
        setRangeBadge(frame.rangeBadge);
        setFrameFlags({
          hasData: true,
          isEmpty: frame.totalCount === 0,
          isMatrix: frame.isMatrix,
          isBars: frame.isBars,
          isBSearch: frame.isBSearch,
          isStringTarget: frame.isStringTarget,
        });
        setWindowBounds(
          wbMax >= 0
            ? { min: 0, max: wbMax, winStart: frame.winStart, winEnd: frame.winEnd }
            : null
        );
      }
    }

    const rect = container.getBoundingClientRect();
    const cssW = Math.max(160, Math.floor(rect.width));
    const cssH = Math.max(110, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pal = readPalette();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = pal.bgStage;
    ctx.fillRect(0, 0, cssW, cssH);

    if (!frame || frame.totalCount === 0) {
      hitMetaRef.current = null;
      return;
    }

    const cam = getState();
    ctx.save();
    ctx.translate(cam.tx, cam.ty);
    ctx.scale(cam.scale, cam.scale);

    // Visible world rectangle in stage-CSS coordinates before baseOff/baseScale
    const invCamLeft = (0 - cam.tx) / cam.scale;
    const invCamRight = (cssW - cam.tx) / cam.scale;
    const invCamTop = (0 - cam.ty) / cam.scale;
    const invCamBottom = (cssH - cam.ty) / cam.scale;

    if (frame.isMatrix) {
      const matRowHdr = 36;
      const matColHdr = 20;
      const matW = Math.max(38, Math.min(68, frame.maxTextLen * 7 + 14));
      const matH = 28;
      const matGap = 4;
      const totalW = matRowHdr + frame.matrixCols * (matW + matGap);
      const totalH = matColHdr + frame.matrixRows.length * (matH + matGap);
      const fit = Math.min(1, (cssW - 24) / Math.max(1, totalW), (cssH - 20) / Math.max(1, totalH));
      const baseScale = Math.max(0.55, fit);
      const baseOffX =
        totalW * baseScale > cssW - 24 ? 12 : Math.max(12, (cssW - totalW * baseScale) / 2);
      const baseOffY =
        totalH * baseScale > cssH - 20 ? 10 : Math.max(10, (cssH - totalH * baseScale) / 2);

      hitMetaRef.current = {
        camScale: cam.scale,
        camTx: cam.tx,
        camTy: cam.ty,
        baseOffX,
        baseOffY,
        baseScale,
        isMatrix: true,
        isBars: false,
        stride: matW + matGap,
        cellW: matW,
        cellH: matH,
        matRowHdr,
        matColHdr,
        matW,
        matH,
        matGap,
        rows: frame.matrixRows.length,
        cols: frame.matrixCols,
        maxBarH: 0,
        topOffset: 0,
      };

      ctx.translate(baseOffX, baseOffY);
      ctx.scale(baseScale, baseScale);

      const worldLeft = (invCamLeft - baseOffX) / baseScale;
      const worldRight = (invCamRight - baseOffX) / baseScale;
      const worldTop = (invCamTop - baseOffY) / baseScale;
      const worldBottom = (invCamBottom - baseOffY) / baseScale;

      const cStart = Math.max(0, Math.floor((worldLeft - matRowHdr) / (matW + matGap)) - 1);
      const cEnd = Math.min(
        frame.matrixCols - 1,
        Math.ceil((worldRight - matRowHdr) / (matW + matGap)) + 1
      );
      const rStart = Math.max(0, Math.floor((worldTop - matColHdr) / (matH + matGap)) - 1);
      const rEnd = Math.min(
        frame.matrixRows.length - 1,
        Math.ceil((worldBottom - matColHdr) / (matH + matGap)) + 1
      );

      ctx.font = '500 10px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = pal.textMuted;
      for (let c = cStart; c <= cEnd; c++) {
        ctx.fillText(`[${c}]`, matRowHdr + c * (matW + matGap) + matW / 2, matColHdr / 2);
      }

      for (let r = rStart; r <= rEnd; r++) {
        const y = matColHdr + r * (matH + matGap);
        ctx.font = '500 10px "Inter", system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillStyle = pal.textMuted;
        ctx.fillText(`[${r}]`, matRowHdr - 6, y + matH / 2);

        const rowCells = frame.matrixRows[r];
        const rowLim = Math.min(cEnd, rowCells.length - 1);
        for (let c = cStart; c <= rowLim; c++) {
          const cell = rowCells[c];
          const x = matRowHdr + c * (matW + matGap);
          let bg = pal.bgPanel;
          let border = pal.borderSubtle;
          let color = pal.textPrimary;
          if (cell.isMut) {
            bg = 'rgba(246, 112, 112, 0.14)';
            border = '#F67070';
            color = '#F67070';
          } else if (cell.charKind === 'wall') {
            bg = 'rgba(59, 130, 246, 0.14)';
            border = '#3B82F6';
            color = '#3B82F6';
          } else if (cell.charKind === 'target') {
            bg = 'rgba(34, 197, 94, 0.14)';
            border = '#22C55E';
            color = '#22C55E';
          } else if (cell.charKind === 'muted') {
            color = pal.textMuted;
          }

          ctx.beginPath();
          ctx.roundRect(x, y, matW, matH, 4);
          ctx.fillStyle = bg;
          ctx.fill();
          const linked = hovered?.[0] === r && hovered[1] === c;
          ctx.lineWidth = linked ? 3 : cell.isMut ? 1.5 : 1;
          ctx.strokeStyle = linked ? '#0ea5e9' : border;
          ctx.stroke();

          if (cell.text) {
            ctx.font = '600 11px "Inter", system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = color;
            ctx.fillText(
              fitCanvasText(ctx, cell.text, matW - 8),
              x + matW / 2,
              y + matH / 2 + 0.5
            );
          }
        }
      }

      ctx.restore();
      return;
    }

    const items = frame.items;
    if (frame.isBars) {
      const barW = 34;
      const gap = 8;
      const stride = barW + gap;
      const maxBarH = isMaximizedRef.current ? 156 : 88;
      const topOffset = 20;
      const logicalW = Math.max(barW, items.length * stride - gap);
      const logicalH = topOffset + maxBarH + 42;
      const rawFit = Math.min(
        1,
        (cssW - 24) / Math.max(1, logicalW),
        (cssH - 20) / Math.max(1, logicalH)
      );
      const baseScale = frame.totalCount > 28 ? Math.max(0.65, rawFit) : Math.max(0.4, rawFit);
      const focusX = frame.focusLocalIdx * stride + barW / 2;
      const baseOffX =
        followActiveRef.current && logicalW * baseScale > cssW - 24
          ? Math.min(12, Math.max(cssW - 12 - logicalW * baseScale, cssW / 2 - focusX * baseScale))
          : logicalW * baseScale > cssW - 24
          ? 12
          : Math.max(12, (cssW - logicalW * baseScale) / 2);
      const baseOffY = Math.max(10, (cssH - logicalH * baseScale) / 2);

      hitMetaRef.current = {
        camScale: cam.scale,
        camTx: cam.tx,
        camTy: cam.ty,
        baseOffX,
        baseOffY,
        baseScale,
        isMatrix: false,
        isBars: true,
        stride,
        cellW: barW,
        cellH: logicalH,
        matRowHdr: 0,
        matColHdr: 0,
        matW: 0,
        matH: 0,
        matGap: 0,
        rows: 1,
        cols: items.length,
        maxBarH,
        topOffset,
      };

      ctx.translate(baseOffX, baseOffY);
      ctx.scale(baseScale, baseScale);

      const worldLeft = (invCamLeft - baseOffX) / baseScale;
      const worldRight = (invCamRight - baseOffX) / baseScale;
      const iStart = Math.max(0, Math.floor(worldLeft / stride) - 1);
      const iEnd = Math.min(items.length - 1, Math.ceil(worldRight / stride) + 1);

      const minSignedVal = items.reduce((m, it) => Math.min(m, it.numVal), 0);
      const maxSignedVal = items.reduce((m, it) => Math.max(m, it.numVal), 0);
      const hasNeg = minSignedVal < 0;
      const maxPos = Math.max(1, maxSignedVal);
      const maxNeg = Math.max(0, -minSignedVal);
      const valSpan = hasNeg ? maxPos + maxNeg : items.reduce((m, it) => Math.max(m, Math.abs(it.numVal)), 1);
      const zeroY = hasNeg
        ? topOffset + Math.round((maxPos / Math.max(1, valSpan)) * maxBarH)
        : topOffset + maxBarH;
      const baseY = topOffset + maxBarH;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (hasNeg) {
        ctx.strokeStyle = pal.borderSubtle;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, zeroY);
        ctx.lineTo(logicalW, zeroY);
        ctx.stroke();
      }

      for (let i = iStart; i <= iEnd; i++) {
        const it = items[i];
        const x = i * stride;
        const barH = Math.max(8, Math.round((Math.abs(it.numVal) / Math.max(1, valSpan)) * maxBarH));
        const y = it.numVal < 0 ? zeroY : zeroY - barH;
        const valLabelY = it.numVal < 0 ? zeroY + barH + 9 : y - 9;
        const fill = it.isChanged
          ? '#f59e0b'
          : it.isRead
          ? '#38bdf8'
          : it.numVal < 0
          ? '#fb7185'
          : it.pointers.length > 0
          ? '#3B82F6'
          : pal.borderActive;

        ctx.font = '600 11px "Inter", system-ui, sans-serif';
        ctx.fillStyle = pal.textPrimary;
        ctx.fillText(fitCanvasText(ctx, it.text, stride - 2), x + barW / 2, valLabelY);

        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, it.numVal < 0 ? [0, 0, 3, 3] : [3, 3, 0, 0]);
        ctx.fillStyle = fill;
        ctx.fill();
        if (hovered?.[0] === it.idx) {
          ctx.strokeStyle = '#0ea5e9';
          ctx.lineWidth = 3;
          ctx.stroke();
        }

        ctx.font = '500 10px "Inter", system-ui, sans-serif';
        ctx.fillStyle = pal.textMuted;
        ctx.fillText(`[${it.idx}]`, x + barW / 2, baseY + 14);

        it.pointers.forEach((p, ptrIdx) => {
          const pw = Math.max(16, p.length * 6.5 + 8);
          const px = x + barW / 2 - pw / 2;
          const py = baseY + 22 + ptrIdx * 16;
          ctx.beginPath();
          ctx.roundRect(px, py, pw, 14, 2);
          ctx.fillStyle = POINTER_COLOR_MAP[p] ?? '#525766';
          ctx.fill();
          ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(p, x + barW / 2, py + 7.5);
        });
      }

      ctx.restore();
      return;
    }

    // 1D Cells Mode
    const cellW = Math.max(46, Math.min(96, frame.maxTextLen * 7.4 + 14));
    const cellH = 36;
    const gap = 6;
    const stride = cellW + gap;
    const cellTop = 18;
    const logicalW = Math.max(cellW, items.length * stride - gap);
    const logicalH = cellTop + cellH + 24;
    const rawFit = Math.min(
      1,
      (cssW - 24) / Math.max(1, logicalW),
      (cssH - 20) / Math.max(1, logicalH)
    );
    const baseScale = frame.totalCount > 28 ? Math.max(0.65, rawFit) : Math.max(0.45, rawFit);
    const focusX = frame.focusLocalIdx * stride + cellW / 2;
    const baseOffX =
      followActiveRef.current && logicalW * baseScale > cssW - 24
        ? Math.min(12, Math.max(cssW - 12 - logicalW * baseScale, cssW / 2 - focusX * baseScale))
        : logicalW * baseScale > cssW - 24
        ? 12
        : Math.max(12, (cssW - logicalW * baseScale) / 2);
    const baseOffY = Math.max(10, (cssH - logicalH * baseScale) / 2);

    hitMetaRef.current = {
      camScale: cam.scale,
      camTx: cam.tx,
      camTy: cam.ty,
      baseOffX,
      baseOffY,
      baseScale,
      isMatrix: false,
      isBars: false,
      stride,
      cellW,
      cellH,
      matRowHdr: 0,
      matColHdr: 0,
      matW: 0,
      matH: 0,
      matGap: 0,
      rows: 1,
      cols: items.length,
      maxBarH: 0,
      topOffset: cellTop,
    };

    ctx.translate(baseOffX, baseOffY);
    ctx.scale(baseScale, baseScale);

    const worldLeft = (invCamLeft - baseOffX) / baseScale;
    const worldRight = (invCamRight - baseOffX) / baseScale;
    const iStart = Math.max(0, Math.floor(worldLeft / stride) - 1);
    const iEnd = Math.min(items.length - 1, Math.ceil(worldRight / stride) + 1);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = iStart; i <= iEnd; i++) {
      const it = items[i];
      const x = i * stride;
      let bg = pal.bgPanel;
      let border = pal.borderSubtle;
      let color = pal.textPrimary;

      if (it.isChanged) {
        bg = 'rgba(245, 158, 11, 0.18)';
        border = '#f59e0b';
        color = '#fde68a';
      } else if (it.isRead || it.inRange) {
        bg = 'rgba(56, 189, 248, 0.14)';
        border = '#38bdf8';
      }

      ctx.save();
      if (it.isEliminated) ctx.globalAlpha = 0.35;

      ctx.font = '500 10px "Inter", system-ui, sans-serif';
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(`[${it.idx}]`, x + cellW / 2, 8);

      ctx.beginPath();
      ctx.roundRect(x, cellTop, cellW, cellH, 4);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = hovered?.[0] === it.idx ? 3 : it.isChanged || it.isRead || it.inRange ? 1.5 : 1;
      ctx.strokeStyle = hovered?.[0] === it.idx ? '#0ea5e9' : border;
      ctx.stroke();

      ctx.font = '600 12px "Inter", system-ui, sans-serif';
      ctx.fillStyle = color;
      ctx.fillText(
        fitCanvasText(ctx, it.text === ' ' ? '\u00A0' : it.text, cellW - 8),
        x + cellW / 2,
        cellTop + cellH / 2 + 0.5
      );

      it.pointers.forEach((p, ptrIdx) => {
        const pw = Math.max(16, p.length * 6.5 + 8);
        const px = x + cellW / 2 - pw / 2;
        const py = cellTop + cellH + 5 + ptrIdx * 16;
        ctx.beginPath();
        ctx.roundRect(px, py, pw, 14, 2);
        ctx.fillStyle = POINTER_COLOR_MAP[p] ?? '#525766';
        ctx.fill();
        ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(p, x + cellW / 2, py + 7.5);
      });

      ctx.restore();
    }

    ctx.restore();
  };

  useEffect(() => {
    if (canvasRef.current) {
      registerCanvasSvgExporter(
        canvasRef.current,
        () => buildArraySvg(lastFrameRef.current),
        () => drawRef.current()
      );
    }

    let rafId: number | null = null;
    const scheduleDraw = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        drawRef.current();
      });
    };
    scheduleDrawRef.current = scheduleDraw;

    scheduleDraw();

    let prevTrace = useWorkbenchStore.getState().trace;
    let prevStep = useWorkbenchStore.getState().stepIndex;
    let prevOverrides = useWorkbenchStore.getState().viewOverrides;
    const unsub = useWorkbenchStore.subscribe((s) => {
      if (s.trace === prevTrace && s.stepIndex === prevStep && s.viewOverrides === prevOverrides) {
        return;
      }
      prevTrace = s.trace;
      prevStep = s.stepIndex;
      prevOverrides = s.viewOverrides;
      scheduleDraw();
    });

    const el = viewportElRef.current;
    const ro = new ResizeObserver(scheduleDraw);
    if (el) ro.observe(el);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      unsub();
      ro.disconnect();
    };
  }, [varName, viewportElRef]);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => drawRef.current());
    return () => cancelAnimationFrame(rafId);
  }, [theme, locale, mode, primaryLens, followActive, options, manualStart, isMaximized, hovered]);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const pill = hoverPillRef.current;
      const meta = hitMetaRef.current;
      const frame = lastFrameRef.current;
      const container = viewportElRef.current;
      if (!pill || !meta || !frame || !container || frame.totalCount === 0) {
        clearHover();
        if (pill) pill.style.display = 'none';
        return;
      }
      const rect = container.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const wx = ((cx - meta.camTx) / meta.camScale - meta.baseOffX) / meta.baseScale;
      const wy = ((cy - meta.camTy) / meta.camScale - meta.baseOffY) / meta.baseScale;

      if (meta.isMatrix) {
        const col = Math.floor((wx - meta.matRowHdr) / (meta.matW + meta.matGap));
        const row = Math.floor((wy - meta.matColHdr) / (meta.matH + meta.matGap));
        const rx = (wx - meta.matRowHdr) - col * (meta.matW + meta.matGap);
        const ry = (wy - meta.matColHdr) - row * (meta.matH + meta.matGap);
        const cell =
          row >= 0 &&
          row < meta.rows &&
          col >= 0 &&
          col < (frame.matrixRows[row]?.length ?? 0) &&
          rx >= 0 &&
          rx <= meta.matW &&
          ry >= 0 &&
          ry <= meta.matH
            ? frame.matrixRows[row][col]
            : null;
        if (cell) {
          setHoveredEntity({ structureId: structureKey, indices: [row, col] });
          pill.textContent = `[${row}][${col}] = ${cell.text || '""'}`;
          pill.style.display = 'block';
          return;
        }
      } else {
        const idx = Math.floor(wx / meta.stride);
        const rx = wx - idx * meta.stride;
        const yMax = meta.topOffset + (meta.isBars ? meta.maxBarH + 20 : meta.cellH);
        if (
          idx >= 0 &&
          idx < meta.cols &&
          rx >= 0 &&
          rx <= meta.cellW &&
          wy >= meta.topOffset &&
          wy <= yMax
        ) {
          const item = frame.items[idx];
          if (item) {
            setHoveredEntity({ structureId: structureKey, indices: [item.idx] });
            pill.textContent = `[${item.idx}] = ${item.text}`;
            pill.style.display = 'block';
            return;
          }
        }
      }
      pill.style.display = 'none';
      clearHover();
    },
    [viewportElRef, clearHover, setHoveredEntity, structureKey]
  );

  const handlePointerLeave = useCallback(() => {
    clearHover();
    if (hoverPillRef.current) hoverPillRef.current.style.display = 'none';
  }, [clearHover]);

  const headerTitle = useMemo(() => {
    if (frameFlags.isMatrix) return `${t(locale, 'viz.matrixTitle')} · ${varName}`;
    if (frameFlags.isBSearch) return `${t(locale, 'viz.bsearchTitle')} · ${varName}`;
    if (frameFlags.isBars) return `${t(locale, 'viz.barsTitle')} · ${varName}`;
    return `${t(locale, 'viz.arrayTitle')} · ${varName}`;
  }, [frameFlags.isMatrix, frameFlags.isBSearch, frameFlags.isBars, locale, varName]);

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={headerTitle}
        meta={headerMeta || undefined}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
      />
      <div className="px-2.5 py-0.5 border-b border-subtle bg-elevated/40 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          {rangeBadge && (
            <span className="text-[11px] font-medium tabular-nums px-1.5 py-0.5 rounded bg-control text-primary">
              {rangeBadge}
            </span>
          )}
          {frameFlags.hasData && !frameFlags.isMatrix && !frameFlags.isStringTarget && (
            <LensToolbar
              locale={locale}
              lenses={ARRAY_LENSES}
              activeLensId={primaryLens}
              onSelectLens={(id) => {
                setPrimaryLens(id);
                if (viewOverrides[varName]) {
                  setViewOverride(varName, id);
                }
              }}
            />
          )}
        </div>
        <ZoomControls
          locale={locale}
          zoomLabelRef={zoomLabelRef}
          onZoomOut={() => zoomBy(1 / 1.25)}
          onZoomIn={() => zoomBy(1.25)}
          onFit={() => {
            const fr = lastFrameRef.current;
            const count = Math.max(1, fr?.items.length ?? 8);
            fitToBounds(count * 58, 130, 16);
          }}
          followActive={followActive}
          onToggleFollowActive={() => setFollowActive((f) => !f)}
          onReset={resetView}
        />
      </div>

      {windowBounds && (
        <div className="flex items-center gap-2 px-3 py-1 text-xs border-b border-subtle bg-elevated/40 shrink-0">
          <span className="text-[11px] text-secondary tabular-nums">
            [{windowBounds.winStart}…{windowBounds.winEnd - 1}]
          </span>
          <input
            type="range"
            className="flex-1 h-1 cursor-pointer"
            min={windowBounds.min}
            max={windowBounds.max}
            aria-label={t(locale, 'viz.firstVisibleIdx')}
            value={windowBounds.winStart}
            onChange={(e) => setManualStart(Number(e.target.value))}
          />
          <button
            type="button"
            onClick={() => setManualStart(null)}
            aria-pressed={manualStart === null}
            className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
              manualStart === null
                ? 'bg-control text-primary'
                : 'text-secondary hover:text-primary hover:bg-hover'
            }`}
          >
            Auto
          </button>
        </div>
      )}

      <div
        ref={viewportRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className="viz-dot-grid relative flex-1 min-h-0 overflow-hidden touch-none cursor-grab active:cursor-grabbing"
      >
        <canvas ref={canvasRef} className="block w-full h-full" />
        <div
          ref={hoverPillRef}
          style={{ display: 'none' }}
          className="pointer-events-none absolute left-2 bottom-2 px-2 py-0.5 rounded border border-subtle bg-elevated/95 text-[11px] font-medium text-primary tabular-nums"
        />
        {!frameFlags.hasData && (
          <div className="absolute inset-0 flex items-center justify-center p-3 text-xs text-muted pointer-events-none">
            {t(locale, 'viz.stagePlaceholder')}
          </div>
        )}
        {frameFlags.hasData && frameFlags.isEmpty && (
          <div className="absolute inset-0 flex items-center justify-center p-3 text-xs text-muted pointer-events-none">
            {t(locale, 'viz.emptyVector')}
          </div>
        )}
      </div>
    </div>
  );
});
