import type { Locale, ThemeMode, TracePayload } from '../types/trace';
import type { GifEncodeRequest, GifEncodeResponse } from '../workers/gifExport.worker';
import { type MuxedVideoChunk, muxWebmVideo } from './webmMuxer';
import {
  type CodeToken,
  type ExportOrientation,
  type ExportSpeed,
  type ExportStyle,
  type PresentationSlide,
  type SmartCameraTarget,
  type StepExportSnapshot,
  buildInteractivePresentationHtml,
  collectStepExportData,
  restyleSvgForManim,
  tokenizeCodeLine,
} from './exportPresentation';

export function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const canvasSvgExporters = new WeakMap<HTMLCanvasElement, () => string>();
const canvasSyncDrawers = new WeakMap<HTMLCanvasElement, () => void>();

export function registerCanvasSvgExporter(
  canvas: HTMLCanvasElement,
  buildSvg: () => string,
  syncDraw?: () => void
): void {
  canvasSvgExporters.set(canvas, buildSvg);
  if (syncDraw) {
    canvasSyncDrawers.set(canvas, syncDraw);
  }
}

function flushStageCanvases(stageEl: HTMLElement | null | undefined): void {
  if (!stageEl) return;
  const canvases = stageEl.querySelectorAll('canvas');
  canvases.forEach((c) => {
    const syncDraw = canvasSyncDrawers.get(c);
    if (syncDraw) syncDraw();
  });
}

function readThemeColors() {
  const styles = getComputedStyle(document.documentElement);
  return {
    bgCanvas: styles.getPropertyValue('--bg-canvas').trim() || '#0F0F0F',
    bgStage: styles.getPropertyValue('--bg-stage').trim() || '#141416',
    bgPanel: styles.getPropertyValue('--bg-panel').trim() || '#1A1A1C',
    bgElevated: styles.getPropertyValue('--bg-elevated').trim() || '#222226',
    bgControl: styles.getPropertyValue('--bg-control').trim() || '#2A2A2E',
    borderSubtle: styles.getPropertyValue('--border-subtle').trim() || '#27272A',
    borderActive: styles.getPropertyValue('--border-active').trim() || '#3A3A40',
    textPrimary: styles.getPropertyValue('--text-primary').trim() || '#F4F4F5',
    textSecondary: styles.getPropertyValue('--text-secondary').trim() || '#A1A1AA',
    textMuted: styles.getPropertyValue('--text-muted').trim() || '#71717A',
  };
}

function resolveCssVariables(svgMarkup: string): string {
  const pal = readThemeColors();
  const vars: Record<string, string> = {
    '--bg-canvas': pal.bgCanvas,
    '--bg-stage': pal.bgStage,
    '--bg-panel': pal.bgPanel,
    '--bg-elevated': pal.bgElevated,
    '--border-subtle': pal.borderSubtle,
    '--border-active': pal.borderActive,
    '--text-primary': pal.textPrimary,
    '--text-secondary': pal.textSecondary,
    '--text-muted': pal.textMuted,
  };
  let out = svgMarkup;
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`var(${k})`).join(v);
  }
  return out;
}

function findPrimaryCanvas(stageEl: HTMLElement): HTMLCanvasElement | null {
  const canvases = Array.from(stageEl.querySelectorAll('canvas'));
  return canvases.reduce<HTMLCanvasElement | null>((best, cur) => {
    if (cur.width === 0 || cur.height === 0) return best;
    const r = cur.getBoundingClientRect();
    const br = best?.getBoundingClientRect();
    if (!best) return cur;
    return r.width * r.height > (br?.width ?? 0) * (br?.height ?? 0) ? cur : best;
  }, null);
}

