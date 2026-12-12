import type { Locale, ThemeMode, TracePayload } from '../types/trace';
import type { GifWorkerMessage, GifWorkerReply } from '../workers/gifExport.worker';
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
  buildStableRecursionTreeSvg,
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

export function flushStageCanvases(stageEl: HTMLElement | null | undefined): void {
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

export function buildStandaloneSvg(stageEl: HTMLElement): { svg: string; width: number; height: number } {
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

function parseSvgViewBox(
  svgStr: string,
  fallbackW: number,
  fallbackH: number
): { vbX: number; vbY: number; vbW: number; vbH: number } {
  const m = svgStr.match(
    /viewBox=["']\s*([\d.-]+)\s+([\d.-]+)\s+([\d.]+)\s+([\d.]+)\s*["']/i
  );
  if (m) {
    const vbX = parseFloat(m[1]);
    const vbY = parseFloat(m[2]);
    const vbW = parseFloat(m[3]);
    const vbH = parseFloat(m[4]);
    if (Number.isFinite(vbX) && Number.isFinite(vbY) && vbW > 0 && vbH > 0) {
      return { vbX, vbY, vbW, vbH };
    }
  }
  return { vbX: 0, vbY: 0, vbW: Math.max(1, fallbackW), vbH: Math.max(1, fallbackH) };
}

export function getActiveRecursionFn(stageEl: HTMLElement, trace: TracePayload): string | null {
  const recView = trace.detectedViews.find((v) => v.type === 'recursion_tree');
  if (!recView?.primaryVars[0]) return null;
  if (stageEl.querySelector('[data-viz-type="recursion_tree"]')) {
    return recView.primaryVars[0];
  }
  return null;
}

interface CroppedSvgResult {
  svg: string;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  rasterW: number;
  rasterH: number;
}

function cropSvgForCamera(params: {
  svg: string;
  origW: number;
  origH: number;
  vizBox: BoxRect;
  cams: SmartCameraTarget[];
  scale: number;
}): CroppedSvgResult {
  const { svg, origW, origH, vizBox, cams, scale } = params;
  const { vbX, vbY, vbW, vbH } = parseSvgViewBox(svg, origW, origH);
  const fitPad = 24 * scale;
  const availW = Math.max(40, vizBox.w - fitPad * 2);
  const availH = Math.max(40, vizBox.h - fitPad * 2);
  const baseScale = Math.min(availW / Math.max(1, origW), availH / Math.max(1, origH));

  let uMinX = 1;
  let uMaxX = 0;
  let uMinY = 1;
  let uMaxY = 0;
  let maxZoom = 1;

  const activeCams = cams.length > 0 ? cams : [{ cx: 0.5, cy: 0.5, zoom: 1 }];
  for (const c of activeCams) {
    const z = Math.max(1, c.zoom);
    if (z > maxZoom) maxZoom = z;
    const fullDrawW = Math.max(1, origW * baseScale * z);
    const fullDrawH = Math.max(1, origH * baseScale * z);
    const halfVisX = (vizBox.w / 2) / fullDrawW;
    const halfVisY = (vizBox.h / 2) / fullDrawH;
    uMinX = Math.min(uMinX, c.cx - halfVisX);
    uMaxX = Math.max(uMaxX, c.cx + halfVisX);
    uMinY = Math.min(uMinY, c.cy - halfVisY);
    uMaxY = Math.max(uMaxY, c.cy + halfVisY);
  }

  const padFrac = 0.025;
  let cropX = Math.max(0, uMinX - padFrac);
  let cropY = Math.max(0, uMinY - padFrac);
  let right = Math.min(1, uMaxX + padFrac);
  let bottom = Math.min(1, uMaxY + padFrac);

  if (right - cropX < 0.05) {
    const mid = (cropX + right) / 2;
    cropX = Math.max(0, Math.min(0.95, mid - 0.025));
    right = Math.min(1, cropX + 0.05);
  }
  if (bottom - cropY < 0.05) {
    const mid = (cropY + bottom) / 2;
    cropY = Math.max(0, Math.min(0.95, mid - 0.025));
    bottom = Math.min(1, cropY + 0.05);
  }

  const cropW = Math.max(0.05, right - cropX);
  const cropH = Math.max(0.05, bottom - cropY);

  const newVbX = vbX + cropX * vbW;
  const newVbY = vbY + cropY * vbH;
  const newVbW = cropW * vbW;
  const newVbH = cropH * vbH;

  // Compute crisp vector rasterization resolution (1.5x supersampling, capped at 2400px)
  const neededW = cropW * origW * baseScale * maxZoom * 1.5;
  const neededH = cropH * origH * baseScale * maxZoom * 1.5;
  const aspect = newVbW / Math.max(1, newVbH);
  let rasterW = Math.max(320, Math.round(neededW));
  let rasterH = Math.max(320, Math.round(neededH));
  if (rasterW / rasterH > aspect) {
    rasterW = Math.max(64, Math.round(rasterH * aspect));
  } else {
    rasterH = Math.max(64, Math.round(rasterW / aspect));
  }
  const maxSide = 2400;
  if (Math.max(rasterW, rasterH) > maxSide) {
    const down = maxSide / Math.max(rasterW, rasterH);
    rasterW = Math.max(64, Math.round(rasterW * down));
    rasterH = Math.max(64, Math.round(rasterH * down));
  }

  // Ensure any 100% background rect spans the full original viewBox so cropping never clips bg
  let outSvg = svg.replace(
    /<rect\b([^>]*)\bwidth=["']100%["']([^>]*)\bheight=["']100%["']([^>]*)\/>/i,
    '<rect$1x="' + vbX + '" y="' + vbY + '" width="' + vbW + '" height="' + vbH + '"$2$3/>'
  );

  outSvg = outSvg.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const cleaned = attrs
      .replace(/\sviewBox=["'][^"']*["']/gi, '')
      .replace(/\swidth=["'][^"']*["']/gi, '')
      .replace(/\sheight=["'][^"']*["']/gi, '');
    return (
      '<svg' +
      cleaned +
      ' viewBox="' +
      newVbX.toFixed(2) +
      ' ' +
      newVbY.toFixed(2) +
      ' ' +
      newVbW.toFixed(2) +
      ' ' +
      newVbH.toFixed(2) +
      '" width="' +
      rasterW +
      '" height="' +
      rasterH +
      '">'
    );
  });

  return { svg: outSvg, cropX, cropY, cropW, cropH, rasterW, rasterH };
}

interface RasterizedViz {
  svgKey: string;
  image: CanvasImageSource;
  width: number;
  height: number;
  fullWidth: number;
  fullHeight: number;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  cleanup: () => void;
}

async function rasterizeStageImage(params: {
  stageEl: HTMLElement;
  trace: TracePayload;
  stepIndex: number;
  locale: Locale;
  style: ExportStyle;
  theme: ThemeMode;
  vizBox: BoxRect;
  cams: SmartCameraTarget[];
  scale: number;
  prevViz?: RasterizedViz | null;
}): Promise<RasterizedViz> {
  const { stageEl, trace, stepIndex, locale, style, theme, vizBox, cams, scale, prevViz } = params;

  const activeRecFn = getActiveRecursionFn(stageEl, trace);
  const stableRec = activeRecFn
    ? buildStableRecursionTreeSvg(trace, stepIndex, activeRecFn, locale, style, theme)
    : null;

  const base = stableRec ?? buildStandaloneSvg(stageEl);
  const styledSvg =
    stableRec || style !== 'manim' ? base.svg : restyleSvgForManim(base.svg, theme);

  const cropped = cropSvgForCamera({
    svg: styledSvg,
    origW: base.width,
    origH: base.height,
    vizBox,
    cams,
    scale,
  });

  const svgKey =
    styledSvg +
    '|' +
    cropped.cropX.toFixed(3) +
    ',' +
    cropped.cropY.toFixed(3) +
    ',' +
    cropped.cropW.toFixed(3) +
    ',' +
    cropped.cropH.toFixed(3);

  if (prevViz && prevViz.svgKey === svgKey) {
    return prevViz;
  }

  const blob = new Blob([cropped.svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('SVG rasterization failed'));
      img.src = url;
    });
    if (typeof img.decode === 'function') {
      try {
        await img.decode();
      } catch {
        // ignore if already decoded
      }
    }
    const natW = img.naturalWidth || cropped.rasterW;
    const natH = img.naturalHeight || cropped.rasterH;

    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(img);
        URL.revokeObjectURL(url);
        return {
          svgKey,
          image: bitmap,
          width: bitmap.width || natW,
          height: bitmap.height || natH,
          fullWidth: base.width,
          fullHeight: base.height,
          cropX: cropped.cropX,
          cropY: cropped.cropY,
          cropW: cropped.cropW,
          cropH: cropped.cropH,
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
      svgKey,
      image: img,
      width: natW,
      height: natH,
      fullWidth: base.width,
      fullHeight: base.height,
      cropX: cropped.cropX,
      cropY: cropped.cropY,
      cropW: cropped.cropW,
      cropH: cropped.cropH,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    const liveCanvas = findPrimaryCanvas(stageEl);
    if (liveCanvas) {
      return {
        svgKey,
        image: liveCanvas,
        width: liveCanvas.width,
        height: liveCanvas.height,
        fullWidth: liveCanvas.width,
        fullHeight: liveCanvas.height,
        cropX: 0,
        cropY: 0,
        cropW: 1,
        cropH: 1,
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

interface ManimZones {
  scale: number;
  watermarkY: number;
  narrationY: number;
  varsRect: BoxRect;
  vizRect: BoxRect;
  codeRect: BoxRect;
}

function computeManimZones(
  width: number,
  height: number,
  orientation: ExportOrientation
): ManimZones {
  const isVert = orientation === 'vertical';
  const scale = isVert ? width / 1080 : width / 1920;

  if (isVert) {
    // Respect TikTok / Instagram Reels / YouTube Shorts 9:16 safe zones:
    // Top ~180px reserved for platform tabs, bottom ~350px reserved for captions/HUD.
    const padX = Math.round(56 * scale);
    const watermarkY = Math.round(136 * scale);
    const narrationY = Math.round(190 * scale);
    const contentTop = Math.round(230 * scale);
    const contentBottom = height - Math.round(350 * scale);
    const contentH = Math.max(320, contentBottom - contentTop);
    const contentW = width - padX * 2;

    const varsH = Math.round(contentH * 0.17);
    const codeH = Math.round(contentH * 0.27);
    const vizH = contentH - varsH - codeH;

    return {
      scale,
      watermarkY,
      narrationY,
      varsRect: { x: padX, y: contentTop, w: contentW, h: varsH },
      codeRect: { x: padX, y: contentTop + varsH, w: contentW, h: codeH },
      vizRect: {
        x: Math.round(32 * scale),
        y: contentTop + varsH + codeH,
        w: width - Math.round(64 * scale),
        h: vizH,
      },
    };
  }

  const padX = Math.round(54 * scale);
  const narrationY = Math.round(42 * scale);
  const wmH = Math.round(50 * scale);
  const watermarkY = height - wmH / 2 - 6 * scale;
  const contentTop = narrationY + Math.round(34 * scale);
  const contentBottom = height - wmH - Math.round(14 * scale);
  const contentH = Math.max(200, contentBottom - contentTop);
  const contentW = width - padX * 2;

  const codeW = Math.round(contentW * 0.3);
  const varsW = Math.round(contentW * 0.25);
  const vizW = contentW - codeW - varsW;

  return {
    scale,
    watermarkY,
    narrationY,
    codeRect: { x: padX, y: contentTop, w: codeW, h: contentH },
    vizRect: { x: padX + codeW, y: contentTop, w: vizW, h: contentH },
    varsRect: { x: padX + codeW + vizW, y: contentTop, w: varsW, h: contentH },
  };
}

interface StudioZones {
  scale: number;
  topOffset: number;
  topH: number;
  codeRect: BoxRect;
  vizRect: BoxRect;
  varsRect: BoxRect;
}

function computeStudioZones(
  width: number,
  height: number,
  orientation: ExportOrientation
): StudioZones {
  const isVert = orientation === 'vertical';
  const scale = isVert ? width / 1080 : width / 1920;
  const topOffset = isVert ? Math.round(140 * scale) : 0;
  const bottomSafe = isVert ? Math.round(330 * scale) : 0;
  const topH = Math.round((isVert ? 92 : 58) * scale);
  const pad = Math.round(16 * scale);
  const gap = Math.round(14 * scale);
  const innerX = isVert ? Math.round(32 * scale) : pad;
  const innerY = topOffset + topH + pad;
  const innerW = width - innerX * 2;
  const innerH = Math.max(240, height - topOffset - bottomSafe - topH - pad * 2);

  if (isVert) {
    const varsH = Math.round(innerH * 0.19);
    const codeH = Math.round(innerH * 0.29);
    const vizH = innerH - varsH - codeH - gap * 2;
    return {
      scale,
      topOffset,
      topH,
      varsRect: { x: innerX, y: innerY, w: innerW, h: varsH },
      codeRect: { x: innerX, y: innerY + varsH + gap, w: innerW, h: codeH },
      vizRect: { x: innerX, y: innerY + varsH + gap + codeH + gap, w: innerW, h: vizH },
    };
  }

  const codeW = Math.round(innerW * 0.28);
  const varsW = Math.round(innerW * 0.23);
  const vizW = innerW - codeW - varsW - gap * 2;
  return {
    scale,
    topOffset,
    topH,
    codeRect: { x: innerX, y: innerY, w: codeW, h: innerH },
    vizRect: { x: innerX + codeW + gap, y: innerY, w: vizW, h: innerH },
    varsRect: { x: innerX + codeW + gap + vizW + gap, y: innerY, w: varsW, h: innerH },
  };
}

function getExportVizBox(
  width: number,
  height: number,
  orientation: ExportOrientation,
  style: ExportStyle
): { box: BoxRect; scale: number } {
  if (style === 'manim') {
    const z = computeManimZones(width, height, orientation);
    return { box: z.vizRect, scale: z.scale };
  }
  const z = computeStudioZones(width, height, orientation);
  const hdrH = Math.round(36 * z.scale);
  return {
    box: {
      x: z.vizRect.x,
      y: z.vizRect.y + hdrH,
      w: z.vizRect.w,
      h: Math.max(40, z.vizRect.h - hdrH),
    },
    scale: z.scale,
  };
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
  const baseScale = Math.min(
    availW / Math.max(1, viz.fullWidth),
    availH / Math.max(1, viz.fullHeight)
  );
  const fullDrawW = viz.fullWidth * baseScale * camera.zoom;
  const fullDrawH = viz.fullHeight * baseScale * camera.zoom;
  const fullOriginX = box.x + box.w / 2 - camera.cx * fullDrawW;
  const fullOriginY = box.y + box.h / 2 - camera.cy * fullDrawH;

  const drawX = fullOriginX + viz.cropX * fullDrawW;
  const drawY = fullOriginY + viz.cropY * fullDrawH;
  const drawW = viz.cropW * fullDrawW;
  const drawH = viz.cropH * fullDrawH;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(viz.image, drawX, drawY, drawW, drawH);
  ctx.restore();
}

/**
 * Manim / 3Blue1Brown cinematic renderer with TikTok / Reels / Shorts safe-zone layout in 9:16.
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
  const zones = computeManimZones(width, height, orientation);
  const { scale, varsRect, vizRect, codeRect } = zones;

  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  // Subtle mathematical annotation (narration)
  if (snapshot.narration) {
    ctx.font = '400 ' + Math.round((isVert ? 27 : 24) * scale) + 'px Georgia, "Times New Roman", serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      fitTextEllipsis(ctx, snapshot.narration, width - 112 * scale),
      width / 2,
      zones.narrationY
    );
  }

  // Subtle watermark placed outside platform bottom HUD in 9:16
  ctx.font = '400 ' + Math.round((isVert ? 26 : 28) * scale) + 'px Georgia, "Times New Roman", serif';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VisualMania', width / 2, zones.watermarkY);

  // 1. Visualization directly on #000000 with crossfade + dynamic vector zoom
  ctx.save();
  ctx.beginPath();
  ctx.rect(vizRect.x, vizRect.y, vizRect.w, vizRect.h);
  ctx.clip();
  if (prevViz && fadeAlpha < 0.99) {
    drawVizImageWithCamera(ctx, vizRect, prevViz, camera, scale, Math.max(0, 1 - fadeAlpha));
  }
  drawVizImageWithCamera(ctx, vizRect, viz, camera, scale, fadeAlpha);

  const vig = Math.round(32 * scale);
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

  // 2. Variables & Arrays (Manim serif math + white-bordered boxes)
  ctx.save();
  ctx.beginPath();
  ctx.rect(varsRect.x, varsRect.y, varsRect.w, varsRect.h);
  ctx.clip();

  const arrays = snapshot.variables.filter((v) => v.arrayCells && v.arrayCells.length > 0).slice(0, isVert ? 1 : 2);
  const scalarCap = isVert ? (arrays.length > 0 ? 3 : 6) : 10;
  const scalars = snapshot.variables.filter((v) => !v.arrayCells).slice(0, scalarCap);

  let curY = varsRect.y + Math.round((isVert ? 24 : 60) * scale);

  if (scalars.length > 0) {
    const eqFont = Math.round((isVert ? 33 : 28) * scale);
    ctx.textBaseline = 'middle';
    if (isVert) {
      const perRow = Math.min(3, scalars.length);
      const colW = varsRect.w / perRow;
      scalars.forEach((v, idx) => {
        const row = Math.floor(idx / perRow);
        const col = idx % perRow;
        const cx = varsRect.x + colW * (col + 0.5);
        const cy = curY + row * Math.round(48 * scale);

        const nameTxt = v.name;
        const eqTxt = v.oldValue ? ' = ' + v.oldValue + ' → ' + v.value : ' = ' + v.value;

        ctx.font = 'italic 400 ' + eqFont + 'px Georgia, "Times New Roman", serif';
        const nw = ctx.measureText(nameTxt).width;
        ctx.font = '400 ' + eqFont + 'px Georgia, "Times New Roman", serif';
        const ew = ctx.measureText(eqTxt).width;
        const startX = cx - (nw + ew) / 2;

        ctx.textAlign = 'left';
        ctx.font = 'italic 400 ' + eqFont + 'px Georgia, "Times New Roman", serif';
        ctx.fillStyle = v.mutated ? '#FC6255' : '#58C4DD';
        ctx.fillText(nameTxt, startX, cy);

        ctx.font = '400 ' + eqFont + 'px Georgia, "Times New Roman", serif';
        ctx.fillStyle = v.mutated ? '#FC6255' : '#FFFFFF';
        ctx.fillText(fitTextEllipsis(ctx, eqTxt, colW - nw - 12 * scale), startX + nw, cy);
      });
      curY += Math.ceil(scalars.length / perRow) * Math.round(50 * scale) + Math.round(8 * scale);
    } else {
      scalars.forEach((v) => {
        ctx.textAlign = 'left';
        ctx.font = 'italic 400 ' + eqFont + 'px Georgia, "Times New Roman", serif';
        ctx.fillStyle = v.mutated ? '#FC6255' : '#58C4DD';
        const nameTxt = v.name;
        ctx.fillText(nameTxt, varsRect.x + 12 * scale, curY);
        const nw = ctx.measureText(nameTxt).width;

        ctx.font = '400 ' + eqFont + 'px Georgia, "Times New Roman", serif';
        ctx.fillStyle = v.mutated ? '#FC6255' : '#FFFFFF';
        const eqTxt = v.oldValue ? ' = ' + v.oldValue + ' → ' + v.value : ' = ' + v.value;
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

  for (const arr of arrays) {
    const cells = arr.arrayCells!;
    const maxBoxW = varsRect.w - Math.round(24 * scale);
    const cellW = Math.min(Math.round((isVert ? 72 : 56) * scale), Math.floor(maxBoxW / cells.length));
    const cellH = Math.round(cellW * 0.88);
    const totalBoxW = cellW * cells.length;
    const startX = varsRect.x + (varsRect.w - totalBoxW) / 2;

    ctx.font = 'italic 400 ' + Math.round((isVert ? 24 : 22) * scale) + 'px Georgia, "Times New Roman", serif';
    ctx.fillStyle = arr.mutated ? '#FC6255' : '#A1A1AA';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(arr.name, varsRect.x + varsRect.w / 2, curY);
    curY += Math.round((isVert ? 22 : 22) * scale);

    const mutSet = new Set(arr.mutatedIndices ?? []);
    const boxY = curY;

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
      ctx.font = '400 ' + Math.round(cellH * 0.48) + 'px Georgia, "Times New Roman", serif';
      ctx.fillStyle = isCellMut ? '#FC6255' : '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fitTextEllipsis(ctx, cells[ci], cellW - 8 * scale), cx + cellW / 2, boxY + cellH / 2);

      ctx.font = '400 ' + Math.round((isVert ? 16 : 14) * scale) + 'px "Inter", system-ui, sans-serif';
      ctx.fillStyle = isCellMut ? '#FC6255' : '#71717A';
      ctx.fillText(String(ci), cx + cellW / 2, boxY + cellH + Math.round(15 * scale));
    }

    curY = boxY + cellH + Math.round((isVert ? 36 : 38) * scale);
  }

  if (snapshot.stdout.trim()) {
    const outLines = snapshot.stdout.trim().split('\n').slice(isVert ? -1 : -2);
    ctx.font = '400 ' + Math.round((isVert ? 30 : 26) * scale) + 'px Georgia, "Times New Roman", serif';
    ctx.fillStyle = '#83C167';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    outLines.forEach((ol, idx) => {
      ctx.fillText(
        fitTextEllipsis(ctx, ol, varsRect.w - 16 * scale),
        varsRect.x + varsRect.w / 2,
        Math.min(varsRect.y + varsRect.h - 18 * scale, curY + idx * Math.round(36 * scale))
      );
    });
  }
  ctx.restore();

  // 3. Floating Syntax-Highlighted Dedented Code Spotlight
  ctx.save();
  ctx.beginPath();
  ctx.rect(codeRect.x, codeRect.y, codeRect.w, codeRect.h);
  ctx.clip();

  const fontSize = Math.round((isVert ? 28 : 21) * scale);
  const lineH = Math.round((isVert ? 46 : 36) * scale);
  const maxVisible = Math.max(1, Math.floor((codeRect.h - 16 * scale) / lineH));
  const lines = snapshot.codeLines;
  const curIdx = lines.findIndex((l) => l.isCurrent);
  let startIdx = 0;
  if (lines.length > maxVisible) {
    const anchor = curIdx >= 0 ? curIdx : lines.length - 1;
    startIdx = Math.max(0, Math.min(lines.length - maxVisible, anchor - Math.floor(maxVisible * 0.55)));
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
      ctx.fillStyle = 'rgba(88, 196, 221, 0.14)';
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

    if (ln.isCurrent) {
      ctx.font = '700 ' + Math.round(fontSize * 0.85) + 'px "Inter", system-ui, sans-serif';
      ctx.fillStyle = '#58C4DD';
      ctx.fillText('▸', codeRect.x + 12 * scale, midY);
    }

    const tokens = tokenizeCodeLine(ln.text);
    const shouldType = ln.isNew && typeProgress < 1;
    const charLimit = shouldType
      ? Math.max(0, Math.round(ln.text.length * typeProgress))
      : ln.text.length;
    const textX = codeRect.x + 42 * scale;
    const endX = drawTokenizedLine(
      ctx,
      tokens,
      textX,
      midY,
      codeRect.x + codeRect.w - 14 * scale,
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

  ctx.font = '600 ' + Math.round(13 * scale) + 'px "Inter", system-ui, sans-serif';
  ctx.fillStyle = pal.textPrimary;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, rect.x + 14 * scale, rect.y + hdrH / 2);

  if (subtitle) {
    ctx.font = '500 ' + Math.round(11.5 * scale) + 'px "Inter", system-ui, sans-serif';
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
  const zones = computeStudioZones(width, height, orientation);
  const { scale, topOffset, topH, codeRect, vizRect, varsRect } = zones;
  const isEs = locale === 'es';

  ctx.save();
  ctx.fillStyle = pal.bgCanvas;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = pal.bgElevated;
  ctx.fillRect(0, topOffset, width, topH);
  ctx.fillStyle = pal.borderSubtle;
  ctx.fillRect(0, topOffset + topH - 1, width, 1);

  const brandY = topOffset + Math.round((isVert ? 30 : 29) * scale);
  const brandX = isVert ? Math.round(32 * scale) : Math.round(20 * scale);
  ctx.font = '700 ' + Math.round(22 * scale) + 'px "Inter", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#3B82F6';
  ctx.fillText('Visual', brandX, brandY);
  const visualW = ctx.measureText('Visual').width;
  ctx.fillStyle = '#F67070';
  ctx.fillText('Mania', brandX + visualW, brandY);

  const stepLabel = (isEs ? 'Paso ' : 'Step ') + (snapshot.stepIndex + 1) + ' / ' + snapshot.totalSteps;
  ctx.font = '600 ' + Math.round(13.5 * scale) + 'px "Inter", system-ui, sans-serif';
  const pillW = ctx.measureText(stepLabel).width + 24 * scale;
  const pillH = 28 * scale;
  const pillX = width - brandX - pillW;
  const pillY = brandY - pillH / 2;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 6 * scale);
  ctx.fillStyle = pal.bgControl;
  ctx.fill();
  ctx.fillStyle = pal.textPrimary;
  ctx.textAlign = 'center';
  ctx.fillText(stepLabel, pillX + pillW / 2, brandY);

  ctx.font = '500 ' + Math.round(14.5 * scale) + 'px "Inter", system-ui, sans-serif';
  ctx.fillStyle = pal.textSecondary;
  if (isVert) {
    ctx.textAlign = 'left';
    ctx.fillText(
      fitTextEllipsis(ctx, snapshot.narration, width - brandX * 2),
      brandX,
      topOffset + Math.round(68 * scale)
    );
  } else {
    ctx.textAlign = 'center';
    ctx.fillText(fitTextEllipsis(ctx, snapshot.narration, width - 440 * scale), width / 2, brandY);
  }

  const vizBody = drawCardShell(
    ctx,
    vizRect,
    isEs ? 'Visualización' : 'Visualization',
    Math.round(camera.zoom * 100) + '%',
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
    snapshot.activeFnName ? snapshot.activeFnName + '()' : 'L' + snapshot.line,
    pal,
    scale
  );
  ctx.save();
  ctx.beginPath();
  ctx.rect(codeBody.x, codeBody.y, codeBody.w, codeBody.h);
  ctx.clip();

  const lineH = Math.round((isVert ? 34 : 28) * scale);
  const fontSize = Math.round((isVert ? 20 : 15) * scale);
  const maxVisibleLines = Math.max(1, Math.floor((codeBody.h - 16 * scale) / lineH));
  const lines = snapshot.codeLines;
  const curIdx = lines.findIndex((l) => l.isCurrent);
  let startIdx = 0;
  if (lines.length > maxVisibleLines) {
    const anchor = curIdx >= 0 ? curIdx : lines.length - 1;
    startIdx = Math.max(0, Math.min(lines.length - maxVisibleLines, anchor - Math.floor(maxVisibleLines * 0.55)));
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

    ctx.font = '700 ' + Math.round(11 * scale) + 'px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    if (ln.isCurrent) {
      ctx.fillStyle = '#3B82F6';
      ctx.fillText('▶', codeBody.x + 14 * scale, midY);
    } else if (ln.isNext) {
      ctx.fillStyle = '#EAB308';
      ctx.fillText('→', codeBody.x + 14 * scale, midY);
    }

    ctx.font = '500 ' + Math.round(12 * scale) + 'px "Inter", system-ui, sans-serif';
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

  const outH = snapshot.stdout ? Math.round((isVert ? 56 : 96) * scale) : 0;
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
    ctx.font = '700 ' + Math.round(14 * scale) + 'px "Inter", system-ui, sans-serif';
    ctx.fillStyle = v.mutated ? '#F67070' : '#3B82F6';
    ctx.textAlign = 'left';
    ctx.fillText(fitTextEllipsis(ctx, v.name, itemW * 0.42), vx + 10 * scale, midY);

    ctx.font = '600 ' + Math.round(13.5 * scale) + 'px "Inter", system-ui, sans-serif';
    ctx.fillStyle = pal.textPrimary;
    ctx.textAlign = 'right';
    const valStr = v.oldValue ? v.oldValue + ' → ' + v.value : v.value;
    ctx.fillText(fitTextEllipsis(ctx, valStr, itemW * 0.56), vx + itemW - 10 * scale, midY);
  }

  if (snapshot.stdout && outH > 0) {
    const oy = varsBody.y + listH;
    ctx.fillStyle = pal.bgStage;
    ctx.fillRect(varsBody.x, oy, varsBody.w, outH);
    ctx.fillStyle = pal.borderSubtle;
    ctx.fillRect(varsBody.x, oy, varsBody.w, 1);
    ctx.font = '600 ' + Math.round(12.5 * scale) + 'px "JetBrains Mono", ui-monospace, monospace';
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

function createStreamingGifWorker(width: number, height: number, delayCs: number) {
  const worker = new Worker(new URL('../workers/gifExport.worker.ts', import.meta.url), {
    type: 'module',
  });
  let disposed = false;
  let pendingAck: { resolve: () => void; reject: (err: Error) => void } | null = null;
  let pendingDone: { resolve: (buf: ArrayBuffer) => void; reject: (err: Error) => void } | null = null;

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    try {
      worker.terminate();
    } catch {
      // ignore
    }
  };

  const failPending = (err: Error) => {
    const ack = pendingAck;
    const done = pendingDone;
    pendingAck = null;
    pendingDone = null;
    cleanup();
    ack?.reject(err);
    done?.reject(err);
  };

  worker.onmessage = ({ data }: MessageEvent<GifWorkerReply>) => {
    if (data.type === 'FRAME_ACK') {
      const ack = pendingAck;
      pendingAck = null;
      ack?.resolve();
    } else if (data.type === 'DONE') {
      const done = pendingDone;
      pendingDone = null;
      cleanup();
      done?.resolve(data.gifBuffer);
    } else if (data.type === 'ERROR') {
      failPending(new Error(data.message || 'GIF worker error'));
    }
  };

  worker.onerror = (err) => {
    failPending(new Error(err.message || 'GIF worker error'));
  };

  const initMsg: GifWorkerMessage = { type: 'INIT', width, height, delayCs };
  worker.postMessage(initMsg);

  return {
    addFrame(rgba: ArrayBuffer): Promise<void> {
      if (disposed) return Promise.reject(new Error('GIF worker already closed'));
      return new Promise<void>((resolve, reject) => {
        pendingAck = { resolve, reject };
        const msg: GifWorkerMessage = { type: 'FRAME', rgba };
        worker.postMessage(msg, [rgba]);
      });
    },
    finish(): Promise<ArrayBuffer> {
      if (disposed) return Promise.reject(new Error('GIF worker already closed'));
      return new Promise<ArrayBuffer>((resolve, reject) => {
        pendingDone = { resolve, reject };
        const msg: GifWorkerMessage = { type: 'FINISH' };
        worker.postMessage(msg);
      });
    },
    abort(): void {
      failPending(new Error('GIF export aborted'));
    },
  };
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
  const activeRecFn = getActiveRecursionFn(stageEl, trace);
  let aborted = false;

  try {
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      if (trace.zram && !trace.zram.isStepHot(idx)) {
        await trace.zram.ensureStepHot(idx);
      }
      if (!activeRecFn) {
        setStepIndex(idx);
        await flushDomInBackground(stageEl);
      }

      const snap = collectStepExportData(trace, idx, locale, seenLines, orientation);
      for (const ln of snap.codeLines) seenLines.add(ln.lineNum);

      const stableRec = activeRecFn
        ? buildStableRecursionTreeSvg(trace, idx, activeRecFn, locale, style, theme)
        : null;
      const { svg, width, height } = stableRec ?? buildStandaloneSvg(stageEl);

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
    if (!aborted && !activeRecFn) {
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
    theme,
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
  const { box: vizBox, scale: vizScale } = getExportVizBox(width, height, orientation, style);
  const indices = sampleStepIndices(trace.steps.length, 32);
  const subFramesPerStep = typewriter || dynamicZoom ? 3 : 1;
  const stepMs = Math.round(950 / speed);
  const delayCs = Math.max(8, Math.round(stepMs / subFramesPerStep / 10));

  const offCanvas = document.createElement('canvas');
  offCanvas.width = width;
  offCanvas.height = height;
  const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });
  if (!offCtx) return false;

  const gifSession = createStreamingGifWorker(width, height, delayCs);
  let prevCam: SmartCameraTarget = { cx: 0.5, cy: 0.5, zoom: 1 };
  let prevViz: RasterizedViz | null = null;
  const seenLines = new Set<number>();
  const activeRecFn = getActiveRecursionFn(stageEl, trace);
  let aborted = false;

  try {
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      if (trace.zram && !trace.zram.isStepHot(idx)) {
        await trace.zram.ensureStepHot(idx);
      }
      if (!activeRecFn) {
        setStepIndex(idx);
        await flushDomInBackground(stageEl);
      }

      const snap = collectStepExportData(trace, idx, locale, seenLines, orientation);
      for (const ln of snap.codeLines) seenLines.add(ln.lineNum);
      const targetCam: SmartCameraTarget = dynamicZoom
        ? snap.camera
        : { cx: 0.5, cy: 0.5, zoom: 1 };
      const startCam = i === 0 ? targetCam : prevCam;
      const camMoved =
        Math.abs(startCam.cx - targetCam.cx) > 0.004 ||
        Math.abs(startCam.cy - targetCam.cy) > 0.004 ||
        Math.abs(startCam.zoom - targetCam.zoom) > 0.01;

      const viz = await rasterizeStageImage({
        stageEl,
        trace,
        stepIndex: idx,
        locale,
        style,
        theme,
        vizBox,
        cams: camMoved ? [startCam, targetCam] : [targetCam],
        scale: vizScale,
        prevViz,
      });

      for (let sf = 0; sf < subFramesPerStep; sf++) {
        const tFrac = subFramesPerStep === 1 ? 1 : (sf + 1) / subFramesPerStep;
        const cam = lerpCamera(startCam, targetCam, tFrac);
        const typeProg = typewriter ? Math.min(1, tFrac) : 1;
        if (style === 'manim') {
          drawManimFrame({
            ctx: offCtx,
            width,
            height,
            orientation,
            snapshot: snap,
            viz,
            prevViz: camMoved ? null : prevViz,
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
        const frameBuf =
          pixels.byteOffset === 0 && pixels.byteLength === pixels.buffer.byteLength
            ? pixels.buffer
            : pixels.buffer.slice(pixels.byteOffset, pixels.byteOffset + pixels.byteLength);
        await gifSession.addFrame(frameBuf);
      }

      if (prevViz && prevViz !== viz) prevViz.cleanup();
      prevViz = viz;
      prevCam = targetCam;
      onProgress?.(Math.round(((i + 1) / indices.length) * 95));
    }
  } catch (err) {
    aborted = true;
    gifSession.abort();
    throw err;
  } finally {
    prevViz?.cleanup();
    if (!aborted && !activeRecFn) {
      try {
        setStepIndex(currentStepIndex);
      } catch {
        // ignore
      }
    }
  }

  const gifBuffer = await gifSession.finish();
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
    theme,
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
  const { box: vizBox, scale: vizScale } = getExportVizBox(width, height, orientation, style);
  const indices = sampleStepIndices(trace.steps.length, 240);
  const activeRecFn = getActiveRecursionFn(stageEl, trace);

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
    const animSubFrames = Math.min(totalStepFrames - 2, 10);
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

    // Fast Path: GPU-accelerated WebCodecs VideoEncoder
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
        bitrate: 5_500_000,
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
          if (!activeRecFn) {
            setStepIndex(idx);
            await flushDomInBackground(stageEl);
          }

          const snap = collectStepExportData(trace, idx, locale, seenLines, orientation);
          const hasNewLine = snap.codeLines.some((l) => l.isNew);
          for (const ln of snap.codeLines) seenLines.add(ln.lineNum);
          const targetCam: SmartCameraTarget = dynamicZoom
            ? snap.camera
            : { cx: 0.5, cy: 0.5, zoom: 1 };
          const startCam = i === 0 ? targetCam : prevCam;
          const camMoved =
            Math.abs(startCam.cx - targetCam.cx) > 0.004 ||
            Math.abs(startCam.cy - targetCam.cy) > 0.004 ||
            Math.abs(startCam.zoom - targetCam.zoom) > 0.01;

          const viz = await rasterizeStageImage({
            stageEl,
            trace,
            stepIndex: idx,
            locale,
            style,
            theme,
            vizBox,
            cams: camMoved ? [startCam, targetCam] : [targetCam],
            scale: vizScale,
            prevViz,
          });

          const subCount = hasNewLine || camMoved ? animSubFrames : 2;
          for (let sf = 1; sf <= subCount; sf++) {
            const tFrac = sf / subCount;
            const cam = lerpCamera(startCam, targetCam, tFrac);
            const typeProg = typewriter && hasNewLine ? Math.min(1, tFrac * 2.1) : 1;
            const fadeAlpha = easeInOutCubic(Math.min(1, tFrac * 2.2));
            renderFrame(
              snap,
              viz,
              camMoved ? null : prevViz,
              cam,
              fadeAlpha,
              typeProg,
              hasNewLine && sf < subCount
            );
            await pushCanvasFrame(i === 0 && sf === 1);
          }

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
        if (!aborted && !activeRecFn) {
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
        if (!activeRecFn) {
          setStepIndex(idx);
          await flushDomInBackground(stageEl);
        }

        const snap = collectStepExportData(trace, idx, locale, seenLines, orientation);
        const hasNewLine = snap.codeLines.some((l) => l.isNew);
        for (const ln of snap.codeLines) seenLines.add(ln.lineNum);
        const targetCam: SmartCameraTarget = dynamicZoom
          ? snap.camera
          : { cx: 0.5, cy: 0.5, zoom: 1 };
        const startCam = i === 0 ? targetCam : prevCam;
        const camMoved =
          Math.abs(startCam.cx - targetCam.cx) > 0.004 ||
          Math.abs(startCam.cy - targetCam.cy) > 0.004 ||
          Math.abs(startCam.zoom - targetCam.zoom) > 0.01;

        const viz = await rasterizeStageImage({
          stageEl,
          trace,
          stepIndex: idx,
          locale,
          style,
          theme,
          vizBox,
          cams: camMoved ? [startCam, targetCam] : [targetCam],
          scale: vizScale,
          prevViz,
        });

        for (let sf = 1; sf <= animSubFrames; sf++) {
          const tFrac = sf / animSubFrames;
          const cam = lerpCamera(startCam, targetCam, tFrac);
          const typeProg = typewriter && hasNewLine ? Math.min(1, tFrac) : 1;
          const fadeAlpha = easeInOutCubic(Math.min(1, tFrac * 1.8));
          renderFrame(
            snap,
            viz,
            camMoved ? null : prevViz,
            cam,
            fadeAlpha,
            typeProg,
            hasNewLine && sf < animSubFrames
          );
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
      if (!aborted && !activeRecFn) {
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
