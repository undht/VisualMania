import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TracePayload, TraceValue } from '../types/trace';
import { parseTraceNumber, readArrayElements, resolveStepState } from '../types/traceHelpers';
import { registerCanvasSvgExporter } from '../utils/exportVisualizer';
import { ZoomControls } from './ZoomControls';
import { resolveStructureVid } from './structures/extractor';
import { useZoomPan } from './useZoomPan';

function getNum(pool: readonly TraceValue[], vid: number | undefined): number | null {
  if (vid === undefined) return null;
  return parseTraceNumber(pool[vid], true);
}

interface MathSieveFrame {
  mode: 'sieve' | 'math' | 'constructive';
  mod: number;
  rawNum: number;
  rem: number;
  elements: number[];
  totalCount: number;
  mutatedIndices: Set<number>;
  activeP: number | null;
  activeIdx: number | null;
  primeCount: number;
  sum: number;
}

function computeMathSieveFrame(
  trace: TracePayload | null,
  stepIndex: number,
  varName: string,
  options: Record<string, string | number | boolean | string[]>
): MathSieveFrame | null {
  if (!trace) return null;
  const resolved = resolveStepState(trace, stepIndex);
  if (!resolved) return null;

  const ownerFrameId = options.ownerFrameId as string | number | undefined;
  const targetVid = resolveStructureVid(trace, resolved, varName, ownerFrameId);
  const targetVal = targetVid !== undefined ? trace.valuePool[targetVid] : undefined;
  if (!targetVal) return null;

  const modeRaw = String(options.mode || 'sieve');
  const mode: MathSieveFrame['mode'] =
    modeRaw === 'math' ? 'math' : modeRaw === 'constructive' ? 'constructive' : 'sieve';

  const mutatedIndices = new Set<number>();
  const matchesTarget = (name: string) =>
    name === varName || name.endsWith(`.${varName}`) || varName.endsWith(`.${name}`);
  for (const m of resolved.step.mutations) {
    if (matchesTarget(m.variableName) && m.indices.length > 0) {
      mutatedIndices.add(m.indices[0]);
    }
  }

  if (mode === 'math') {
    const rawMod = Number(options.mod ?? 12);
    const mod = Number.isFinite(rawMod) && rawMod >= 2 ? Math.min(60, Math.trunc(rawMod)) : 12;
    const rawNum = getNum(trace.valuePool, targetVid) ?? 0;
    const rem = ((rawNum % mod) + mod) % mod;
    return {
      mode,
      mod,
      rawNum,
      rem,
      elements: [],
      totalCount: 0,
      mutatedIndices,
      activeP: null,
      activeIdx: null,
      primeCount: 0,
      sum: 0,
    };
  }

  if (targetVal.kind !== 'array') return null;
  const allElems = readArrayElements(targetVal);
  const elements = allElems.slice(0, 402).map((id) => getNum(trace.valuePool, id) ?? 0);

  if (mode === 'constructive') {
    const activeIdx =
      getNum(trace.valuePool, resolveStructureVid(trace, resolved, 'i', ownerFrameId)) ??
      getNum(trace.valuePool, resolveStructureVid(trace, resolved, 'idx', ownerFrameId));
    const sum = elements.reduce((a, b) => a + b, 0);
    return {
      mode,
      mod: 12,
      rawNum: 0,
      rem: 0,
      elements,
      totalCount: allElems.length,
      mutatedIndices,
      activeP: null,
      activeIdx,
      primeCount: 0,
      sum,
    };
  }

  const activeP =
    getNum(trace.valuePool, resolveStructureVid(trace, resolved, 'p', ownerFrameId)) ??
    getNum(trace.valuePool, resolveStructureVid(trace, resolved, 'i', ownerFrameId));
  const primeCount = elements.slice(2).filter((v) => v !== 0).length;

  return {
    mode: 'sieve',
    mod: 12,
    rawNum: 0,
    rem: 0,
    elements,
    totalCount: allElems.length,
    mutatedIndices,
    activeP,
    activeIdx: null,
    primeCount,
    sum: 0,
  };
}

