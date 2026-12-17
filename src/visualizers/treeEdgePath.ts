function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

// Normalized G2-continuous Apple squircle corner constants (unit reach L = 1 along both axes):
// Segment 1 (straight -> 22.5°): curvature rises smoothly from 0 to k0
// Segment 2 (22.5° -> 67.5°): smooth circular plateau of curvature k0
// Segment 3 (67.5° -> perpendicular straight): curvature decays smoothly from k0 to 0
const SQ_D1 = 0.176867;
const SQ_D12 = 0.384946;
const SQ_P1X = 0.072659;
const SQ_P1Y = 0.43964;
const SQ_M1X = 0.141481;
const SQ_M1Y = 0.273488;
const SQ_REACH_RATIO = 1.474722;

/**
 * Builds an Apple-style G2-continuous squircle tree connector between a parent
 * exit anchor (x1, y1) and a child entry anchor (x2, y2).
 *
 * Unlike circular arcs (G1), curvature starts and ends at 0 where the curve
 * meets vertical/horizontal stems and transitions smoothly without abrupt seams.
 */
export function buildVerticalTreeEdgePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  maxReach = 28
): string {
  const sx = r2(x1);
  const sy = r2(y1);
  const ex = r2(x2);
  const ey = r2(y2);
  const dx = ex - sx;
  const dy = ey - sy;

  if (Math.abs(dx) < 0.5 && dy >= 0) {
    return `M ${sx} ${sy} L ${ex} ${ey}`;
  }

  if (dy >= 4) {
    const splitY = r2(sy + dy * 0.34);
    const dir = dx >= 0 ? 1 : -1;
    const availX = Math.abs(dx);
    const availY = ey - splitY;
    const L = Math.min(availX * 0.72, availY * 0.84, maxReach);

    if (L < 2) {
      return `M ${sx} ${sy} L ${sx} ${splitY} L ${ex} ${splitY} L ${ex} ${ey}`;
    }

    // Elbow turning from horizontal rail (ex - dir*L, splitY) to vertical downward stem (ex, splitY + L)
    const cStart = r2(ex - dir * L);
    const s1p1x = r2(ex - dir * L * (1 - SQ_D1));
    const s1p2x = r2(ex - dir * L * (1 - SQ_D12));
    const p3x = r2(ex - dir * L * SQ_P1Y);
    const p3y = r2(splitY + L * SQ_P1X);

    const m1x = r2(ex - dir * L * SQ_M1Y);
    const m1y = r2(splitY + L * SQ_M1X);
    const m2x = r2(ex - dir * L * SQ_M1X);
    const m2y = r2(splitY + L * SQ_M1Y);
    const q3x = r2(ex - dir * L * SQ_P1X);
    const q3y = r2(splitY + L * SQ_P1Y);

    const s3p1y = r2(splitY + L * (1 - SQ_D12));
    const s3p2y = r2(splitY + L * (1 - SQ_D1));
    const cEndY = r2(splitY + L);

    const parts: string[] = [`M ${sx} ${sy}`, `L ${sx} ${splitY}`];
    if (Math.abs(cStart - sx) > 0.05) {
      parts.push(`L ${cStart} ${splitY}`);
    }
    parts.push(
      `C ${s1p1x} ${splitY}, ${s1p2x} ${splitY}, ${p3x} ${p3y}`,
      `C ${m1x} ${m1y}, ${m2x} ${m2y}, ${q3x} ${q3y}`,
      `C ${ex} ${s3p1y}, ${ex} ${s3p2y}, ${ex} ${cEndY}`
    );
    if (Math.abs(ey - cEndY) > 0.05) {
      parts.push(`L ${ex} ${ey}`);
    }
    return parts.join(' ');
  }

  const arch = r2(Math.max(24, Math.min(56, Math.abs(dx) * 0.28 + 20)));
  return `M ${sx} ${sy} C ${sx} ${r2(sy + arch)}, ${ex} ${r2(ey - arch)}, ${ex} ${ey}`;
}

export type SquircleRadius = number | readonly [number, number, number, number];

function resolveCornerReaches(
  w: number,
  h: number,
  radius: SquircleRadius
): [number, number, number, number] {
  const raw =
    typeof radius === 'number'
      ? [radius, radius, radius, radius]
      : [radius[0], radius[1], radius[2], radius[3]];
  let tl = Math.min(Math.max(0, raw[0]) * SQ_REACH_RATIO, w / 2, h / 2);
  let tr = Math.min(Math.max(0, raw[1]) * SQ_REACH_RATIO, w / 2, h / 2);
  let br = Math.min(Math.max(0, raw[2]) * SQ_REACH_RATIO, w / 2, h / 2);
  let bl = Math.min(Math.max(0, raw[3]) * SQ_REACH_RATIO, w / 2, h / 2);

  let scale = 1;
  if (tl + tr > w && tl + tr > 0) scale = Math.min(scale, w / (tl + tr));
  if (bl + br > w && bl + br > 0) scale = Math.min(scale, w / (bl + br));
  if (tl + bl > h && tl + bl > 0) scale = Math.min(scale, h / (tl + bl));
  if (tr + br > h && tr + br > 0) scale = Math.min(scale, h / (tr + br));
  if (scale < 1) {
    tl *= scale;
    tr *= scale;
    br *= scale;
    bl *= scale;
  }
  return [tl, tr, br, bl];
}

