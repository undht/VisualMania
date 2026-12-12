// Dedicated Web Worker for streaming GIF89a encoding with dark-theme-aware 256-color palette + integer-keyed LZW.
// Encodes one RGBA frame at a time so peak memory stays ~1 frame (~3.7 MB) instead of buffering all raw RGBA frames.

export type GifWorkerMessage =
  | { type: 'INIT'; width: number; height: number; delayCs: number }
  | { type: 'FRAME'; rgba: ArrayBuffer }
  | { type: 'FINISH' };

export type GifWorkerReply =
  | { type: 'FRAME_ACK' }
  | { type: 'DONE'; gifBuffer: ArrayBuffer }
  | { type: 'ERROR'; message: string };

// Build a 256-color palette:
// - 0..215: 6x6x6 RGB cube (0, 51, 102, 153, 204, 255)
// - 216..239: 24-step dark/neutral grayscale ramp (preserves charcoal #0f0f0f..#3a3a40 cleanly!)
// - 240..255: VisualMania semantic accent colors (blues, greens, ambers, reds)
function buildPalette256(): Uint8Array {
  const pal = new Uint8Array(256 * 3);
  let idx = 0;
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        pal[idx++] = r * 51;
        pal[idx++] = g * 51;
        pal[idx++] = b * 51;
      }
    }
  }
  const grays = [
    15, 20, 26, 34, 42, 52, 62, 74, 88, 102, 116, 130, 144, 158, 172, 186,
    198, 210, 222, 232, 240, 244, 248, 252,
  ];
  for (const v of grays) {
    pal[idx++] = v;
    pal[idx++] = v;
    pal[idx++] = Math.min(255, v + (v < 60 ? 2 : 0));
  }
  const accents: [number, number, number][] = [
    [59, 130, 246],
    [37, 99, 235],
    [96, 165, 250],
    [34, 197, 94],
    [36, 158, 82],
    [74, 222, 128],
    [234, 179, 8],
    [250, 204, 21],
    [246, 112, 112],
    [220, 38, 38],
    [248, 113, 113],
    [168, 85, 247],
    [20, 184, 166],
    [249, 115, 22],
    [24, 24, 27],
    [39, 39, 42],
  ];
  for (const [r, g, b] of accents) {
    pal[idx++] = r;
    pal[idx++] = g;
    pal[idx++] = b;
  }
  return pal;
}

function quantizeFrameToPalette256(
  rgba: Uint8ClampedArray,
  pal: Uint8Array,
  cache: Int16Array,
  out: Uint8Array
): Uint8Array {
  const n = rgba.length >>> 2;
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const hit = cache[key];
    if (hit >= 0) {
      out[i] = hit;
      continue;
    }

    const cr = Math.min(5, Math.round(r / 51));
    const cg = Math.min(5, Math.round(g / 51));
    const cb = Math.min(5, Math.round(b / 51));
    let bestIdx = cr * 36 + cg * 6 + cb;
    let dr = r - pal[bestIdx * 3];
    let dg = g - pal[bestIdx * 3 + 1];
    let db = b - pal[bestIdx * 3 + 2];
    let bestDist = dr * dr + dg * dg + db * db;

    for (let p = 216; p < 256; p++) {
      dr = r - pal[p * 3];
      dg = g - pal[p * 3 + 1];
      db = b - pal[p * 3 + 2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestDist) {
        bestDist = d;
        bestIdx = p;
      }
    }
    cache[key] = bestIdx;
    out[i] = bestIdx;
  }
  return out;
}

// Allocation-free integer hash table LZW encoder (minCodeSize = 8 for 256-color palette)
function lzwEncodeGif256(
  indices: Uint8Array,
  keys: Int32Array,
  vals: Int16Array
): Uint8Array {
  const minCodeSize = 8;
  const clearCode = 256;
  const eoiCode = 257;
  const TABLE_SIZE = keys.length;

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

  const resetTable = () => {
    keys.fill(-1);
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  resetTable();
  writeBits(clearCode, codeSize);

  let prefix = indices[0] ?? 0;
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const combined = (prefix << 8) | k;
    let slot = ((combined * 2654435761) >>> 0) % TABLE_SIZE;
    let found = -1;
    while (keys[slot] !== -1) {
      if (keys[slot] === combined) {
        found = vals[slot];
        break;
      }
      slot = (slot + 1) % TABLE_SIZE;
    }

    if (found !== -1) {
      prefix = found;
    } else {
      writeBits(prefix, codeSize);
      if (nextCode < 4096) {
        keys[slot] = combined;
        vals[slot] = nextCode++;
        if (nextCode - 1 === 1 << codeSize && codeSize < 12) {
          codeSize++;
        }
      } else {
        writeBits(clearCode, codeSize);
        resetTable();
      }
      prefix = k;
    }
  }
  writeBits(prefix, codeSize);
  writeBits(eoiCode, codeSize);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);

  const subBlockCount = Math.ceil(bytes.length / 255);
  const out = new Uint8Array(1 + bytes.length + subBlockCount + 1);
  let pos = 0;
  out[pos++] = minCodeSize;
  for (let i = 0; i < bytes.length; i += 255) {
    const end = Math.min(i + 255, bytes.length);
    out[pos++] = end - i;
    for (let j = i; j < end; j++) out[pos++] = bytes[j];
  }
  out[pos] = 0;
  return out;
}