function readPalette() {
  const styles = getComputedStyle(document.documentElement);
  return {
    bgStage: styles.getPropertyValue('--bg-stage').trim() || '#141416',
    bgPanel: styles.getPropertyValue('--bg-panel').trim() || '#1A1A1C',
    borderSubtle: styles.getPropertyValue('--border-subtle').trim() || '#27272A',
    textPrimary: styles.getPropertyValue('--text-primary').trim() || '#F4F4F5',
    textSecondary: styles.getPropertyValue('--text-secondary').trim() || '#A1A1AA',
    textMuted: styles.getPropertyValue('--text-muted').trim() || '#71717A',
  };
}

function buildMathSieveSvg(frame: MathSieveFrame | null): string {
  const pal = readPalette();
  if (!frame) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="100%" height="100%" fill="${pal.bgStage}"/></svg>`;
  }

  if (frame.mode === 'math') {
    const cx = 140;
    const cy = 110;
    const radius = 82;
    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="280" height="220" viewBox="0 0 280 220">`,
      `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
      `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${pal.bgPanel}" stroke="${pal.borderSubtle}" stroke-width="1.5"/>`,
    ];
    const labelStep = frame.mod > 24 ? Math.ceil(frame.mod / 24) : 1;
    for (let k = 0; k < frame.mod; k++) {
      const angle = (2 * Math.PI * k) / frame.mod - Math.PI / 2;
      const x = cx + (radius - 16) * Math.cos(angle);
      const y = cy + (radius - 16) * Math.sin(angle);
      const isSel = k === frame.rem;
      const showLabel = isSel || k % labelStep === 0;
      if (isSel) {
        parts.push(
          `<circle cx="${x}" cy="${y}" r="11" fill="rgba(59,130,246,0.16)" stroke="#3B82F6" stroke-width="1.5"/>`
        );
      } else if (!showLabel) {
        parts.push(`<circle cx="${x}" cy="${y}" r="1.5" fill="${pal.textMuted}"/>`);
      }
      if (showLabel) {
        parts.push(
          `<text x="${x}" y="${y + 3.5}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="10" font-weight="${isSel ? '700' : '500'}" fill="${isSel ? '#3B82F6' : pal.textSecondary}">${k}</text>`
        );
      }
    }
    parts.push(
      `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="15" font-weight="700" fill="#3B82F6">${frame.rem}</text>`,
      `</svg>`
    );
    return parts.join('');
  }

  if (frame.mode === 'constructive') {
    const cellW = 40;
    const cellH = 36;
    const gap = 6;
    const cols = Math.min(12, Math.max(1, frame.elements.length));
    const rows = Math.ceil(frame.elements.length / cols);
    const w = cols * (cellW + gap) + 24;
    const h = rows * (cellH + 18) + 24;
    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
      `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
    ];
    frame.elements.forEach((val, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const x = 12 + c * (cellW + gap);
      const y = 12 + r * (cellH + 18);
      const isMut = frame.mutatedIndices.has(idx);
      const isCur = frame.activeIdx === idx;
      const fill = isMut
        ? 'rgba(246,112,112,0.14)'
        : isCur
        ? 'rgba(59,130,246,0.14)'
        : pal.bgPanel;
      const stroke = isMut ? '#F67070' : isCur ? '#3B82F6' : pal.borderSubtle;
      const color = isMut ? '#F67070' : isCur ? '#3B82F6' : pal.textPrimary;
      parts.push(
        `<text x="${x + cellW / 2}" y="${y + 9}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="9" fill="${pal.textMuted}">[${idx}]</text>`,
        `<rect x="${x}" y="${y + 13}" width="${cellW}" height="${cellH}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`,
        `<text x="${x + cellW / 2}" y="${y + 13 + cellH / 2 + 4}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="600" fill="${color}">${val}</text>`
      );
    });
    parts.push('</svg>');
    return parts.join('');
  }

  // Sieve SVG
  const items = frame.elements.slice(2);
  const cellW = 36;
  const cellH = 32;
  const gap = 6;
  const cols = Math.min(10, Math.max(5, Math.ceil(Math.sqrt(Math.max(1, items.length)))));
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const w = cols * (cellW + gap) + 24;
  const h = rows * (cellH + gap) + 24;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
  ];
  items.forEach((val, idx) => {
    const num = idx + 2;
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = 12 + c * (cellW + gap);
    const y = 12 + r * (cellH + gap);
    const isPrime = val !== 0;
    const isActiveP = frame.activeP === num;
    const isMarkedNow = frame.mutatedIndices.has(num);
    const fill = isMarkedNow
      ? 'rgba(246,112,112,0.14)'
      : isActiveP
      ? 'rgba(59,130,246,0.14)'
      : isPrime
      ? 'rgba(34,197,94,0.1)'
      : pal.bgPanel;
    const stroke = isMarkedNow
      ? '#F67070'
      : isActiveP
      ? '#3B82F6'
      : isPrime
      ? '#22C55E'
      : pal.borderSubtle;
    const color = isMarkedNow
      ? '#F67070'
      : isActiveP
      ? '#3B82F6'
      : isPrime
      ? '#22C55E'
      : pal.textMuted;
    const opacity = !isPrime && !isMarkedNow && !isActiveP ? 0.45 : 1;
    parts.push(
      `<g opacity="${opacity}">`,
      `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`,
      `<text x="${x + cellW / 2}" y="${y + cellH / 2 + 4}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="600" fill="${color}">${num}</text>`,
      `</g>`
    );
  });
  parts.push('</svg>');
  return parts.join('');
}

