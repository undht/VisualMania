// Dedicated Web Worker for GIF89a encoding with dark-theme-aware 256-color palette + integer-keyed LZW.

export interface GifEncodeRequest {
  width: number;
  height: number;
  delayCs: number;
  frames: ArrayBuffer[];
}

export interface GifEncodeResponse {
  gifBuffer: ArrayBuffer;
}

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

function quantizeFrameToPalette256(rgba: Uint8ClampedArray, pal: Uint8Array): Uint8Array {
  const n = rgba.length >>> 2;
  const out = new Uint8Array(n);
  // Small 15-bit RGB555 lookup cache to avoid rescanning palette for repeated pixel colors
  const cache = new Int16Array(32768).fill(-1);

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

    // Check cube candidate first, then exact search across neutral/accent tail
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
function lzwEncodeGif256(indices: Uint8Array): Uint8Array {
  const minCodeSize = 8;
  const clearCode = 256;
  const eoiCode = 257;
  const TABLE_SIZE = 8191;
  const keys = new Int32Array(TABLE_SIZE);
  const vals = new Int16Array(TABLE_SIZE);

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

  const out: number[] = [minCodeSize];
  for (let i = 0; i < bytes.length; i += 255) {
    const end = Math.min(i + 255, bytes.length);
    out.push(end - i);
    for (let j = i; j < end; j++) out.push(bytes[j]);
  }
  out.push(0);
  return new Uint8Array(out);
}

function encodeGif89a(
  rgbaFrames: ArrayBuffer[],
  width: number,
  height: number,
  delayCs: number
): Uint8Array {
  const palette = buildPalette256();
  const chunks: number[] = [];
  const pushStr = (s: string) => {
    for (let i = 0; i < s.length; i++) chunks.push(s.charCodeAt(i));
  };
  const pushU16 = (v: number) => {
    chunks.push(v & 0xff, (v >> 8) & 0xff);
  };

  // Header + Logical Screen Descriptor (256-color global palette: 0xF7)
  pushStr('GIF89a');
  pushU16(width);
  pushU16(height);
  chunks.push(0xf7, 0x00, 0x00);
  for (let i = 0; i < palette.length; i++) chunks.push(palette[i]);

  // Netscape looping extension (infinite loop)
  chunks.push(0x21, 0xff, 0x0b);
  pushStr('NETSCAPE2.0');
  chunks.push(0x03, 0x01, 0x00, 0x00, 0x00);

  for (const buf of rgbaFrames) {
    const indices = quantizeFrameToPalette256(new Uint8ClampedArray(buf), palette);
    chunks.push(0x21, 0xf9, 0x04, 0x04);
    pushU16(delayCs);
    chunks.push(0x00, 0x00);

    chunks.push(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    chunks.push(0x00);

    const lzw = lzwEncodeGif256(indices);
    for (let i = 0; i < lzw.length; i++) chunks.push(lzw[i]);
  }

  chunks.push(0x3b);
  return new Uint8Array(chunks);
}

self.onmessage = ({ data }: MessageEvent<GifEncodeRequest>) => {
  const gif = encodeGif89a(data.frames, data.width, data.height, data.delayCs);
  const gifBuffer = gif.buffer as ArrayBuffer;
  self.postMessage({ gifBuffer } satisfies GifEncodeResponse, [gifBuffer]);
};