function parseSvgDimensions(svgStr: string): { width: number; height: number } {
  const vbMatch = svgStr.match(/viewBox=["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
  if (vbMatch) {
    const w = parseFloat(vbMatch[1]);
    const h = parseFloat(vbMatch[2]);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  const wMatch = svgStr.match(/\bwidth=["']([\d.]+)(?:px)?["']/i);
  const hMatch = svgStr.match(/\bheight=["']([\d.]+)(?:px)?["']/i);
  const w = wMatch ? parseFloat(wMatch[1]) : 640;
  const h = hMatch ? parseFloat(hMatch[1]) : 360;
  return { width: w > 0 ? w : 640, height: h > 0 ? h : 360 };
}

function normalizeStandaloneSvg(rawSvg: string): { svg: string; width: number; height: number } {
  const resolved = resolveCssVariables(rawSvg);
  const { width, height } = parseSvgDimensions(resolved);
  let out = resolved;
  if (!/viewBox=/i.test(out)) {
    out = out.replace(/<svg\b/i, `<svg viewBox="0 0 ${width} ${height}"`);
  }
  return { svg: out, width, height };
}

function buildStandaloneSvg(stageEl: HTMLElement): { svg: string; width: number; height: number } {
  const pal = readThemeColors();

  const canvas = findPrimaryCanvas(stageEl);
  if (canvas) {
    const exporter = canvasSvgExporters.get(canvas);
    if (exporter) {
      return normalizeStandaloneSvg(exporter());
    }
  }

  const svgs = Array.from(stageEl.querySelectorAll('svg')).filter((cur) => {
    if (cur.classList.contains('lucide') || cur.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    const r = cur.getBoundingClientRect();
    const vb = (cur.getAttribute('viewBox') || '').trim();
    if (vb === '0 0 24 24' && r.width <= 64 && r.height <= 64) {
      return false;
    }
    return r.width > 0 && r.height > 0;
  });
  const targetSvg = svgs.reduce<SVGSVGElement | null>((best, cur) => {
    const r = cur.getBoundingClientRect();
    const br = best?.getBoundingClientRect();
    if (!best) return cur;
    return r.width * r.height > (br?.width ?? 0) * (br?.height ?? 0) ? cur : best;
  }, null);

  if (targetSvg) {
    const clone = targetSvg.cloneNode(true) as SVGSVGElement;
    const rect = targetSvg.getBoundingClientRect();
    const rawW = clone.getAttribute('width') || String(Math.max(320, Math.round(rect.width)));
    const rawH = clone.getAttribute('height') || String(Math.max(200, Math.round(rect.height)));
    const vb =
      clone.getAttribute('viewBox') ||
      `0 0 ${parseFloat(rawW) || 640} ${parseFloat(rawH) || 360}`;
    const [, , vw = '640', vh = '360'] = vb.trim().split(/\s+/);

    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('viewBox', vb);
    clone.setAttribute('width', vw);
    clone.setAttribute('height', vh);

    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', '0');
    bgRect.setAttribute('y', '0');
    bgRect.setAttribute('width', '100%');
    bgRect.setAttribute('height', '100%');
    bgRect.setAttribute('fill', pal.bgStage);
    clone.insertBefore(bgRect, clone.firstChild);

    return normalizeStandaloneSvg(new XMLSerializer().serializeToString(clone));
  }

  return {
    width: 640,
    height: 360,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"></svg>`,
  };
}

function upscaleSvgForCrispRaster(svg: string, width: number, height: number, scale = 2): string {
  const rw = Math.min(2048, Math.max(640, Math.round(width * scale)));
  const rh = Math.min(2048, Math.max(360, Math.round(height * scale)));
  return svg.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const cleaned = attrs
      .replace(/\swidth=["'][^"']*["']/gi, '')
      .replace(/\sheight=["'][^"']*["']/gi, '');
    return `<svg${cleaned} width="${rw}" height="${rh}">`;
  });
}

interface RasterizedViz {
  svgKey: string;
  image: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function rasterizeStageImage(
  stageEl: HTMLElement,
  style: ExportStyle,
  prevViz?: RasterizedViz | null
): Promise<RasterizedViz> {
  const { svg, width, height } = buildStandaloneSvg(stageEl);
  const styledSvg = style === 'manim' ? restyleSvgForManim(svg) : svg;
  if (prevViz && prevViz.svgKey === styledSvg) {
    return prevViz;
  }

  const crispSvg = upscaleSvgForCrispRaster(styledSvg, width, height, 2);
  const blob = new Blob([crispSvg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('SVG rasterization failed'));
      img.src = url;
    });
    if (typeof img.decode === 'function') { try { await img.decode(); } catch {} }
    if (typeof img.decode === 'function') {
      try {
        await img.decode();
      } catch {
        // ignore if already decoded
      }
    }
    const natW = img.naturalWidth || width * 2;
    const natH = img.naturalHeight || height * 2;

    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(img);
        URL.revokeObjectURL(url);
        return {
          svgKey: styledSvg,
          image: bitmap,
          width: bitmap.width || natW,
          height: bitmap.height || natH,
          cleanup: () => {
            try {
              bitmap.close();
            } catch {
              // ignore
            }
          },
        };
      } catch {
        // fallback to HTMLImageElement
      }
    }

    return {
      svgKey: styledSvg,
      image: img,
      width: natW,
      height: natH,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    const liveCanvas = findPrimaryCanvas(stageEl);
    if (liveCanvas) {
      return {
        svgKey: styledSvg,
        image: liveCanvas,
        width: liveCanvas.width,
        height: liveCanvas.height,
        cleanup: () => {},
      };
    }
    throw err;
  }
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportActiveVisualizerSvg(
  stageEl: HTMLElement | null,
  filename = 'visualmania-frame.svg'
): boolean {
  if (!stageEl) return false;
  const { svg } = buildStandaloneSvg(stageEl);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, filename);
  return true;
}

function sampleStepIndices(totalSteps: number, maxFrames: number): number[] {
  const count = Math.min(totalSteps, maxFrames);
  const indices: number[] = [];
  for (let i = 0; i < count; i++) {
    const step = count === 1 ? 0 : Math.round((i * (totalSteps - 1)) / (count - 1));
    if (indices[indices.length - 1] !== step) indices.push(step);
  }
  return indices;
}

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function lerpCamera(a: SmartCameraTarget, b: SmartCameraTarget, t: number): SmartCameraTarget {
  const e = easeInOutCubic(t);
  return {
    cx: a.cx + (b.cx - a.cx) * e,
    cy: a.cy + (b.cy - a.cy) * e,
    zoom: a.zoom + (b.zoom - a.zoom) * e,
  };
}

function fitTextEllipsis(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (maxW <= 12) return '';
  if (ctx.measureText(text).width <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + '…' : '…';
}

const TOKEN_COLORS_MANIM: Record<CodeToken['kind'], string> = {
  keyword: '#FC6255',
  type: '#58C4DD',
  number: '#F4D03F',
  string: '#83C167',
  func: '#58C4DD',
  comment: '#6B7280',
  plain: '#F4F4F5',
};

function drawTokenizedLine(
  ctx: CanvasRenderingContext2D,
  tokens: CodeToken[],
  x: number,
  y: number,
  maxX: number,
  charLimit: number,
  fontSize: number
): number {
  let cursorX = x;
  let rem = charLimit;
  if ('fontVariantLigatures' in ctx) {
    (ctx as CanvasRenderingContext2D & { fontVariantLigatures: string }).fontVariantLigatures = 'none';
  }
  for (const tk of tokens) {
    if (rem <= 0 || cursorX >= maxX) break;
    const slice = tk.text.slice(0, rem);
    rem -= slice.length;
    ctx.font = `${tk.kind === 'keyword' ? 600 : 400} ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = TOKEN_COLORS_MANIM[tk.kind];
    const clipped = fitTextEllipsis(ctx, slice, maxX - cursorX);
    ctx.fillText(clipped, cursorX, y);
    cursorX += ctx.measureText(clipped).width;
  }
  return cursorX;
}

interface BoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function drawVizImageWithCamera(
  ctx: CanvasRenderingContext2D,
  box: BoxRect,
  viz: RasterizedViz,
  camera: SmartCameraTarget,
  scale: number,
  alpha = 1
): void {
  const fitPad = 24 * scale;
  const availW = Math.max(40, box.w - fitPad * 2);
  const availH = Math.max(40, box.h - fitPad * 2);
  const baseScale = Math.min(availW / Math.max(1, viz.width), availH / Math.max(1, viz.height));
  const drawW = viz.width * baseScale * camera.zoom;
  const drawH = viz.height * baseScale * camera.zoom;
  const targetX = box.x + box.w / 2 - camera.cx * drawW;
  const targetY = box.y + box.h / 2 - camera.cy * drawH;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(viz.image, targetX, targetY, drawW, drawH);
  ctx.restore();
}

/**
 * Manim / 3Blue1Brown cinematic renderer:
 * Pure #000000 black canvas, zero UI chrome/cards, large mathematical serif variables,
 * white-bordered array boxes with coral mutation rings, syntax-highlighted floating code
 * that types each line strictly ONCE when first revealed, and subtle bottom watermark.
 */
function drawManimFrame(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  orientation: ExportOrientation;
  snapshot: StepExportSnapshot;
  viz: RasterizedViz;
  prevViz: RasterizedViz | null;
  camera: SmartCameraTarget;
  fadeAlpha: number;
  typeProgress: number;
  showCaret: boolean;
}): void {
  const {
    ctx,
    width,
    height,
    orientation,
    snapshot,
    viz,
    prevViz,
    camera,
    fadeAlpha,
    typeProgress,
    showCaret,
  } = params;
  const isVert = orientation === 'vertical';
  const scale = isVert ? width / 1080 : width / 1920;

  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  // Subtle top mathematical annotation (narration)
  const topMargin = Math.round((isVert ? 62 : 42) * scale);
  if (snapshot.narration) {
    ctx.font = `400 ${Math.round((isVert ? 28 : 24) * scale)}px Georgia, "Times New Roman", serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      fitTextEllipsis(ctx, snapshot.narration, width - 96 * scale),
      width / 2,
      topMargin
    );
  }

  // Bottom watermark (just like danimania.dev in reference video)
  const wmH = Math.round((isVert ? 78 : 50) * scale);
  ctx.font = `400 ${Math.round((isVert ? 42 : 28) * scale)}px Georgia, "Times New Roman", serif`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VisualMania', width / 2, height - wmH / 2 - 6 * scale);

  // Compute clean open layout zones (no card borders!)
  const padX = Math.round((isVert ? 48 : 54) * scale);
  const contentTop = topMargin + Math.round((isVert ? 42 : 34) * scale);
  const contentBottom = height - wmH - Math.round(14 * scale);
  const contentH = Math.max(200, contentBottom - contentTop);
  const contentW = width - padX * 2;

  let varsRect: BoxRect;
  let vizRect: BoxRect;
  let codeRect: BoxRect;

  if (isVert) {
    const varsH = Math.round(contentH * 0.22);
    const codeH = Math.round(contentH * 0.29);
    const vizH = contentH - varsH - codeH;
    varsRect = { x: padX, y: contentTop, w: contentW, h: varsH };
    vizRect = { x: Math.round(24 * scale), y: contentTop + varsH, w: width - Math.round(48 * scale), h: vizH };
    codeRect = { x: padX, y: contentTop + varsH + vizH, w: contentW, h: codeH };
  } else {
    const codeW = Math.round(contentW * 0.30);
    const varsW = Math.round(contentW * 0.25);
    const vizW = contentW - codeW - varsW;
    codeRect = { x: padX, y: contentTop, w: codeW, h: contentH };
    vizRect = { x: padX + codeW, y: contentTop, w: vizW, h: contentH };
    varsRect = { x: padX + codeW + vizW, y: contentTop, w: varsW, h: contentH };
  }

  // 1. Draw Visualization directly on #000000 with crossfade + dynamic zoom
  ctx.save();
  ctx.beginPath();
  ctx.rect(vizRect.x, vizRect.y, vizRect.w, vizRect.h);
  ctx.clip();
  if (prevViz && fadeAlpha < 0.99) {
    drawVizImageWithCamera(ctx, vizRect, prevViz, camera, scale, Math.max(0, 1 - fadeAlpha));
  }
  drawVizImageWithCamera(ctx, vizRect, viz, camera, scale, fadeAlpha);

  // Soft black edge vignette so zoomed branches never hard-clip like a guillotine
  const vig = Math.round(34 * scale);
  const topG = ctx.createLinearGradient(0, vizRect.y, 0, vizRect.y + vig);
  topG.addColorStop(0, '#000000');
  topG.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topG;
  ctx.fillRect(vizRect.x, vizRect.y, vizRect.w, vig);

  const botG = ctx.createLinearGradient(0, vizRect.y + vizRect.h - vig, 0, vizRect.y + vizRect.h);
  botG.addColorStop(0, 'rgba(0,0,0,0)');
  botG.addColorStop(1, '#000000');
  ctx.fillStyle = botG;
  ctx.fillRect(vizRect.x, vizRect.y + vizRect.h - vig, vizRect.w, vig);

  const leftG = ctx.createLinearGradient(vizRect.x, 0, vizRect.x + vig, 0);
  leftG.addColorStop(0, '#000000');
  leftG.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = leftG;
  ctx.fillRect(vizRect.x, vizRect.y, vig, vizRect.h);

  const rightG = ctx.createLinearGradient(vizRect.x + vizRect.w - vig, 0, vizRect.x + vizRect.w, 0);
  rightG.addColorStop(0, 'rgba(0,0,0,0)');
  rightG.addColorStop(1, '#000000');
  ctx.fillStyle = rightG;
  ctx.fillRect(vizRect.x + vizRect.w - vig, vizRect.y, vig, vizRect.h);
  ctx.restore();

  // 2. Draw Variables & Arrays (Manim serif math + white-bordered boxes)
  ctx.save();
  ctx.beginPath();
  ctx.rect(varsRect.x, varsRect.y, varsRect.w, varsRect.h);
  ctx.clip();

  const scalars = snapshot.variables.filter((v) => !v.arrayCells).slice(0, isVert ? 6 : 10);
  const arrays = snapshot.variables.filter((v) => v.arrayCells && v.arrayCells.length > 0).slice(0, 2);

  let curY = varsRect.y + Math.round((isVert ? 26 : 60) * scale);

  // Scalars rendered cleanly as mathematical equations
  if (scalars.length > 0) {
    const eqFont = Math.round((isVert ? 34 : 28) * scale);
    ctx.textBaseline = 'middle';
    if (isVert) {
      const perRow = Math.min(3, scalars.length);
      const colW = varsRect.w / perRow;
      scalars.forEach((v, idx) => {
        const row = Math.floor(idx / perRow);
        const col = idx % perRow;
        const cx = varsRect.x + colW * (col + 0.5);
        const cy = curY + row * Math.round(52 * scale);

        ctx.font = `italic 400 ${eqFont}px Georgia, "Times New Roman", serif`;
        const nameTxt = `${v.name}`;
        ctx.font = `400 ${eqFont}px Georgia, "Times New Roman", serif`;
        const eqTxt = v.oldValue ? ` = ${v.oldValue} → ${v.value}` : ` = ${v.value}`;

        ctx.font = `italic 400 ${eqFont}px Georgia, "Times New Roman", serif`;
        const nw = ctx.measureText(nameTxt).width;
        ctx.font = `400 ${eqFont}px Georgia, "Times New Roman", serif`;
        const ew = ctx.measureText(eqTxt).width;
        const startX = cx - (nw + ew) / 2;

        ctx.textAlign = 'left';
        ctx.font = `italic 400 ${eqFont}px Georgia, "Times New Roman", serif`;
        ctx.fillStyle = v.mutated ? '#FC6255' : '#58C4DD';
        ctx.fillText(nameTxt, startX, cy);

        ctx.font = `400 ${eqFont}px Georgia, "Times New Roman", serif`;
        ctx.fillStyle = v.mutated ? '#FC6255' : '#FFFFFF';
        ctx.fillText(fitTextEllipsis(ctx, eqTxt, colW - nw - 12 * scale), startX + nw, cy);
      });
      curY += Math.ceil(scalars.length / perRow) * Math.round(56 * scale) + Math.round(14 * scale);
    } else {
      scalars.forEach((v) => {
        ctx.textAlign = 'left';
        ctx.font = `italic 400 ${eqFont}px Georgia, "Times New Roman", serif`;
        ctx.fillStyle = v.mutated ? '#FC6255' : '#58C4DD';
        const nameTxt = `${v.name}`;
        ctx.fillText(nameTxt, varsRect.x + 12 * scale, curY);
        const nw = ctx.measureText(nameTxt).width;

        ctx.font = `400 ${eqFont}px Georgia, "Times New Roman", serif`;
        ctx.fillStyle = v.mutated ? '#FC6255' : '#FFFFFF';
        const eqTxt = v.oldValue ? ` = ${v.oldValue} → ${v.value}` : ` = ${v.value}`;
        ctx.fillText(
          fitTextEllipsis(ctx, eqTxt, varsRect.w - nw - 24 * scale),
          varsRect.x + 12 * scale + nw,
          curY
        );
        curY += Math.round(48 * scale);
      });
      curY += Math.round(18 * scale);
    }
  }

  // 1D Arrays rendered as crisp white-bordered Manim boxes
  for (const arr of arrays) {
    const cells = arr.arrayCells!;
    const maxBoxW = varsRect.w - Math.round(24 * scale);
    const cellW = Math.min(Math.round((isVert ? 84 : 56) * scale), Math.floor(maxBoxW / cells.length));
    const cellH = Math.round(cellW * 0.92);
    const totalBoxW = cellW * cells.length;
    const startX = varsRect.x + (varsRect.w - totalBoxW) / 2;

    // Array name label above boxes
    ctx.font = `italic 400 ${Math.round((isVert ? 26 : 22) * scale)}px Georgia, "Times New Roman", serif`;
    ctx.fillStyle = arr.mutated ? '#FC6255' : '#A1A1AA';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(arr.name, varsRect.x + varsRect.w / 2, curY);
    curY += Math.round((isVert ? 26 : 22) * scale);

    const mutSet = new Set(arr.mutatedIndices ?? []);
    const boxY = curY;

    // Outer white frame + inner dividers
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(1.5, 2.2 * scale);
    ctx.strokeRect(startX, boxY, totalBoxW, cellH);

    for (let ci = 0; ci < cells.length; ci++) {
      const cx = startX + ci * cellW;
      if (ci > 0) {
        ctx.beginPath();
        ctx.moveTo(cx, boxY);
        ctx.lineTo(cx, boxY + cellH);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1, 1.5 * scale);
        ctx.stroke();
      }
      const isCellMut = mutSet.has(ci);
      if (isCellMut) {
        ctx.fillStyle = 'rgba(252, 98, 85, 0.22)';
        ctx.fillRect(cx + 1, boxY + 1, cellW - 2, cellH - 2);
        ctx.strokeStyle = '#FC6255';
        ctx.lineWidth = Math.max(2, 3 * scale);
        ctx.strokeRect(cx + 1.5, boxY + 1.5, cellW - 3, cellH - 3);
      }
      ctx.font = `400 ${Math.round(cellH * 0.48)}px Georgia, "Times New Roman", serif`;
      ctx.fillStyle = isCellMut ? '#FC6255' : '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fitTextEllipsis(ctx, cells[ci], cellW - 8 * scale), cx + cellW / 2, boxY + cellH / 2);

      // Index below box
      ctx.font = `400 ${Math.round((isVert ? 18 : 14) * scale)}px "Inter", system-ui, sans-serif`;
      ctx.fillStyle = isCellMut ? '#FC6255' : '#71717A';
      ctx.fillText(String(ci), cx + cellW / 2, boxY + cellH + Math.round(16 * scale));
    }

    curY = boxY + cellH + Math.round((isVert ? 44 : 38) * scale);
  }

  // Stdout line rendered in large mathematical serif green
  if (snapshot.stdout.trim()) {
    const outLines = snapshot.stdout.trim().split('\n').slice(-2);
    ctx.font = `400 ${Math.round((isVert ? 34 : 26) * scale)}px Georgia, "Times New Roman", serif`;
    ctx.fillStyle = '#83C167';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    outLines.forEach((ol, idx) => {
      ctx.fillText(
        fitTextEllipsis(ctx, ol, varsRect.w - 16 * scale),
        varsRect.x + varsRect.w / 2,
        Math.min(varsRect.y + varsRect.h - 20 * scale, curY + idx * Math.round(38 * scale))
      );
    });
  }
  ctx.restore();

  // 3. Draw Floating Syntax-Highlighted Code (types ONLY lines where isNew === true!)
  ctx.save();
  ctx.beginPath();
  ctx.rect(codeRect.x, codeRect.y, codeRect.w, codeRect.h);
  ctx.clip();

  const fontSize = Math.round((isVert ? 27 : 21) * scale);
  const lineH = Math.round((isVert ? 44 : 36) * scale);
  const maxVisible = Math.max(1, Math.floor((codeRect.h - 16 * scale) / lineH));
  const lines = snapshot.codeLines;
  const curIdx = lines.findIndex((l) => l.isCurrent);
  let startIdx = 0;
  if (lines.length > maxVisible) {
    const anchor = curIdx >= 0 ? curIdx : lines.length - 1;
    startIdx = Math.max(0, Math.min(lines.length - maxVisible, anchor - Math.floor(maxVisible * 0.6)));
  }
  const visible = lines.slice(startIdx, startIdx + maxVisible);
  const blockH = visible.length * lineH;
  const startY = codeRect.y + Math.max(8 * scale, (codeRect.h - blockH) / 2);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  for (let i = 0; i < visible.length; i++) {
    const ln = visible[i];
    const ly = startY + i * lineH;
    const midY = ly + lineH / 2;

    if (ln.isCurrent) {
      ctx.fillStyle = 'rgba(88, 196, 221, 0.13)';
      ctx.beginPath();
      ctx.roundRect(codeRect.x, ly + 2 * scale, codeRect.w, lineH - 4 * scale, 6 * scale);
      ctx.fill();
      ctx.fillStyle = '#58C4DD';
      ctx.fillRect(codeRect.x, ly + 4 * scale, 4 * scale, lineH - 8 * scale);
    } else if (ln.isNext) {
      ctx.fillStyle = 'rgba(244, 208, 63, 0.55)';
      ctx.fillRect(codeRect.x, ly + 8 * scale, 3 * scale, lineH - 16 * scale);
    }

    ctx.save();
    ctx.globalAlpha = ln.isCurrent ? 1 : ln.isNext ? 0.85 : 0.62;

    // Minimalist indicator arrow on current line
    if (ln.isCurrent) {
      ctx.font = `700 ${Math.round(fontSize * 0.85)}px "Inter", system-ui, sans-serif`;
      ctx.fillStyle = '#58C4DD';
      ctx.fillText('▸', codeRect.x + 12 * scale, midY);
    }

    const tokens = tokenizeCodeLine(ln.text);
    const shouldType = ln.isNew && typeProgress < 1;
    const charLimit = shouldType
      ? Math.max(0, Math.round(ln.text.length * typeProgress))
      : ln.text.length;
    const textX = codeRect.x + 44 * scale;
    const endX = drawTokenizedLine(
      ctx,
      tokens,
      textX,
      midY,
      codeRect.x + codeRect.w - 16 * scale,
      charLimit,
      fontSize
    );

    if (shouldType && showCaret) {
      ctx.fillStyle = '#58C4DD';
      ctx.fillRect(endX + 3 * scale, ly + 8 * scale, 3 * scale, lineH - 16 * scale);
    }
    ctx.restore();
  }
  ctx.restore();
  ctx.restore();
}

function drawCardShell(
  ctx: CanvasRenderingContext2D,
  rect: BoxRect,
  title: string,
  subtitle: string,
  pal: ReturnType<typeof readThemeColors>,
  scale: number
): BoxRect {
  const r = Math.round(10 * scale);
  const hdrH = Math.round(36 * scale);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.w, rect.h, r);
  ctx.fillStyle = pal.bgPanel;
  ctx.fill();
  ctx.lineWidth = Math.max(1, scale);
  ctx.strokeStyle = pal.borderSubtle;
  ctx.stroke();
  ctx.clip();

  ctx.fillStyle = pal.bgElevated;
  ctx.fillRect(rect.x, rect.y, rect.w, hdrH);
  ctx.fillStyle = pal.borderSubtle;
  ctx.fillRect(rect.x, rect.y + hdrH - 1, rect.w, 1);

  ctx.font = `600 ${Math.round(13 * scale)}px "Inter", system-ui, sans-serif`;
  ctx.fillStyle = pal.textPrimary;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, rect.x + 14 * scale, rect.y + hdrH / 2);

  if (subtitle) {
    ctx.font = `500 ${Math.round(11.5 * scale)}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = pal.textMuted;
    ctx.textAlign = 'right';
    ctx.fillText(subtitle, rect.x + rect.w - 14 * scale, rect.y + hdrH / 2);
  }
  ctx.restore();

  return {
    x: rect.x,
    y: rect.y + hdrH,
    w: rect.w,
    h: Math.max(0, rect.h - hdrH),
  };
}

function drawStudioFrame(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  orientation: ExportOrientation;
  locale: Locale;
  snapshot: StepExportSnapshot;
  viz: RasterizedViz;
  camera: SmartCameraTarget;
  typeProgress: number;
  showCaret: boolean;
}): void {
  const {
    ctx,
    width,
    height,
    orientation,
    locale,
    snapshot,
    viz,
    camera,
    typeProgress,
    showCaret,
  } = params;
  const pal = readThemeColors();
  const isVert = orientation === 'vertical';
  const scale = isVert ? width / 1080 : width / 1920;
  const isEs = locale === 'es';

  ctx.save();
  ctx.fillStyle = pal.bgCanvas;
  ctx.fillRect(0, 0, width, height);

  const topH = Math.round((isVert ? 98 : 58) * scale);
  ctx.fillStyle = pal.bgElevated;
  ctx.fillRect(0, 0, width, topH);
  ctx.fillStyle = pal.borderSubtle;
  ctx.fillRect(0, topH - 1, width, 1);

  const brandY = Math.round((isVert ? 32 : 29) * scale);
  ctx.font = `700 ${Math.round(22 * scale)}px "Inter", system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#3B82F6';
  ctx.fillText('Visual', 20 * scale, brandY);
  const visualW = ctx.measureText('Visual').width;
  ctx.fillStyle = '#F67070';
  ctx.fillText('Mania', 20 * scale + visualW, brandY);

  const stepLabel = `${isEs ? 'Paso' : 'Step'} ${snapshot.stepIndex + 1} / ${snapshot.totalSteps}`;
  ctx.font = `600 ${Math.round(13.5 * scale)}px "Inter", system-ui, sans-serif`;
  const pillW = ctx.measureText(stepLabel).width + 24 * scale;
  const pillH = 28 * scale;
  const pillX = width - 20 * scale - pillW;
  const pillY = brandY - pillH / 2;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 6 * scale);
  ctx.fillStyle = pal.bgControl;
  ctx.fill();
  ctx.fillStyle = pal.textPrimary;
  ctx.textAlign = 'center';
  ctx.fillText(stepLabel, pillX + pillW / 2, brandY);

  ctx.font = `500 ${Math.round(14.5 * scale)}px "Inter", system-ui, sans-serif`;
  ctx.fillStyle = pal.textSecondary;
  if (isVert) {
    ctx.textAlign = 'left';
    ctx.fillText(
      fitTextEllipsis(ctx, snapshot.narration, width - 40 * scale),
      20 * scale,
      Math.round(72 * scale)
    );
  } else {
    ctx.textAlign = 'center';
    ctx.fillText(fitTextEllipsis(ctx, snapshot.narration, width - 440 * scale), width / 2, brandY);
  }

  const pad = Math.round(16 * scale);
  const gap = Math.round(14 * scale);
  const innerX = pad;
  const innerY = topH + pad;
  const innerW = width - pad * 2;
  const innerH = height - topH - pad * 2;

  let codeRect: BoxRect;
  let vizRect: BoxRect;
  let varsRect: BoxRect;

  if (isVert) {
    const varsH = Math.round(innerH * 0.22);
    const codeH = Math.round(innerH * 0.31);
    const vizHBox = innerH - varsH - codeH - gap * 2;
    varsRect = { x: innerX, y: innerY, w: innerW, h: varsH };
    vizRect = { x: innerX, y: innerY + varsH + gap, w: innerW, h: vizHBox };
    codeRect = { x: innerX, y: innerY + varsH + gap + vizHBox + gap, w: innerW, h: codeH };
  } else {
    const codeW = Math.round(innerW * 0.28);
    const varsW = Math.round(innerW * 0.23);
    const vizWBox = innerW - codeW - varsW - gap * 2;
    codeRect = { x: innerX, y: innerY, w: codeW, h: innerH };
    vizRect = { x: innerX + codeW + gap, y: innerY, w: vizWBox, h: innerH };
    varsRect = { x: innerX + codeW + gap + vizWBox + gap, y: innerY, w: varsW, h: innerH };
  }

  const vizBody = drawCardShell(
    ctx,
    vizRect,
    isEs ? 'Visualización' : 'Visualization',
    `${Math.round(camera.zoom * 100)}%`,
    pal,
    scale
  );
  ctx.save();
  ctx.beginPath();
  ctx.rect(vizBody.x, vizBody.y, vizBody.w, vizBody.h);
  ctx.clip();
  ctx.fillStyle = pal.bgStage;
  ctx.fillRect(vizBody.x, vizBody.y, vizBody.w, vizBody.h);
  drawVizImageWithCamera(ctx, vizBody, viz, camera, scale, 1);
  ctx.restore();

  const codeBody = drawCardShell(
    ctx,
    codeRect,
    isEs ? 'Código (función activa)' : 'Code (active function)',
    snapshot.activeFnName ? `${snapshot.activeFnName}()` : `L${snapshot.line}`,
    pal,
    scale
  );
  ctx.save();
  ctx.beginPath();
  ctx.rect(codeBody.x, codeBody.y, codeBody.w, codeBody.h);
  ctx.clip();

  const lineH = Math.round(28 * scale);
  const fontSize = Math.round(15 * scale);
  const maxVisibleLines = Math.max(1, Math.floor((codeBody.h - 16 * scale) / lineH));
  const lines = snapshot.codeLines;
  const curIdx = lines.findIndex((l) => l.isCurrent);
  let startIdx = 0;
  if (lines.length > maxVisibleLines) {
    const anchor = curIdx >= 0 ? curIdx : lines.length - 1;
    startIdx = Math.max(0, Math.min(lines.length - maxVisibleLines, anchor - Math.floor(maxVisibleLines * 0.6)));
  }
  const visibleLines = lines.slice(startIdx, startIdx + maxVisibleLines);

  ctx.textBaseline = 'middle';
  for (let i = 0; i < visibleLines.length; i++) {
    const ln = visibleLines[i];
    const ly = codeBody.y + 8 * scale + i * lineH;
    const midY = ly + lineH / 2;

    if (ln.isCurrent) {
      ctx.fillStyle = 'rgba(59, 130, 246, 0.18)';
      ctx.fillRect(codeBody.x, ly, codeBody.w, lineH);
      ctx.fillStyle = '#3B82F6';
      ctx.fillRect(codeBody.x, ly, 3.5 * scale, lineH);
    } else if (ln.isNext) {
      ctx.fillStyle = 'rgba(234, 179, 8, 0.12)';
      ctx.fillRect(codeBody.x, ly, codeBody.w, lineH);
      ctx.fillStyle = '#EAB308';
      ctx.fillRect(codeBody.x, ly, 3.5 * scale, lineH);
    }

    ctx.font = `700 ${Math.round(11 * scale)}px "Inter", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    if (ln.isCurrent) {
      ctx.fillStyle = '#3B82F6';
      ctx.fillText('▶', codeBody.x + 14 * scale, midY);
    } else if (ln.isNext) {
      ctx.fillStyle = '#EAB308';
      ctx.fillText('→', codeBody.x + 14 * scale, midY);
    }

    ctx.font = `500 ${Math.round(12 * scale)}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = pal.textMuted;
    ctx.textAlign = 'right';
    ctx.fillText(String(ln.lineNum), codeBody.x + 48 * scale, midY);

    const tokens = tokenizeCodeLine(ln.text);
    const shouldType = ln.isNew && typeProgress < 1;
    const charLimit = shouldType
      ? Math.max(0, Math.round(ln.text.length * typeProgress))
      : ln.text.length;
    ctx.textAlign = 'left';
    const endX = drawTokenizedLine(
      ctx,
      tokens,
      codeBody.x + 58 * scale,
      midY,
      codeBody.x + codeBody.w - 14 * scale,
      charLimit,
      fontSize
    );
    if (shouldType && showCaret) {
      ctx.fillStyle = '#3B82F6';
      ctx.fillRect(endX + 2 * scale, ly + 5 * scale, 2.5 * scale, lineH - 10 * scale);
    }
  }
  ctx.restore();

  const varsBody = drawCardShell(
    ctx,
    varsRect,
    isEs ? 'Variables y valores' : 'Variables & values',
    String(snapshot.variables.length),
    pal,
    scale
  );
  ctx.save();
  ctx.beginPath();
  ctx.rect(varsBody.x, varsBody.y, varsBody.w, varsBody.h);
  ctx.clip();

  const outH = snapshot.stdout ? Math.round((isVert ? 68 : 96) * scale) : 0;
  const listH = Math.max(40, varsBody.h - outH);
  const cols = isVert ? 2 : 1;
  const vPad = Math.round(10 * scale);
  const vGap = Math.round(8 * scale);
  const itemW = (varsBody.w - vPad * 2 - vGap * (cols - 1)) / cols;
  const itemH = Math.round(38 * scale);
  const maxRows = Math.max(1, Math.floor((listH - vPad) / (itemH + vGap)));
  const visibleVars = snapshot.variables.slice(0, maxRows * cols);

  for (let i = 0; i < visibleVars.length; i++) {
    const v = visibleVars[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const vx = varsBody.x + vPad + col * (itemW + vGap);
    const vy = varsBody.y + vPad + row * (itemH + vGap);

    ctx.beginPath();
    ctx.roundRect(vx, vy, itemW, itemH, 6 * scale);
    ctx.fillStyle = v.mutated ? 'rgba(246, 112, 112, 0.12)' : pal.bgStage;
    ctx.fill();
    ctx.lineWidth = Math.max(1, scale);
    ctx.strokeStyle = v.mutated ? '#F67070' : pal.borderSubtle;
    ctx.stroke();

    const midY = vy + itemH / 2;
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(14 * scale)}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = v.mutated ? '#F67070' : '#3B82F6';
    ctx.textAlign = 'left';
    ctx.fillText(fitTextEllipsis(ctx, v.name, itemW * 0.42), vx + 10 * scale, midY);

    ctx.font = `600 ${Math.round(13.5 * scale)}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = pal.textPrimary;
    ctx.textAlign = 'right';
    const valStr = v.oldValue ? `${v.oldValue} → ${v.value}` : v.value;
    ctx.fillText(fitTextEllipsis(ctx, valStr, itemW * 0.56), vx + itemW - 10 * scale, midY);
  }

  if (snapshot.stdout && outH > 0) {
    const oy = varsBody.y + listH;
    ctx.fillStyle = pal.bgStage;
    ctx.fillRect(varsBody.x, oy, varsBody.w, outH);
    ctx.fillStyle = pal.borderSubtle;
    ctx.fillRect(varsBody.x, oy, varsBody.w, 1);
    ctx.font = `600 ${Math.round(12.5 * scale)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = '#22C55E';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    snapshot.stdout
      .trimEnd()
      .split('\n')
      .slice(-2)
      .forEach((ol, k) => {
        ctx.fillText(
          fitTextEllipsis(ctx, ol, varsBody.w - 24 * scale),
          varsBody.x + 12 * scale,
          oy + (14 + k * 20) * scale
        );
      });
  }

  ctx.restore();
  ctx.restore();
}

function encodeGifInWorker(
  frames: ArrayBuffer[],
  width: number,
  height: number,
  delayCs: number
): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/gifExport.worker.ts', import.meta.url), {
      type: 'module',
    });
    const cleanup = () => {
      try {
        worker.terminate();
      } catch {
        // ignore
      }
    };
    worker.onmessage = ({ data }: MessageEvent<GifEncodeResponse>) => {
      cleanup();
      resolve(data.gifBuffer);
    };
    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || 'GIF worker error'));
    };
    const req: GifEncodeRequest = { width, height, delayCs, frames };
    worker.postMessage(req, frames);
  });
}

