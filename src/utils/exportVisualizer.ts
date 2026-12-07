export function escapeXml(value: unknown): string {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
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

  // Fallback SVG snapshot for HTML-grid visualizers (e.g. DP 2D, Bitmask, Sieve, 1D Array)
  const text = (stageEl.textContent || 'VisualMania').trim().slice(0, 180);
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
    <rect width="640" height="360" fill="${bgCanvas}" stroke="${borderSubtle}" stroke-width="2"/>
    <text x="24" y="42" font-family="IBM Plex Sans, sans-serif" font-size="16" font-weight="700" fill="#3B82F6">VisualMania</text>
    <text x="24" y="84" font-family="JetBrains Mono, monospace" font-size="12" fill="${textPrimary}">${escaped}</text>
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

// Lightweight 64-color fixed palette (4x4x4 RGB cube) + GIF89a LZW encoder
function buildPalette64(): Uint8Array {
  const pal = new Uint8Array(64 * 3);
  let idx = 0;
  for (let r = 0; r < 4; r++) {
    for (let g = 0; g < 4; g++) {
      for (let b = 0; b < 4; b++) {
        pal[idx++] = r * 85;
        pal[idx++] = g * 85;
        pal[idx++] = b * 85;
      }
    }
  }
  return pal;
}

function quantizeRgbaToPalette64(rgba: Uint8ClampedArray): Uint8Array {
  const n = rgba.length / 4;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = Math.min(3, Math.round(rgba[i * 4] / 85));
    const g = Math.min(3, Math.round(rgba[i * 4 + 1] / 85));
    const b = Math.min(3, Math.round(rgba[i * 4 + 2] / 85));
    out[i] = (r << 4) | (g << 2) | b;
  }
  return out;
}

function lzwEncodeGif(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  const bytes: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const writeBits = (code: number, size: number) => {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  let dict = new Map<string, number>();
  const resetDict = () => {
    dict = new Map<string, number>();
    for (let i = 0; i < clearCode; i++) dict.set(String(i), i);
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  resetDict();
  writeBits(clearCode, codeSize);

  let prefix = String(indices[0] ?? 0);
  for (let i = 1; i < indices.length; i++) {
    const k = String(indices[i]);
    const combined = `${prefix},${k}`;
    if (dict.has(combined)) {
      prefix = combined;
    } else {
      writeBits(dict.get(prefix)!, codeSize);
      if (nextCode < 4096) {
        dict.set(combined, nextCode++);
        if (nextCode - 1 === 1 << codeSize && codeSize < 12) {
          codeSize++;
        }
      } else {
        writeBits(clearCode, codeSize);
        resetDict();
      }
      prefix = k;
    }
  }
  writeBits(dict.get(prefix)!, codeSize);
  writeBits(eoiCode, codeSize);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);

  // Pack into GIF sub-blocks (max 255 bytes each)
  const out: number[] = [minCodeSize];
  for (let i = 0; i < bytes.length; i += 255) {
    const chunk = bytes.slice(i, i + 255);
    out.push(chunk.length, ...chunk);
  }
  out.push(0); // block terminator
  return new Uint8Array(out);
}

function encodeGif89a(
  frames: Uint8Array[],
  width: number,
  height: number,
  delayCs = 28
): Uint8Array {
  const palette = buildPalette64();
  const chunks: number[] = [];
  const pushStr = (s: string) => {
    for (let i = 0; i < s.length; i++) chunks.push(s.charCodeAt(i));
  };
  const pushU16 = (v: number) => {
    chunks.push(v & 0xff, (v >> 8) & 0xff);
  };

  // Header + Logical Screen Descriptor (64-color global palette: 2^(5+1)=64 -> 0xF5)
  pushStr('GIF89a');
  pushU16(width);
  pushU16(height);
  chunks.push(0xf5, 0x00, 0x00);
  for (let i = 0; i < palette.length; i++) chunks.push(palette[i]);

  // Netscape looping extension (infinite loop)
  chunks.push(0x21, 0xff, 0x0b);
  pushStr('NETSCAPE2.0');
  chunks.push(0x03, 0x01, 0x00, 0x00, 0x00);

  for (const frameIndices of frames) {
    // Graphic Control Extension
    chunks.push(0x21, 0xf9, 0x04, 0x04);
    pushU16(delayCs);
    chunks.push(0x00, 0x00);

    // Image Descriptor
    chunks.push(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    chunks.push(0x00);

    const lzw = lzwEncodeGif(frameIndices, 6);
    for (let i = 0; i < lzw.length; i++) chunks.push(lzw[i]);
  }

  chunks.push(0x3b); // GIF trailer
  return new Uint8Array(chunks);
}

async function svgStringToPixels(
  svgStr: string,
  width: number,
  height: number
): Promise<Uint8Array> {
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('SVG rasterization failed'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return new Uint8Array(width * height);
    ctx.drawImage(img, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height).data;
    return quantizeRgbaToPalette64(data);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportActiveVisualizerGif(options: {
  stageEl: HTMLElement | null;
  totalSteps: number;
  currentStepIndex: number;
  setStepIndex: (idx: number) => void;
  filename?: string;
}): Promise<boolean> {
  const { stageEl, totalSteps, currentStepIndex, setStepIndex, filename = 'visualmania-trace.gif' } = options;
  if (!stageEl || totalSteps <= 0) return false;

  const width = 480;
  const height = 270;
  const maxFrames = Math.min(totalSteps, 28);
  const indices: number[] = [];
  for (let i = 0; i < maxFrames; i++) {
    const step = maxFrames === 1 ? 0 : Math.round((i * (totalSteps - 1)) / (maxFrames - 1));
    if (indices[indices.length - 1] !== step) indices.push(step);
  }

  const frames: Uint8Array[] = [];
  const offCanvas = document.createElement('canvas');
  offCanvas.width = width;
  offCanvas.height = height;
  const offCtx = offCanvas.getContext('2d');
  const stageBg =
    getComputedStyle(document.documentElement).getPropertyValue('--bg-stage').trim() || '#141416';

  try {
    for (const idx of indices) {
      setStepIndex(idx);
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const liveCanvas = findPrimaryCanvas(stageEl);
      if (liveCanvas && offCtx) {
        offCtx.fillStyle = stageBg;
        offCtx.fillRect(0, 0, width, height);
        offCtx.drawImage(liveCanvas, 0, 0, width, height);
        const data = offCtx.getImageData(0, 0, width, height).data;
        frames.push(quantizeRgbaToPalette64(data));
      } else {
        const svgStr = buildStandaloneSvgString(stageEl);
        frames.push(await svgStringToPixels(svgStr, width, height));
      }
    }
  } finally {
    setStepIndex(currentStepIndex);
  }

  const gifBytes = encodeGif89a(frames, width, height, 28);
  triggerDownload(new Blob([gifBytes.buffer as ArrayBuffer], { type: 'image/gif' }), filename);
  return true;
}