/**
 * Builds an Apple-style G2-continuous squircle rectangle path for SVG boxes,
 * nodes, cells, bars, and badges.
 */
export function buildSquircleRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: SquircleRadius = 6
): string {
  const rx0 = r2(x);
  const ry0 = r2(y);
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const x1 = r2(x + w);
  const y1 = r2(y + h);

  const [tl, tr, br, bl] = resolveCornerReaches(w, h, radius);
  if (tl < 0.35 && tr < 0.35 && br < 0.35 && bl < 0.35) {
    return `M ${rx0} ${ry0} H ${x1} V ${y1} H ${rx0} Z`;
  }

  const parts: string[] = [];
  const startX = tl >= 0.35 ? r2(x + tl) : rx0;
  parts.push(`M ${startX} ${ry0}`);

  // Top edge -> Top-right corner
  const topEndX = tr >= 0.35 ? r2(x + w - tr) : x1;
  if (topEndX - startX > 0.05) parts.push(`H ${topEndX}`);
  if (tr >= 0.35) {
    const d1 = tr * (1 - SQ_D1);
    const d12 = tr * (1 - SQ_D12);
    const p1x = tr * SQ_P1X;
    const p1y = tr * SQ_P1Y;
    const m1x = tr * SQ_M1X;
    const m1y = tr * SQ_M1Y;
    parts.push(
      `C ${r2(x + w - d1)} ${ry0}, ${r2(x + w - d12)} ${ry0}, ${r2(x + w - p1y)} ${r2(y + p1x)}`,
      `C ${r2(x + w - m1y)} ${r2(y + m1x)}, ${r2(x + w - m1x)} ${r2(y + m1y)}, ${r2(x + w - p1x)} ${r2(y + p1y)}`,
      `C ${x1} ${r2(y + d12)}, ${x1} ${r2(y + d1)}, ${x1} ${r2(y + tr)}`
    );
  }

  // Right edge -> Bottom-right corner
  const rightStartY = tr >= 0.35 ? r2(y + tr) : ry0;
  const rightEndY = br >= 0.35 ? r2(y + h - br) : y1;
  if (rightEndY - rightStartY > 0.05) parts.push(`V ${rightEndY}`);
  if (br >= 0.35) {
    const d1 = br * (1 - SQ_D1);
    const d12 = br * (1 - SQ_D12);
    const p1x = br * SQ_P1X;
    const p1y = br * SQ_P1Y;
    const m1x = br * SQ_M1X;
    const m1y = br * SQ_M1Y;
    parts.push(
      `C ${x1} ${r2(y + h - d1)}, ${x1} ${r2(y + h - d12)}, ${r2(x + w - p1x)} ${r2(y + h - p1y)}`,
      `C ${r2(x + w - m1x)} ${r2(y + h - m1y)}, ${r2(x + w - m1y)} ${r2(y + h - m1x)}, ${r2(x + w - p1y)} ${r2(y + h - p1x)}`,
      `C ${r2(x + w - d12)} ${y1}, ${r2(x + w - d1)} ${y1}, ${r2(x + w - br)} ${y1}`
    );
  }

  // Bottom edge -> Bottom-left corner
  const botStartX = br >= 0.35 ? r2(x + w - br) : x1;
  const botEndX = bl >= 0.35 ? r2(x + bl) : rx0;
  if (botStartX - botEndX > 0.05) parts.push(`H ${botEndX}`);
  if (bl >= 0.35) {
    const d1 = bl * (1 - SQ_D1);
    const d12 = bl * (1 - SQ_D12);
    const p1x = bl * SQ_P1X;
    const p1y = bl * SQ_P1Y;
    const m1x = bl * SQ_M1X;
    const m1y = bl * SQ_M1Y;
    parts.push(
      `C ${r2(x + d1)} ${y1}, ${r2(x + d12)} ${y1}, ${r2(x + p1y)} ${r2(y + h - p1x)}`,
      `C ${r2(x + m1y)} ${r2(y + h - m1x)}, ${r2(x + m1x)} ${r2(y + h - m1y)}, ${r2(x + p1x)} ${r2(y + h - p1y)}`,
      `C ${rx0} ${r2(y + h - d12)}, ${rx0} ${r2(y + h - d1)}, ${rx0} ${r2(y + h - bl)}`
    );
  }

  // Left edge -> Top-left corner
  const leftStartY = bl >= 0.35 ? r2(y + h - bl) : y1;
  const leftEndY = tl >= 0.35 ? r2(y + tl) : ry0;
  if (leftStartY - leftEndY > 0.05) parts.push(`V ${leftEndY}`);
  if (tl >= 0.35) {
    const d1 = tl * (1 - SQ_D1);
    const d12 = tl * (1 - SQ_D12);
    const p1x = tl * SQ_P1X;
    const p1y = tl * SQ_P1Y;
    const m1x = tl * SQ_M1X;
    const m1y = tl * SQ_M1Y;
    parts.push(
      `C ${rx0} ${r2(y + d1)}, ${rx0} ${r2(y + d12)}, ${r2(x + p1x)} ${r2(y + p1y)}`,
      `C ${r2(x + m1x)} ${r2(y + m1y)}, ${r2(x + m1y)} ${r2(y + m1x)}, ${r2(x + p1y)} ${r2(y + p1x)}`,
      `C ${r2(x + d12)} ${ry0}, ${r2(x + d1)} ${ry0}, ${startX} ${ry0}`
    );
  }

  parts.push('Z');
  return parts.join(' ');
}