export interface StudioExportRunOptions {
  stageEl: HTMLElement | null;
  trace: TracePayload;
  locale: Locale;
  theme: ThemeMode;
  title: string;
  currentStepIndex: number;
  setStepIndex: (idx: number) => void;
  style?: ExportStyle;
  orientation: ExportOrientation;
  speed: ExportSpeed;
  dynamicZoom: boolean;
  typewriter: boolean;
  onProgress?: (pct: number) => void;
  filename?: string;
}

export async function exportStudioPresentationHtml(
  options: StudioExportRunOptions
): Promise<boolean> {
  const {
    stageEl,
    trace,
    locale,
    theme,
    title,
    currentStepIndex,
    setStepIndex,
    style = 'manim',
    orientation,
    speed,
    dynamicZoom,
    typewriter,
    onProgress,
    filename = 'visualmania-presentation.html',
  } = options;
  if (!stageEl || trace.steps.length === 0) return false;

  const indices = sampleStepIndices(trace.steps.length, 200);
  const slides: PresentationSlide[] = [];
  const seenLines = new Set<number>();
  let aborted = false;

  try {
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      if (trace.zram && !trace.zram.isStepHot(idx)) {
        await trace.zram.ensureStepHot(idx);
      }
      setStepIndex(idx);
      await flushDomInBackground(stageEl);

      const snap = collectStepExportData(trace, idx, locale, seenLines);
      for (const ln of snap.codeLines) seenLines.add(ln.lineNum);
      const { svg, width, height } = buildStandaloneSvg(stageEl);

      slides.push({
        ...snap,
        svgMarkup: svg,
        svgWidth: width,
        svgHeight: height,
      });
      onProgress?.(Math.round(((i + 1) / indices.length) * 100));
    }
  } catch (err) {
    aborted = true;
    throw err;
  } finally {
    if (!aborted) {
      try {
        setStepIndex(currentStepIndex);
      } catch {
        // ignore
      }
    }
  }

  const html = buildInteractivePresentationHtml({
    slides,
    title,
    locale,
    theme,
    style,
    orientation,
    speed,
    dynamicZoom,
    typewriter,
  });
  triggerDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), filename);
  return true;
}

