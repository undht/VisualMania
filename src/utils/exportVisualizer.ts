import type { GifEncodeRequest, GifEncodeResponse } from '../workers/gifExport.worker';

export function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const canvasSvgExporters = new WeakMap<HTMLCanvasElement, () => string>();

export function registerCanvasSvgExporter(
  canvas: HTMLCanvasElement,
  buildSvg: () => string
): void {
  canvasSvgExporters.set(canvas, buildSvg);
}

function resolveCssVariables(svgMarkup: string): string {
  const styles = getComputedStyle(document.documentElement);
  const vars: Record<string, string> = {
    '--bg-canvas': styles.getPropertyValue('--bg-canvas').trim() || '#0F0F0F',
    '--bg-stage': styles.getPropertyValue('--bg-stage').trim() || '#141416',
    '--bg-panel': styles.getPropertyValue('--bg-panel').trim() || '#1A1A1C',
    '--bg-elevated': styles.getPropertyValue('--bg-elevated').trim() || '#222226',
    '--border-subtle': styles.getPropertyValue('--border-subtle').trim() || '#27272A',
    '--border-active': styles.getPropertyValue('--border-active').trim() || '#3A3A40',
    '--text-primary': styles.getPropertyValue('--text-primary').trim() || '#F4F4F5',
    '--text-secondary': styles.getPropertyValue('--text-secondary').trim() || '#A1A1AA',
    '--text-muted': styles.getPropertyValue('--text-muted').trim() || '#71717A',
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

function buildStandaloneSvgString(stageEl: HTMLElement): string {
  const styles = getComputedStyle(document.documentElement);
  const bgCanvas = styles.getPropertyValue('--bg-stage').trim() || '#141416';
  const textPrimary = styles.getPropertyValue('--text-primary').trim() || '#F4F4F5';
  const borderSubtle = styles.getPropertyValue('--border-subtle').trim() || '#27272A';

  const canvas = findPrimaryCanvas(stageEl);
  if (canvas) {
    const exporter = canvasSvgExporters.get(canvas);
    if (exporter) {
      return resolveCssVariables(exporter());
    }
  }

  const svgs = Array.from(stageEl.querySelectorAll('svg'));
  const targetSvg = svgs.reduce<SVGSVGElement | null>((best, cur) => {
    const r = cur.getBoundingClientRect();
    const br = best?.getBoundingClientRect();
    if (!best) return cur;
    return r.width * r.height > (br?.width ?? 0) * (br?.height ?? 0) ? cur : best;
  }, null);

  if (targetSvg) {
    const clone = targetSvg.cloneNode(true) as SVGSVGElement;
    const vb = clone.getAttribute('viewBox') || '0 0 640 360';
    const [, , vw = '640', vh = '360'] = vb.split(/\s+/);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', vw);
    clone.setAttribute('height', vh);

    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', '0');
    bgRect.setAttribute('y', '0');
    bgRect.setAttribute('width', '100%');
    bgRect.setAttribute('height', '100%');
    bgRect.setAttribute('fill', bgCanvas);
    clone.insertBefore(bgRect, clone.firstChild);

    const raw = new XMLSerializer().serializeToString(clone);
    return resolveCssVariables(raw);
  }

  // Fallback SVG snapshot for HTML-grid visualizers
  const text = (stageEl.textContent || 'VisualMania').trim().slice(0, 180);
  const escaped = escapeXml(text);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
    <rect width="640" height="360" fill="${bgCanvas}" stroke="${borderSubtle}" stroke-width="2"/>
    <text x="24" y="42" font-family="Inter, system-ui, sans-serif" font-size="16" font-weight="700" fill="#3B82F6">VisualMania</text>
    <text x="24" y="84" font-family="Inter, system-ui, sans-serif" font-size="12" fill="${textPrimary}">${escaped}</text>
  </svg>`;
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
  const svgStr = buildStandaloneSvgString(stageEl);
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, filename);
  return true;
}

async function renderStageToCanvas(
  stageEl: HTMLElement,
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stageBg: string
): Promise<void> {
  ctx.fillStyle = stageBg;
  ctx.fillRect(0, 0, width, height);

  const liveCanvas = findPrimaryCanvas(stageEl);
  if (liveCanvas) {
    ctx.drawImage(liveCanvas, 0, 0, width, height);
    return;
  }

  const svgStr = buildStandaloneSvgString(stageEl);
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('SVG rasterization failed'));
      img.src = url;
    });
    ctx.drawImage(img, 0, 0, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }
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

function sampleStepIndices(totalSteps: number, maxFrames: number): number[] {
  const count = Math.min(totalSteps, maxFrames);
  const indices: number[] = [];
  for (let i = 0; i < count; i++) {
    const step = count === 1 ? 0 : Math.round((i * (totalSteps - 1)) / (count - 1));
    if (indices[indices.length - 1] !== step) indices.push(step);
  }
  return indices;
}

export async function exportActiveVisualizerGif(options: {
  stageEl: HTMLElement | null;
  totalSteps: number;
  currentStepIndex: number;
  setStepIndex: (idx: number) => void;
  filename?: string;
}): Promise<boolean> {
  const {
    stageEl,
    totalSteps,
    currentStepIndex,
    setStepIndex,
    filename = 'visualmania-trace.gif',
  } = options;
  if (!stageEl || totalSteps <= 0) return false;

  const width = 560;
  const height = 315;
  const indices = sampleStepIndices(totalSteps, 32);

  const rgbaFrames: ArrayBuffer[] = [];
  const offCanvas = document.createElement('canvas');
  offCanvas.width = width;
  offCanvas.height = height;
  const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });
  if (!offCtx) return false;
  const stageBg =
    getComputedStyle(document.documentElement).getPropertyValue('--bg-stage').trim() || '#141416';

  let aborted = false;
  try {
    for (const idx of indices) {
      setStepIndex(idx);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
      await renderStageToCanvas(stageEl, offCtx, width, height, stageBg);
      const pixels = offCtx.getImageData(0, 0, width, height).data;
      rgbaFrames.push(pixels.buffer.slice(0));
    }
  } catch (err) {
    aborted = true;
    throw err;
  } finally {
    if (!aborted) {
      try {
        setStepIndex(currentStepIndex);
      } catch {
        // ignore if trace changed
      }
    }
  }

  const gifBuffer = await encodeGifInWorker(rgbaFrames, width, height, 28);
  triggerDownload(new Blob([gifBuffer], { type: 'image/gif' }), filename);
  return true;
}

export async function exportActiveVisualizerWebm(options: {
  stageEl: HTMLElement | null;
  totalSteps: number;
  currentStepIndex: number;
  setStepIndex: (idx: number) => void;
  filename?: string;
}): Promise<boolean> {
  const {
    stageEl,
    totalSteps,
    currentStepIndex,
    setStepIndex,
    filename = 'visualmania-trace.webm',
  } = options;
  if (!stageEl || totalSteps <= 0 || typeof MediaRecorder === 'undefined') return false;

  const width = 800;
  const height = 450;
  const indices = sampleStepIndices(totalSteps, 60);

  const offCanvas = document.createElement('canvas');
  offCanvas.width = width;
  offCanvas.height = height;
  const offCtx = offCanvas.getContext('2d');
  if (!offCtx || typeof offCanvas.captureStream !== 'function') return false;

  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : MediaRecorder.isTypeSupported('video/webm')
    ? 'video/webm'
    : '';
  if (!mimeType) return false;

  const stageBg =
    getComputedStyle(document.documentElement).getPropertyValue('--bg-stage').trim() || '#141416';

  const stream = offCanvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1_500_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  recorder.start();
  let aborted = false;
  try {
    for (const idx of indices) {
      setStepIndex(idx);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
      await renderStageToCanvas(stageEl, offCtx, width, height, stageBg);
      await new Promise<void>((resolve) => setTimeout(resolve, 260));
    }
  } catch (err) {
    aborted = true;
    throw err;
  } finally {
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
}