/**
 * Traces an Apple-style G2-continuous squircle rectangle sub-path onto a 2D canvas context.
 */
export function traceSquircleRectCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: SquircleRadius = 6
): void {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const [tl, tr, br, bl] = resolveCornerReaches(w, h, radius);

  ctx.beginPath();
  if (tl < 0.35 && tr < 0.35 && br < 0.35 && bl < 0.35) {
    ctx.rect(x, y, w, h);
    return;
  }

  const startX = tl >= 0.35 ? x + tl : x;
  ctx.moveTo(startX, y);

  // Top edge -> Top-right
  ctx.lineTo(tr >= 0.35 ? x + w - tr : x + w, y);
  if (tr >= 0.35) {
    const d1 = tr * (1 - SQ_D1);
    const d12 = tr * (1 - SQ_D12);
    const p1x = tr * SQ_P1X;
    const p1y = tr * SQ_P1Y;
    const m1x = tr * SQ_M1X;
    const m1y = tr * SQ_M1Y;
    ctx.bezierCurveTo(x + w - d1, y, x + w - d12, y, x + w - p1y, y + p1x);
    ctx.bezierCurveTo(x + w - m1y, y + m1x, x + w - m1x, y + m1y, x + w - p1x, y + p1y);
    ctx.bezierCurveTo(x + w, y + d12, x + w, y + d1, x + w, y + tr);
  }

  // Right edge -> Bottom-right
  ctx.lineTo(x + w, br >= 0.35 ? y + h - br : y + h);
  if (br >= 0.35) {
    const d1 = br * (1 - SQ_D1);
    const d12 = br * (1 - SQ_D12);
    const p1x = br * SQ_P1X;
    const p1y = br * SQ_P1Y;
    const m1x = br * SQ_M1X;
    const m1y = br * SQ_M1Y;
    ctx.bezierCurveTo(x + w, y + h - d1, x + w, y + h - d12, x + w - p1x, y + h - p1y);
    ctx.bezierCurveTo(x + w - m1x, y + h - m1y, x + w - m1y, y + h - m1x, x + w - p1y, y + h - p1x);
    ctx.bezierCurveTo(x + w - d12, y + h, x + w - d1, y + h, x + w - br, y + h);
  }

  // Bottom edge -> Bottom-left
  ctx.lineTo(bl >= 0.35 ? x + bl : x, y + h);
  if (bl >= 0.35) {
    const d1 = bl * (1 - SQ_D1);
    const d12 = bl * (1 - SQ_D12);
    const p1x = bl * SQ_P1X;
    const p1y = bl * SQ_P1Y;
    const m1x = bl * SQ_M1X;
    const m1y = bl * SQ_M1Y;
    ctx.bezierCurveTo(x + d1, y + h, x + d12, y + h, x + p1y, y + h - p1x);
    ctx.bezierCurveTo(x + m1y, y + h - m1x, x + m1x, y + h - m1y, x + p1x, y + h - p1y);
    ctx.bezierCurveTo(x, y + h - d12, x, y + h - d1, x, y + h - bl);
  }

  // Left edge -> Top-left
  ctx.lineTo(x, tl >= 0.35 ? y + tl : y);
  if (tl >= 0.35) {
    const d1 = tl * (1 - SQ_D1);
    const d12 = tl * (1 - SQ_D12);
    const p1x = tl * SQ_P1X;
    const p1y = tl * SQ_P1Y;
    const m1x = tl * SQ_M1X;
    const m1y = tl * SQ_M1Y;
    ctx.bezierCurveTo(x, y + d1, x, y + d12, x + p1x, y + p1y);
    ctx.bezierCurveTo(x + m1x, y + m1y, x + m1y, y + m1x, x + p1y, y + p1x);
    ctx.bezierCurveTo(x + d12, y, x + d1, y, startX, y);
  }

  ctx.closePath();
}

/**
 * Center point along the horizontal rail of buildVerticalTreeEdgePath.
 */
export function getVerticalTreeEdgeMidpoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { x: number; y: number } {
  const dy = y2 - y1;
  return {
    x: r2((x1 + x2) / 2),
    y: dy >= 4 ? r2(y1 + dy * 0.34) : r2((y1 + y2) / 2),
  };
}