export async function exportActiveVisualizerGif(
  options: StudioExportRunOptions
): Promise<boolean> {
  const {
    stageEl,
    trace,
    locale,
    currentStepIndex,
    setStepIndex,
    style = 'manim',
    orientation,
    speed,
    dynamicZoom,
    typewriter,
    onProgress,
    filename = 'visualmania-trace.gif',
  } = options;
  if (!stageEl || trace.steps.length === 0) return false;

  const width = orientation === 'vertical' ? 720 : 1280;
  const height = orientation === 'vertical' ? 1280 : 720;
  const indices = sampleStepIndices(trace.steps.length, 32);
  const subFramesPerStep = typewriter || dynamicZoom ? 3 : 1;
  const stepMs = Math.round(950 / speed);
  const delayCs = Math.max(8, Math.round(stepMs / subFramesPerStep / 10));

  const rgbaFrames: ArrayBuffer[] = [];
  const offCanvas = document.createElement('canvas');
  offCanvas.width = width;
  offCanvas.height = height;
  const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });
  if (!offCtx) return false;

  let prevCam: SmartCameraTarget = { cx: 0.5, cy: 0.5, zoom: 1 };
  let prevViz: RasterizedViz | null = null;
  const seenLines = new Set<number>();
  let aborted = false;

  try {
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      if (trace.zram && !trace.zram.isStepHot(idx)) {
        await trace.zram.ensureStepHot(idx);
      }
      setStepIndex(idx);
      await flushDomInBackground(stageEl);

      const snap = collectStepExportData(trace, idx, locale, seenLines);
      for (const ln of snap.codeLines) seenLines.add(ln.lineNum);
      const targetCam: SmartCameraTarget = dynamicZoom
        ? snap.camera
        : { cx: 0.5, cy: 0.5, zoom: 1 };
      const viz = await rasterizeStageImage(stageEl, style, prevViz);

      for (let sf = 0; sf < subFramesPerStep; sf++) {
        const tFrac = subFramesPerStep === 1 ? 1 : (sf + 1) / subFramesPerStep;
        const cam = lerpCamera(prevCam, targetCam, tFrac);
        const typeProg = typewriter ? Math.min(1, tFrac) : 1;
        if (style === 'manim') {
          drawManimFrame({
            ctx: offCtx,
            width,
            height,
            orientation,
            snapshot: snap,
            viz,
            prevViz,
            camera: cam,
            fadeAlpha: Math.min(1, tFrac * 1.4),
            typeProgress: typeProg,
            showCaret: sf < subFramesPerStep - 1,
          });
        } else {
          drawStudioFrame({
            ctx: offCtx,
            width,
            height,
            orientation,
            locale,
            snapshot: snap,
            viz,
            camera: cam,
            typeProgress: typeProg,
            showCaret: sf < subFramesPerStep - 1,
          });
        }
        const pixels = offCtx.getImageData(0, 0, width, height).data;
        rgbaFrames.push(pixels.buffer.slice(0));
      }

      if (prevViz && prevViz !== viz) prevViz.cleanup();
      prevViz = viz;
      prevCam = targetCam;
      onProgress?.(Math.round(((i + 1) / indices.length) * 85));
    }
  } catch (err) {
    aborted = true;
    throw err;
  } finally {
    prevViz?.cleanup();
    if (!aborted) {
      try {
        setStepIndex(currentStepIndex);
      } catch {
        // ignore
      }
    }
  }

  const gifBuffer = await encodeGifInWorker(rgbaFrames, width, height, delayCs);
  onProgress?.(100);
  triggerDownload(new Blob([gifBuffer], { type: 'image/gif' }), filename);
  return true;
}