export interface MathSieveVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function MathSieveVisualizer({
  viewId,
  varName,
  options = {},
  isMaximized = false,
}: MathSieveVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const theme = useWorkbenchStore((s) => s.theme);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const modeRaw = String(options.mode || 'sieve');
  const rawModOpt = Number(options.mod ?? 12);
  const modOpt = Number.isFinite(rawModOpt) && rawModOpt >= 2 ? Math.min(60, Math.trunc(rawModOpt)) : 12;

  const [metaText, setMetaText] = useState<string>('');
  const metaRef = useRef(metaText);
  metaRef.current = metaText;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameRef = useRef<MathSieveFrame | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const localeRef = useRef(locale);
  localeRef.current = locale;

  const drawRef = useRef<() => void>(() => {});
  const scheduleDrawRef = useRef<() => void>(() => {});

  const { viewportRef, viewportElRef, zoomLabelRef, getState, zoomBy, resetView } = useZoomPan({
    minScale: 0.3,
    maxScale: 5,
    onTransform: useCallback(() => scheduleDrawRef.current(), []),
    resetKey: viewId,
  });

  drawRef.current = () => {
    const canvas = canvasRef.current;
    const container = viewportElRef.current;
    if (!canvas || !container) return;

    const st = useWorkbenchStore.getState();
    const frame = computeMathSieveFrame(st.trace, st.stepIndex, varName, optionsRef.current);
    lastFrameRef.current = frame;

    let nextMeta = '';
    if (frame) {
      const truncSuffix =
        frame.totalCount > frame.elements.length
          ? ` (+${frame.totalCount - frame.elements.length})`
          : '';
      if (frame.mode === 'math') {
        nextMeta = `${frame.rawNum} ≡ ${frame.rem} (mod ${frame.mod})`;
      } else if (frame.mode === 'constructive') {
        nextMeta = `len=${frame.elements.length} sum=${frame.sum}${truncSuffix}`;
      } else {
        nextMeta = `${t(localeRef.current, 'viz.primesCount', { count: frame.primeCount })}${truncSuffix}`;
      }
    }
    if (nextMeta !== metaRef.current) {
      setMetaText(nextMeta);
    }

    const rect = container.getBoundingClientRect();
    const cssW = Math.max(160, Math.floor(rect.width));
    const cssH = Math.max(120, Math.floor(rect.height));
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

    if (!frame) {
      ctx.font = '500 12px "Inter", system-ui, sans-serif';
      ctx.fillStyle = pal.textMuted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(varName, cssW / 2, cssH / 2);
      return;
    }
    const cam = getState();

    if (frame.mode === 'math') {
      const logicalW = 280;
      const logicalH = 220;
      const scale = Math.min(1, (cssW - 16) / logicalW, (cssH - 16) / logicalH);
      const offX = (cssW - logicalW * scale) / 2;
      const offY = (cssH - logicalH * scale) / 2;
      ctx.save();
      ctx.translate(cam.tx, cam.ty);
      ctx.scale(cam.scale, cam.scale);
      ctx.translate(offX, offY);
      ctx.scale(scale, scale);

      const cx = 140;
      const cy = 110;
      const radius = 82;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = pal.bgPanel;
      ctx.fill();
      ctx.strokeStyle = pal.borderSubtle;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const labelStep = frame.mod > 24 ? Math.ceil(frame.mod / 24) : 1;
      for (let k = 0; k < frame.mod; k++) {
        const angle = (2 * Math.PI * k) / frame.mod - Math.PI / 2;
        const x = cx + (radius - 16) * Math.cos(angle);
        const y = cy + (radius - 16) * Math.sin(angle);
        const isSel = k === frame.rem;
        const showLabel = isSel || k % labelStep === 0;
        if (isSel) {
          ctx.beginPath();
          ctx.arc(x, y, 11, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(59, 130, 246, 0.16)';
          ctx.fill();
          ctx.strokeStyle = '#3B82F6';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else if (!showLabel) {
          ctx.beginPath();
          ctx.arc(x, y, 1.5, 0, Math.PI * 2);
          ctx.fillStyle = pal.textMuted;
          ctx.fill();
        }
        if (showLabel) {
          ctx.font = `${isSel ? '700' : '500'} 10px "Inter", system-ui, sans-serif`;
          ctx.fillStyle = isSel ? '#3B82F6' : pal.textSecondary;
          ctx.fillText(String(k), x, y);
        }
      }

      ctx.font = '700 15px "Inter", system-ui, sans-serif';
      ctx.fillStyle = '#3B82F6';
      ctx.fillText(String(frame.rem), cx, cy);
      ctx.restore();
      return;
    }

    if (frame.mode === 'constructive') {
      const cellW = 40;
      const cellH = 36;
      const gap = 6;
      const cols = Math.min(12, Math.max(1, frame.elements.length));
      const rows = Math.max(1, Math.ceil(frame.elements.length / cols));
      const totalW = cols * cellW + (cols - 1) * gap;
      const totalH = rows * (cellH + 18) - 4;
      const scale = Math.min(1, (cssW - 24) / Math.max(1, totalW), (cssH - 24) / Math.max(1, totalH));
      const offX = (cssW - totalW * scale) / 2;
      const offY = (cssH - totalH * scale) / 2;

      ctx.save();
      ctx.translate(cam.tx, cam.ty);
      ctx.scale(cam.scale, cam.scale);
      ctx.translate(offX, offY);
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      frame.elements.forEach((val, idx) => {
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        const x = c * (cellW + gap);
        const y = r * (cellH + 18);
        const isMut = frame.mutatedIndices.has(idx);
        const isCur = frame.activeIdx === idx;

        ctx.font = '500 9.5px "Inter", system-ui, sans-serif';
        ctx.fillStyle = pal.textMuted;
        ctx.fillText(`[${idx}]`, x + cellW / 2, y + 6);

        ctx.beginPath();
        ctx.roundRect(x, y + 14, cellW, cellH, 4);
        ctx.fillStyle = isMut
          ? 'rgba(246, 112, 112, 0.14)'
          : isCur
          ? 'rgba(59, 130, 246, 0.14)'
          : pal.bgPanel;
        ctx.fill();
        ctx.lineWidth = isMut || isCur ? 1.25 : 1;
        ctx.strokeStyle = isMut ? '#F67070' : isCur ? '#3B82F6' : pal.borderSubtle;
        ctx.stroke();

        const valStr = String(val);
        const shown = valStr.length > 5 ? `${valStr.slice(0, 4)}…` : valStr;
        ctx.font = `600 ${shown.length > 3 ? 10 : 12}px "Inter", system-ui, sans-serif`;
        ctx.fillStyle = isMut ? '#F59E0B' : isCur ? '#3B82F6' : pal.textPrimary;
        ctx.fillText(shown, x + cellW / 2, y + 14 + cellH / 2 + 0.5);
      });
      ctx.restore();
      return;
    }

    // Default: Sieve of Eratosthenes grid (2..N)
    const count = Math.max(0, frame.elements.length - 2);
    if (count === 0) return;

    const cellW = 36;
    const cellH = 32;
    const gap = 6;
    const cols = Math.min(10, Math.max(5, Math.ceil(Math.sqrt(count))));
    const rows = Math.ceil(count / cols);
    const totalW = cols * cellW + (cols - 1) * gap;
    const totalH = rows * cellH + (rows - 1) * gap;
    const scale = Math.min(1, (cssW - 24) / totalW, (cssH - 24) / totalH);
    const offX = (cssW - totalW * scale) / 2;
    const offY = (cssH - totalH * scale) / 2;

    ctx.save();
    ctx.translate(cam.tx, cam.ty);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(offX, offY);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 12px "Inter", system-ui, sans-serif';

    for (let idx = 0; idx < count; idx++) {
      const num = idx + 2;
      const val = frame.elements[num];
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const x = c * (cellW + gap);
      const y = r * (cellH + gap);

      const isPrime = val !== 0;
      const isActiveP = frame.activeP === num;
      const isMarkedNow = frame.mutatedIndices.has(num);

      let bg = pal.bgPanel;
      let border = pal.borderSubtle;
      let color = pal.textMuted;

      if (isMarkedNow) {
        bg = 'rgba(246, 112, 112, 0.14)';
        border = '#F67070';
        color = '#F67070';
      } else if (isActiveP) {
        bg = 'rgba(59, 130, 246, 0.14)';
        border = '#3B82F6';
        color = '#3B82F6';
      } else if (isPrime) {
        bg = 'rgba(34, 197, 94, 0.1)';
        border = '#22C55E';
        color = '#22C55E';
      }

      ctx.save();
      ctx.globalAlpha = !isPrime && !isMarkedNow && !isActiveP ? 0.45 : 1;
      ctx.beginPath();
      ctx.roundRect(x, y, cellW, cellH, 4);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = isMarkedNow || isActiveP ? 1.25 : 1;
      ctx.strokeStyle = border;
      ctx.stroke();

      ctx.fillStyle = color;
      const numStr = String(num);
      ctx.font = `600 ${numStr.length > 3 ? 10 : 12}px "Inter", system-ui, sans-serif`;
      ctx.fillText(numStr, x + cellW / 2, y + cellH / 2 + 0.5);
      ctx.restore();
    }

    ctx.restore();
  };

  useEffect(() => {
    if (canvasRef.current) {
      registerCanvasSvgExporter(
        canvasRef.current,
        () => buildMathSieveSvg(lastFrameRef.current),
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
    const unsub = useWorkbenchStore.subscribe((s) => {
      if (s.trace === prevTrace && s.stepIndex === prevStep) return;
      prevTrace = s.trace;
      prevStep = s.stepIndex;
      scheduleDraw();
    });

    const ro = new ResizeObserver(scheduleDraw);
    if (viewportElRef.current) ro.observe(viewportElRef.current);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      unsub();
      ro.disconnect();
    };
  }, [varName, viewportElRef]);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => drawRef.current());
    return () => cancelAnimationFrame(rafId);
  }, [theme, locale, options]);

  const titleText =
    modeRaw === 'math'
      ? `${t(locale, 'viz.mathClockTitle')} · ${varName} mod ${modOpt}`
      : modeRaw === 'constructive'
      ? `${t(locale, 'viz.constructiveTitle')} · ${varName}`
      : `${t(locale, 'viz.sieveTitle')} · ${varName}`;

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={titleText}
        meta={metaText}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
      />
      <div className="px-2.5 py-0.5 border-b border-subtle bg-elevated/40 flex flex-wrap items-center justify-end gap-1.5 shrink-0">
        <ZoomControls
          locale={locale}
          zoomLabelRef={zoomLabelRef}
          onZoomOut={() => zoomBy(1 / 1.25)}
          onZoomIn={() => zoomBy(1.25)}
          onReset={resetView}
        />
      </div>

      <div
        ref={viewportRef}
        className="viz-dot-grid relative flex-1 min-h-0 overflow-hidden touch-none cursor-grab active:cursor-grabbing"
      >
        <canvas ref={canvasRef} className="block w-full h-full" />
      </div>
    </div>
  );
});