export interface GifStreamEncoder {
  addFrame(rgbaBuffer: ArrayBuffer): void;
  finish(): Uint8Array;
}

export function createGifStreamEncoder(
  width: number,
  height: number,
  delayCs: number
): GifStreamEncoder {
  const palette = buildPalette256();
  const quantCache = new Int16Array(32768).fill(-1);
  const pixelIndices = new Uint8Array(width * height);
  const lzwKeys = new Int32Array(8191);
  const lzwVals = new Int16Array(8191);
  const parts: Uint8Array[] = [];
  let totalBytes = 0;

  const pushPart = (part: Uint8Array) => {
    parts.push(part);
    totalBytes += part.byteLength;
  };

  // Header + Logical Screen Descriptor + 256-color global palette + Netscape looping extension
  const header = new Uint8Array(13 + palette.length + 19);
  let h = 0;
  const writeStr = (s: string) => {
    for (let i = 0; i < s.length; i++) header[h++] = s.charCodeAt(i);
  };
  const writeU16 = (v: number) => {
    header[h++] = v & 0xff;
    header[h++] = (v >> 8) & 0xff;
  };
  writeStr('GIF89a');
  writeU16(width);
  writeU16(height);
  header[h++] = 0xf7;
  header[h++] = 0x00;
  header[h++] = 0x00;
  header.set(palette, h);
  h += palette.length;
  header[h++] = 0x21;
  header[h++] = 0xff;
  header[h++] = 0x0b;
  writeStr('NETSCAPE2.0');
  header[h++] = 0x03;
  header[h++] = 0x01;
  header[h++] = 0x00;
  header[h++] = 0x00;
  header[h++] = 0x00;
  pushPart(header);

  return {
    addFrame(rgbaBuffer: ArrayBuffer) {
      quantizeFrameToPalette256(
        new Uint8ClampedArray(rgbaBuffer),
        palette,
        quantCache,
        pixelIndices
      );
      const frameHdr = new Uint8Array(18);
      // Graphic Control Extension
      frameHdr[0] = 0x21;
      frameHdr[1] = 0xf9;
      frameHdr[2] = 0x04;
      frameHdr[3] = 0x04;
      frameHdr[4] = delayCs & 0xff;
      frameHdr[5] = (delayCs >> 8) & 0xff;
      frameHdr[6] = 0x00;
      frameHdr[7] = 0x00;
      // Image Descriptor
      frameHdr[8] = 0x2c;
      frameHdr[9] = 0x00;
      frameHdr[10] = 0x00;
      frameHdr[11] = 0x00;
      frameHdr[12] = 0x00;
      frameHdr[13] = width & 0xff;
      frameHdr[14] = (width >> 8) & 0xff;
      frameHdr[15] = height & 0xff;
      frameHdr[16] = (height >> 8) & 0xff;
      frameHdr[17] = 0x00;
      pushPart(frameHdr);
      pushPart(lzwEncodeGif256(pixelIndices, lzwKeys, lzwVals));
    },
    finish(): Uint8Array {
      pushPart(new Uint8Array([0x3b]));
      const out = new Uint8Array(totalBytes);
      let offset = 0;
      for (const part of parts) {
        out.set(part, offset);
        offset += part.byteLength;
      }
      parts.length = 0;
      totalBytes = 0;
      return out;
    },
  };
}

let activeEncoder: GifStreamEncoder | null = null;

if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = ({ data }: MessageEvent<GifWorkerMessage>) => {
    try {
      if (data.type === 'INIT') {
        activeEncoder = createGifStreamEncoder(data.width, data.height, data.delayCs);
        return;
      }
      if (data.type === 'FRAME') {
        if (!activeEncoder) throw new Error('GIF encoder not initialized');
        activeEncoder.addFrame(data.rgba);
        self.postMessage({ type: 'FRAME_ACK' } satisfies GifWorkerReply);
        return;
      }
      if (data.type === 'FINISH') {
        if (!activeEncoder) throw new Error('GIF encoder not initialized');
        const gif = activeEncoder.finish();
        activeEncoder = null;
        const gifBuffer = gif.buffer as ArrayBuffer;
        self.postMessage({ type: 'DONE', gifBuffer } satisfies GifWorkerReply, [gifBuffer]);
      }
    } catch (err) {
      activeEncoder = null;
      self.postMessage({
        type: 'ERROR',
        message: err instanceof Error ? err.message : String(err),
      } satisfies GifWorkerReply);
    }
  };
}