function yieldUnthrottled(): Promise<void> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => resolve();
    ch.port2.postMessage(null);
  });
}

function waitAnimationFrameOrHidden(): Promise<void> {
  if (typeof document !== 'undefined' && document.hidden) {
    return yieldUnthrottled();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    let rafId = 0;
    const done = () => {
      if (settled) return;
      settled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVis);
      }
      resolve();
    };
    const onVis = () => {
      if (document.hidden) done();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVis);
    }
    rafId = requestAnimationFrame(done);
  });
}

async function flushDomInBackground(stageEl?: HTMLElement | null): Promise<void> {
  await yieldUnthrottled();
  flushStageCanvases(stageEl);
  if (typeof document !== 'undefined' && document.hidden) {
    await yieldUnthrottled();
    flushStageCanvases(stageEl);
    return;
  }
  await waitAnimationFrameOrHidden();
  flushStageCanvases(stageEl);
  await yieldUnthrottled();
}

interface PickedWebCodecsConfig {
  codec: string;
  codecId: 'V_VP9' | 'V_VP8';
  hardwareAcceleration: VideoEncoderConfig['hardwareAcceleration'];
}

async function pickWebCodecsConfig(
  width: number,
  height: number
): Promise<PickedWebCodecsConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  const candidates: PickedWebCodecsConfig[] = [
    { codec: 'vp09.00.41.08', codecId: 'V_VP9', hardwareAcceleration: 'no-preference' },
    { codec: 'vp8', codecId: 'V_VP8', hardwareAcceleration: 'no-preference' },
    { codec: 'vp09.00.41.08', codecId: 'V_VP9', hardwareAcceleration: 'prefer-software' },
    { codec: 'vp8', codecId: 'V_VP8', hardwareAcceleration: 'prefer-software' },
  ];
  for (const cand of candidates) {
    try {
      const sup = await VideoEncoder.isConfigSupported({
        codec: cand.codec,
        width,
        height,
        bitrate: 4_500_000,
        framerate: 30,
        hardwareAcceleration: cand.hardwareAcceleration,
        latencyMode: 'realtime',
      });
      if (sup.supported) return cand;
    } catch {
      // try next codec
    }
  }
  return null;
}

