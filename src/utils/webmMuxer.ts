/**
 * Minimal zero-dependency WebM (EBML) muxer for WebCodecs VideoEncoder chunks (VP9 / VP8).
 * Produces standard .webm files with 1ms timestamp scale and automatic cluster splitting.
 */

export interface MuxedVideoChunk {
  data: Uint8Array;
  timestampMs: number;
  isKey: boolean;
}

function encodeVint(value: number): Uint8Array {
  if (value < 0x7f) return new Uint8Array([0x80 | value]);
  if (value < 0x3fff) return new Uint8Array([0x40 | (value >> 8), value & 0xff]);
  if (value < 0x1fffff) {
    return new Uint8Array([0x20 | (value >> 16), (value >> 8) & 0xff, value & 0xff]);
  }
  return new Uint8Array([
    0x10 | ((value >>> 24) & 0x0f),
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

function encodeUint(value: number): Uint8Array {
  if (value <= 0xff) return new Uint8Array([value]);
  if (value <= 0xffff) return new Uint8Array([(value >> 8) & 0xff, value & 0xff]);
  if (value <= 0xffffff) {
    return new Uint8Array([(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff]);
  }
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

function encodeFloat64(value: number): Uint8Array {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, value, false);
  return new Uint8Array(buf);
}

function encodeStr(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0x7f;
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function ebmlElement(idBytes: number[], payload: Uint8Array): Uint8Array {
  const id = new Uint8Array(idBytes);
  const size = encodeVint(payload.byteLength);
  return concatBytes([id, size, payload]);
}

export function muxWebmVideo(params: {
  width: number;
  height: number;
  codecId: 'V_VP9' | 'V_VP8';
  durationMs: number;
  chunks: MuxedVideoChunk[];
}): Blob {
  const { width, height, codecId, durationMs, chunks } = params;

  const ebmlHeader = ebmlElement(
    [0x1a, 0x45, 0xdf, 0xa3],
    concatBytes([
      ebmlElement([0x42, 0x86], encodeUint(1)), // EBMLVersion
      ebmlElement([0x42, 0xf7], encodeUint(1)), // EBMLReadVersion
      ebmlElement([0x42, 0xf2], encodeUint(4)), // EBMLMaxIDLength
      ebmlElement([0x42, 0xf3], encodeUint(8)), // EBMLMaxSizeLength
      ebmlElement([0x42, 0x82], encodeStr('webm')), // DocType
      ebmlElement([0x42, 0x87], encodeUint(4)), // DocTypeVersion
      ebmlElement([0x42, 0x85], encodeUint(2)), // DocTypeReadVersion
    ])
  );

  const info = ebmlElement(
    [0x15, 0x49, 0xa9, 0x66],
    concatBytes([
      ebmlElement([0x2a, 0xd7, 0xb1], encodeUint(1_000_000)), // TimestampScale = 1ms
      ebmlElement([0x4d, 0x80], encodeStr('VisualMania')), // MuxingApp
      ebmlElement([0x57, 0x41], encodeStr('VisualMania')), // WritingApp
      ebmlElement([0x44, 0x89], encodeFloat64(Math.max(1, durationMs))), // Duration
    ])
  );

  const videoTrack = ebmlElement(
    [0xe0],
    concatBytes([
      ebmlElement([0xb0], encodeUint(width)), // PixelWidth
      ebmlElement([0xba], encodeUint(height)), // PixelHeight
    ])
  );

  const trackEntry = ebmlElement(
    [0xae],
    concatBytes([
      ebmlElement([0xd7], encodeUint(1)), // TrackNumber
      ebmlElement([0x73, 0xc5], encodeUint(1)), // TrackUID
      ebmlElement([0x83], encodeUint(1)), // TrackType = video
      ebmlElement([0x86], encodeStr(codecId)), // CodecID
      videoTrack,
    ])
  );

  const tracks = ebmlElement([0x16, 0x54, 0xae, 0x6b], trackEntry);

  const clusters: Uint8Array[] = [];
  let clusterBlocks: Uint8Array[] = [];
  let clusterStartMs = 0;

  const flushCluster = () => {
    if (clusterBlocks.length === 0) return;
    const body = concatBytes([
      ebmlElement([0xe7], encodeUint(clusterStartMs)), // Cluster Timestamp
      ...clusterBlocks,
    ]);
    clusters.push(ebmlElement([0x1f, 0x43, 0xb6, 0x75], body));
    clusterBlocks = [];
  };

  for (let i = 0; i < chunks.length; i++) {
    const ch = chunks[i];
    const tsMs = Math.max(0, Math.round(ch.timestampMs));
    if (
      clusterBlocks.length === 0 ||
      (ch.isKey && tsMs - clusterStartMs >= 2000) ||
      tsMs - clusterStartMs >= 30000
    ) {
      flushCluster();
      clusterStartMs = tsMs;
    }
    const rel = Math.max(-32768, Math.min(32767, tsMs - clusterStartMs));
    const header = new Uint8Array(4);
    header[0] = 0x81; // Track 1 VINT
    header[1] = (rel >> 8) & 0xff;
    header[2] = rel & 0xff;
    header[3] = ch.isKey ? 0x80 : 0x00;
    clusterBlocks.push(ebmlElement([0xa3], concatBytes([header, ch.data])));
  }
  flushCluster();

  const segment = ebmlElement(
    [0x18, 0x53, 0x80, 0x67],
    concatBytes([info, tracks, ...clusters])
  );

  return new Blob([ebmlHeader as BlobPart, segment as BlobPart], { type: 'video/webm' });
}
