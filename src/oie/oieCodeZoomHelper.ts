export interface ZoomBadge {
  text: string;
  color: string;
}

export interface ZoomLine {
  lineNum: number;
  text: string;
  indent: number;
  badge?: ZoomBadge;
}

export interface ZoomSlice {
  lines: ZoomLine[];
  hiddenTop: number;
  hiddenBottom: number;
  label: string;
}

function detectBadge(t: string): ZoomBadge | undefined {
  if (/^cin\s*>>/.test(t)) return { text: 'Leer', color: 'var(--accent-primary)' };
  if (/^cout\s*<</.test(t)) return { text: 'Pantalla', color: 'var(--accent-run)' };
  if (/^else\s+if\b/.test(t)) return { text: 'Si no, si', color: 'var(--accent-warn)' };
  if (/^if\b/.test(t)) return { text: 'Decisión', color: 'var(--accent-warn)' };
  if (/^else\b/.test(t)) return { text: 'Si no', color: 'var(--accent-warn)' };
  if (/^for\b/.test(t)) return { text: 'Bucle for', color: '#A855F7' };
  if (/^while\b/.test(t)) return { text: 'Mientras', color: '#A855F7' };
  if (/^sort\s*\(/.test(t)) return { text: 'Ordenar', color: 'var(--accent-primary)' };
  if (/^return\b/.test(t)) return { text: 'Devolver', color: 'var(--accent-danger)' };
  return undefined;
}

function findBlockEnd(lines: string[], startIdx: number): number {
  let depth = 0;
  let seen = false;
  for (let i = startIdx; i < lines.length; i++) {
    for (const ch of lines[i]) {
      if (ch === '{') { depth++; seen = true; }
      else if (ch === '}') depth--;
    }
    if (seen && depth <= 0) return i;
  }
  return startIdx;
}

export function extractConceptSlice(
  code: string,
  mode: 'block' | 'body',
  activeLine: number
): ZoomSlice {
  const raw = code.split('\n');
  const mainIdx = raw.findIndex((l) => /\bint\s+main\s*\(/.test(l));
  const mainEnd = mainIdx >= 0 ? findBlockEnd(raw, mainIdx) : raw.length - 1;
  const blocks: Array<{ start: number; end: number; label: string }> = [];

  for (let i = 0; i < (mainIdx >= 0 ? mainIdx : 0); i++) {
    const t = raw[i].trim();
    if (/^(void|int|long|double|bool|string|char)\s+[a-zA-Z_]\w*\s*\(/.test(t) && t.includes('{')) {
      const end = findBlockEnd(raw, i);
      const fn = t.match(/\s+([a-zA-Z_]\w*)\s*\(/)?.[1] ?? 'función';
      blocks.push({ start: i, end, label: `Función ${fn}()` });
      i = end;
    }
  }

  const bodyStart = mainIdx >= 0 ? mainIdx + 1 : 0;
  let bodyEnd = mainEnd - 1;
  while (bodyEnd > bodyStart && /^\s*(return\s+0\s*;|\/\/.*)?\s*$/.test(raw[bodyEnd])) bodyEnd--;

  let i = bodyStart;
  while (i <= bodyEnd) {
    const t = raw[i].trim();
    if (/^(for|while|if)\s*\(/.test(t)) {
      let end = findBlockEnd(raw, i);
      while (end + 1 <= bodyEnd && /^\s*else\b/.test(raw[end + 1])) end = findBlockEnd(raw, end + 1);
      const kind = t.startsWith('for') ? 'Bucle for' : t.startsWith('while') ? 'Bucle while' : 'Condicional if / else';
      blocks.push({ start: i, end, label: kind });
      i = end + 1;
    } else {
      i++;
    }
  }

  let pickStart = bodyStart;
  let pickEnd = Math.max(bodyStart, bodyEnd);
  let label = 'Cuerpo principal (sin relleno C++)';

  if (mode === 'block' && blocks.length > 0) {
    const activeIdx = activeLine - 1;
    const hit = blocks.find((b) => activeIdx >= b.start && activeIdx <= b.end) ?? blocks[0];
    pickStart = hit.start;
    pickEnd = hit.end;
    label = `Zoom: ${hit.label}`;
  }

  const sliceLines: ZoomLine[] = [];
  let minSpaces = Infinity;
  for (let k = pickStart; k <= pickEnd; k++) {
    const text = raw[k] ?? '';
    if (/^\s*\/\/\s*@viz\b/.test(text)) continue;
    const trimmed = text.trim();
    if (trimmed) minSpaces = Math.min(minSpaces, text.length - text.trimStart().length);
    sliceLines.push({ lineNum: k + 1, text, indent: 0, badge: detectBadge(trimmed) });
  }
  const base = Number.isFinite(minSpaces) ? minSpaces : 0;
  for (const item of sliceLines) {
    const clean = item.text.startsWith(' '.repeat(base)) ? item.text.slice(base) : item.text;
    item.text = clean;
    item.indent = Math.floor((clean.length - clean.trimStart().length) / 4);
  }

  return {
    lines: sliceLines,
    hiddenTop: pickStart,
    hiddenBottom: Math.max(0, raw.length - 1 - pickEnd),
    label,
  };
}