export async function exportActiveVisualizerWebm(
  options: StudioExportRunOptions
): Promise<boolean> {
  const {
    stageEl,
    trace,
    locale,
    currentStepIndex,
    setStepIndex,
    style = 'manim',
    orientation,
    speed,
    dynamicZoom,
    typewriter,
    onProgress,
    filename = 'visualmania-trace.webm',
  } = options;
  if (!stageEl || trace.steps.length === 0) return false;

  const width = orientation === 'vertical' ? 1080 : 1920;
  const height = orientation === 'vertical' ? 1920 : 1080;
  const indices = sampleStepIndices(trace.steps.length, 240);

  const offCanvas = document.createElement('canvas');
  offCanvas.width = width;
  offCanvas.height = height;
  const offCtx = offCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!offCtx) return false;

  const runWithLock = async <T>(fn: () => Promise<T>): Promise<T> => {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (locks && typeof locks.request === 'function') {
      return locks.request('visualmania-bg-export', fn);
    }
    return fn();
  };

  return runWithLock(async () => {

  const FPS = 30;
  const FRAME_US = 33_333;
  const totalStepFrames = Math.max(8, Math.round((760 / speed) / (1000 / FPS)));
  const animSubFrames = Math.min(totalStepFrames - 2, 9);
  const animFrameMs = Math.round(1000 / FPS);
  const holdMs = Math.max(120, (totalStepFrames - animSubFrames) * animFrameMs);

  const renderFrame = (
    snap: StepExportSnapshot,
    viz: RasterizedViz,
    prevViz: RasterizedViz | null,
    cam: SmartCameraTarget,
    fadeAlpha: number,
    typeProg: number,
    showCaret: boolean
  ) => {
    if (style === 'manim') {
      drawManimFrame({
        ctx: offCtx,
        width,
        height,
        orientation,
        snapshot: snap,
        viz,
        prevViz,
        camera: cam,
        fadeAlpha,
        typeProgress: typeProg,
        showCaret,
      });
    } else {
      drawStudioFrame({
        ctx: offCtx,
        width,
        height,
        orientation,
        locale,
        snapshot: snap,
        viz,
        camera: cam,
        typeProgress: typeProg,
        showCaret,
      });
    }
  };

  // Fast Path: GPU-accelerated WebCodecs VideoEncoder (0 setTimeout waits, ~20-40x faster!)
  const wcConfig = await pickWebCodecsConfig(width, height);
  if (wcConfig) {
    const encodedChunks: MuxedVideoChunk[] = [];
    let encoderErr: Error | null = null;
    const encoder = new VideoEncoder({
      output: (chunk) => {
        const buf = new Uint8Array(chunk.byteLength);
        chunk.copyTo(buf);
        encodedChunks.push({
          data: buf,
          timestampMs: chunk.timestamp / 1000,
          isKey: chunk.type === 'key',
        });
      },
      error: (err) => {
        encoderErr = err instanceof Error ? err : new Error(String(err));
      },
    });

    encoder.configure({
      codec: wcConfig.codec,
      width,
      height,
      bitrate: 4_500_000,
      framerate: FPS,
      hardwareAcceleration: wcConfig.hardwareAcceleration,
      latencyMode: 'realtime',
    });

    let prevCam: SmartCameraTarget = { cx: 0.5, cy: 0.5, zoom: 1 };
    let prevViz: RasterizedViz | null = null;
    const seenLines = new Set<number>();
    let timestampUs = 0;
    let frameCounter = 0;
    let aborted = false;

    const pushVideoFrame = async (sourceFrame: VideoFrame, forceKey = false) => {
      if (encoderErr) throw encoderErr;
      while (encoder.encodeQueueSize > 6) {
        await yieldUnthrottled();
      }
      const vf = new VideoFrame(sourceFrame, { timestamp: timestampUs, duration: FRAME_US });
      try {
        encoder.encode(vf, { keyFrame: forceKey || frameCounter % 30 === 0 });
      } finally {
        vf.close();
      }
      timestampUs += FRAME_US;
      frameCounter++;
    };

    const pushCanvasFrame = async (forceKey = false) => {
      const base = new VideoFrame(offCanvas, { timestamp: timestampUs, duration: FRAME_US });
      try {
        await pushVideoFrame(base, forceKey);
      } finally {
        base.close();
      }
    };

    try {
      for (let i = 0; i < indices.length; i++) {
        const idx = indices[i];
        if (trace.zram && !trace.zram.isStepHot(idx)) {
          await trace.zram.ensureStepHot(idx);
        }
        setStepIndex(idx);
        await flushDomInBackground(stageEl);

        const snap = collectStepExportData(trace, idx, locale, seenLines);
        const hasNewLine = snap.codeLines.some((l) => l.isNew);
        for (const ln of snap.codeLines) seenLines.add(ln.lineNum);
        const targetCam: SmartCameraTarget = dynamicZoom
          ? snap.camera
          : { cx: 0.5, cy: 0.5, zoom: 1 };
        const viz = await rasterizeStageImage(stageEl, style, prevViz);

        const camMoved =
          Math.abs(prevCam.cx - targetCam.cx) > 0.004 ||
          Math.abs(prevCam.cy - targetCam.cy) > 0.004 ||
          Math.abs(prevCam.zoom - targetCam.zoom) > 0.01;
        const subCount = hasNewLine || camMoved ? animSubFrames : 2;

        for (let sf = 1; sf <= subCount; sf++) {
          const tFrac = sf / subCount;
          const cam = lerpCamera(prevCam, targetCam, tFrac);
          const typeProg = typewriter && hasNewLine ? Math.min(1, tFrac * 2.1) : 1;
          const fadeAlpha = easeInOutCubic(Math.min(1, tFrac * 2.2));
          renderFrame(snap, viz, camMoved ? null : prevViz, cam, fadeAlpha, typeProg, hasNewLine && sf < subCount);
          await pushCanvasFrame(i === 0 && sf === 1);
        }

        // Emit constant-frame-rate (30fps) hold frames via zero-copy GPU VideoFrame reuse
        const holdFrames = Math.max(2, totalStepFrames - subCount);
        renderFrame(snap, viz, null, targetCam, 1, 1, false);
        const holdBase = new VideoFrame(offCanvas, { timestamp: timestampUs, duration: FRAME_US });
        try {
          for (let hf = 0; hf < holdFrames; hf++) {
            await pushVideoFrame(holdBase, false);
          }
        } finally {
          holdBase.close();
        }

        if (prevViz && prevViz !== viz) prevViz.cleanup();
        prevViz = viz;
        prevCam = targetCam;
        onProgress?.(Math.round(((i + 1) / indices.length) * 95));
      }

      await encoder.flush();
      if (encoderErr) throw encoderErr;
    } catch (err) {
      aborted = true;
      throw err;
    } finally {
      prevViz?.cleanup();
      try {
        encoder.close();
      } catch {
        // ignore
      }
      if (!aborted) {
        try {
          setStepIndex(currentStepIndex);
        } catch {
          // ignore
        }
      }
    }

    const blob = muxWebmVideo({
      width,
      height,
      codecId: wcConfig.codecId,
      durationMs: Math.max(100, timestampUs / 1000),
      chunks: encodedChunks,
    });
    onProgress?.(100);
    triggerDownload(blob, filename);
    return true;
  }

  // Fallback: MediaRecorder for browsers without WebCodecs
  if (typeof MediaRecorder === 'undefined' || typeof offCanvas.captureStream !== 'function') {
    return false;
  }
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : MediaRecorder.isTypeSupported('video/webm')
    ? 'video/webm'
    : '';
  if (!mimeType) return false;

  const stream = offCanvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  recorder.start();
  let prevCam: SmartCameraTarget = { cx: 0.5, cy: 0.5, zoom: 1 };
  let prevViz: RasterizedViz | null = null;
  const seenLines = new Set<number>();
  let aborted = false;

  try {
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      if (trace.zram && !trace.zram.isStepHot(idx)) {
        await trace.zram.ensureStepHot(idx);
      }
      setStepIndex(idx);
      await flushDomInBackground(stageEl);

      const snap = collectStepExportData(trace, idx, locale, seenLines);
      const hasNewLine = snap.codeLines.some((l) => l.isNew);
      for (const ln of snap.codeLines) seenLines.add(ln.lineNum);
      const targetCam: SmartCameraTarget = dynamicZoom
        ? snap.camera
        : { cx: 0.5, cy: 0.5, zoom: 1 };
      const viz = await rasterizeStageImage(stageEl, style, prevViz);

      for (let sf = 1; sf <= animSubFrames; sf++) {
        const tFrac = sf / animSubFrames;
        const cam = lerpCamera(prevCam, targetCam, tFrac);
        const typeProg = typewriter && hasNewLine ? Math.min(1, tFrac) : 1;
        const fadeAlpha = easeInOutCubic(Math.min(1, tFrac * 1.8));
        renderFrame(snap, viz, prevViz, cam, fadeAlpha, typeProg, hasNewLine && sf < animSubFrames);
        await new Promise<void>((resolve) => setTimeout(resolve, animFrameMs));
      }

      renderFrame(snap, viz, null, targetCam, 1, 1, false);
      await new Promise<void>((resolve) => setTimeout(resolve, holdMs));

      if (prevViz && prevViz !== viz) prevViz.cleanup();
      prevViz = viz;
      prevCam = targetCam;
      onProgress?.(Math.round(((i + 1) / indices.length) * 100));
    }
  } catch (err) {
    aborted = true;
    throw err;
  } finally {
    prevViz?.cleanup();
    recorder.stop();
    await stopped;
    stream.getTracks().forEach((tr) => tr.stop());
    if (!aborted) {
      try {
        setStepIndex(currentStepIndex);
      } catch {
        // ignore
      }
    }
  }

  triggerDownload(new Blob(chunks, { type: mimeType }), filename);
  return true;
  });
}
