/**
 * Smart Document Scanner Engine (Pure TypeScript)
 * - Detects true 4-corner tilted/perspective document boundaries even with messy backgrounds
 *   or leftover jagged patches from prior background removal.
 * - Eliminates detached orphan blobs / shadows using connected components + morphology.
 * - Fits outlier-resistant straight edges (trimmed regression) and computes exact homography.
 * - Warps perspective with bilinear interpolation for crisp straight upright scans.
 * - Includes auto-deskew angle detection and optional clean-scan white balance boost.
 */

export interface Point2D {
  x: number;
  y: number;
}

export interface DocumentQuad {
  tl: Point2D;
  tr: Point2D;
  br: Point2D;
  bl: Point2D;
}

export interface ScanDetectionResult {
  quad: DocumentQuad;
  angleDeg: number;
  confidence: number;
  removedAreaPct: number;
}

/* -------------------------------------------------------------------------- */
/*                               Morphology Ops                               */
/* -------------------------------------------------------------------------- */

function erode(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = radius; y < h - radius; y++) {
    for (let x = radius; x < w - radius; x++) {
      let keep = 1;
      for (let dy = -radius; dy <= radius && keep; dy++) {
        const row = (y + dy) * w;
        for (let dx = -radius; dx <= radius; dx++) {
          if (mask[row + x + dx] === 0) {
            keep = 0;
            break;
          }
        }
      }
      out[y * w + x] = keep;
    }
  }
  return out;
}

function dilate(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      let found = 0;
      for (let yy = y0; yy <= y1 && !found; yy++) {
        const row = yy * w;
        for (let xx = x0; xx <= x1; xx++) {
          if (mask[row + xx] === 1) {
            found = 1;
            break;
          }
        }
      }
      out[y * w + x] = found;
    }
  }
  return out;
}

/**
 * Keeps only the largest 4-connected foreground component.
 * Instantly wipes out all detached blotches, floating specs, and side smudges.
 */
function keepLargestComponent(mask: Uint8Array, w: number, h: number): {
  clean: Uint8Array;
  area: number;
} {
  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let bestLabel = -1;
  let bestArea = 0;
  const labels = new Int32Array(w * h);
  let currentLabel = 1;

  for (let i = 0; i < w * h; i++) {
    if (mask[i] === 0 || visited[i]) continue;
    let sp = 0;
    let area = 0;
    stack[sp++] = i;
    visited[i] = 1;
    labels[i] = currentLabel;

    while (sp > 0) {
      const pos = stack[--sp];
      area++;
      const x = pos % w;
      const y = (pos - x) / w;

      if (x > 0 && mask[pos - 1] && !visited[pos - 1]) {
        visited[pos - 1] = 1;
        labels[pos - 1] = currentLabel;
        stack[sp++] = pos - 1;
      }
      if (x < w - 1 && mask[pos + 1] && !visited[pos + 1]) {
        visited[pos + 1] = 1;
        labels[pos + 1] = currentLabel;
        stack[sp++] = pos + 1;
      }
      if (y > 0 && mask[pos - w] && !visited[pos - w]) {
        visited[pos - w] = 1;
        labels[pos - w] = currentLabel;
        stack[sp++] = pos - w;
      }
      if (y < h - 1 && mask[pos + w] && !visited[pos + w]) {
        visited[pos + w] = 1;
        labels[pos + w] = currentLabel;
        stack[sp++] = pos + w;
      }
    }

    if (area > bestArea) {
      bestArea = area;
      bestLabel = currentLabel;
    }
    currentLabel++;
  }

  const clean = new Uint8Array(w * h);
  if (bestLabel > 0) {
    for (let i = 0; i < w * h; i++) {
      if (labels[i] === bestLabel) clean[i] = 1;
    }
  }
  return { clean, area: bestArea };
}

/**
 * Flood-fill interior holes inside the largest component so dark text, QR codes,
 * and portrait photos inside a document sheet never break the silhouette.
 */
function fillInteriorHoles(mask: Uint8Array, w: number, h: number): Uint8Array {
  const outside = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;

  const push = (idx: number) => {
    if (mask[idx] === 0 && !outside[idx]) {
      outside[idx] = 1;
      stack[sp++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + (w - 1));
  }

  while (sp > 0) {
    const pos = stack[--sp];
    const x = pos % w;
    const y = (pos - x) / w;
    if (x > 0) push(pos - 1);
    if (x < w - 1) push(pos + 1);
    if (y > 0) push(pos - w);
    if (y < h - 1) push(pos + w);
  }

  const filled = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    filled[i] = outside[i] ? 0 : 1;
  }
  return filled;
}

/* -------------------------------------------------------------------------- */
/*                       Geometry & Line Regression Helpers                   */
/* -------------------------------------------------------------------------- */

function convexHull(pts: Point2D[]): Point2D[] {
  if (pts.length <= 3) return pts;
  const sorted = [...pts].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function findMinAreaRectAngle(hull: Point2D[]): { angleRad: number; minX: number; maxX: number; minY: number; maxY: number } {
  let bestArea = Infinity;
  let best = { angleRad: 0, minX: 0, maxX: 0, minY: 0, maxY: 0 };

  // Test angles from -45° to +45° in 0.5° increments (fast & precise)
  for (let deg = -45; deg <= 45; deg += 0.5) {
    const rad = (deg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of hull) {
      const rx = p.x * c - p.y * s;
      const ry = p.x * s + p.y * c;
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
    }
    const area = (maxX - minX) * (maxY - minY);
    if (area < bestArea) {
      bestArea = area;
      best = { angleRad: rad, minX, maxX, minY, maxY };
    }
  }
  return best;
}

/**
 * Outlier-resistant line fit using iterative trimmed least squares:
 * Given 1D samples (t, v) representing a near-horizontal edge v = a*t + b,
 * repeatedly drops the farthest residual points so protruding dark smudges/tabs
 * touching a document edge do NOT pull the detected line off the true straight edge!
 */
function robustFitLine(samples: { t: number; v: number }[]): { a: number; b: number } | null {
  if (samples.length < 2) return null;
  let active = samples;

  for (let iter = 0; iter < 3 && active.length >= 6; iter++) {
    let st = 0;
    let sv = 0;
    let stt = 0;
    let stv = 0;
    const n = active.length;
    for (const p of active) {
      st += p.t;
      sv += p.v;
      stt += p.t * p.t;
      stv += p.t * p.v;
    }
    const denom = n * stt - st * st;
    if (Math.abs(denom) < 1e-6) break;
    const a = (n * stv - st * sv) / denom;
    const b = (sv - a * st) / n;

    // Keep inner 70% closest residuals (trims jagged corner patches/smudges)
    const residuals = active.map((p) => ({ p, r: Math.abs(p.v - (a * p.t + b)) }));
    residuals.sort((u, v) => u.r - v.r);
    const keepCount = Math.max(4, Math.floor(residuals.length * 0.72));
    active = residuals.slice(0, keepCount).map((x) => x.p);
  }

  let st = 0;
  let sv = 0;
  let stt = 0;
  let stv = 0;
  const n = active.length;
  for (const p of active) {
    st += p.t;
    sv += p.v;
    stt += p.t * p.t;
    stv += p.t * p.v;
  }
  const denom = n * stt - st * st;
  if (Math.abs(denom) < 1e-6) return { a: 0, b: sv / n };
  const a = (n * stv - st * sv) / denom;
  const b = (sv - a * st) / n;
  return { a, b };
}

function intersectLines(
  l1: { A: number; B: number; C: number },
  l2: { A: number; B: number; C: number }
): Point2D | null {
  const det = l1.A * l2.B - l2.A * l1.B;
  if (Math.abs(det) < 1e-6) return null;
  return {
    x: (l2.B * l1.C - l1.B * l2.C) / det,
    y: (l1.A * l2.C - l2.A * l1.C) / det,
  };
}

/**
 * Orders 4 arbitrary points into canonical [TL, TR, BR, BL].
 */
export function orderQuadCorners(pts: Point2D[]): DocumentQuad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;

  // Sort clockwise around centroid
  const sorted = [...pts].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
  );

  // Pick top-left as the point minimizing (x + y)
  let tlIdx = 0;
  let minSum = Infinity;
  for (let i = 0; i < 4; i++) {
    const s = sorted[i].x + sorted[i].y;
    if (s < minSum) {
      minSum = s;
      tlIdx = i;
    }
  }

  return {
    tl: sorted[tlIdx],
    tr: sorted[(tlIdx + 1) % 4],
    br: sorted[(tlIdx + 2) % 4],
    bl: sorted[(tlIdx + 3) % 4],
  };
}

/* -------------------------------------------------------------------------- */
/*                     Smart Document Boundary Segmentation                   */
/* -------------------------------------------------------------------------- */

function buildPaperMask(
  data: Uint8ClampedArray,
  w: number,
  h: number
): Uint8Array {
  const total = w * h;
  const mask = new Uint8Array(total);

  // Detect if image has significant transparent/white erased background
  let transparentCount = 0;
  let pureWhiteEdgeCount = 0;
  let edgeSamples = 0;

  for (let x = 0; x < w; x += 2) {
    for (const y of [1, h - 2]) {
      const idx = (y * w + x) * 4;
      edgeSamples++;
      if (data[idx + 3] < 40) transparentCount++;
      else if (data[idx] > 246 && data[idx + 1] > 246 && data[idx + 2] > 246) pureWhiteEdgeCount++;
    }
  }
  for (let y = 0; y < h; y += 2) {
    for (const x of [1, w - 2]) {
      const idx = (y * w + x) * 4;
      edgeSamples++;
      if (data[idx + 3] < 40) transparentCount++;
      else if (data[idx] > 246 && data[idx + 1] > 246 && data[idx + 2] > 246) pureWhiteEdgeCount++;
    }
  }

  const hasErasedOrWhiteBackdrop =
    transparentCount > edgeSamples * 0.2 || pureWhiteEdgeCount > edgeSamples * 0.35;

  if (hasErasedOrWhiteBackdrop) {
    // Paper-isolation mask: keeps neutral/light paper pixels & thin printed stripes,
    // while explicitly rejecting transparent background, dark brown/maroon/shadow blotches!
    for (let i = 0; i < total; i++) {
      const p = i * 4;
      const a = data[p + 3];
      if (a < 100) continue;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];

      // Pure white backdrop from already-flattened Magic Eraser export
      if (transparentCount < edgeSamples * 0.05 && r > 248 && g > 248 && b > 248) {
        continue;
      }

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      // Reject dark murky maroon/brown/black shadows left behind outside the paper
      const isPaperNeutral = lum >= 132 && sat <= 0.32;
      // Also allow bright/saturated color bands inside document (like saffron/green headers)
      const isBrightInk = lum >= 95 && sat > 0.32 && !(r > g * 1.45 && b < 75 && lum < 128);
      if (isPaperNeutral || isBrightInk) {
        mask[i] = 1;
      }
    }
  } else {
    // Raw camera photo on table/desk/hand: sample average border color + luminance
    let bgR = 0;
    let bgG = 0;
    let bgB = 0;
    let bgLumSum = 0;
    let cnt = 0;
    const sample = (x: number, y: number) => {
      const p = (y * w + x) * 4;
      bgR += data[p];
      bgG += data[p + 1];
      bgB += data[p + 2];
      bgLumSum += 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      cnt++;
    };
    for (let x = 0; x < w; x += 3) {
      sample(x, 2);
      sample(x, h - 3);
    }
    for (let y = 0; y < h; y += 3) {
      sample(2, y);
      sample(w - 3, y);
    }
    bgR /= cnt;
    bgG /= cnt;
    bgB /= cnt;
    const bgLum = bgLumSum / cnt;

    for (let i = 0; i < total; i++) {
      const p = i * 4;
      if (data[p + 3] < 80) continue;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB);

      if (dist > 34 || (bgLum < 165 && lum > bgLum + 26 && sat < 0.35)) {
        mask[i] = 1;
      }
    }
  }

  return mask;
}

/**
 * Automatically detects the exact 4-corner quadrilateral of a tilted/skewed document
 * inside a canvas (handles both raw photos AND messy partially-erased images!).
 */
export function autoDetectDocumentQuad(source: HTMLCanvasElement): ScanDetectionResult {
  const maxWork = 380;
  const scale = Math.min(1, maxWork / Math.max(source.width, source.height));
  const w = Math.max(40, Math.round(source.width * scale));
  const h = Math.max(40, Math.round(source.height * scale));

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d')!;
  ctx.drawImage(source, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  // Step 1: Candidate paper mask
  const rawMask = buildPaperMask(data, w, h);

  // Step 2: Morphological Opening (removes jagged brown/red spikes & speckles)
  //         then Closing (bridges small dark text lines touching paper border)
  const opened = dilate(erode(rawMask, w, h, 2), w, h, 2);
  const { clean: mainComp, area: compArea } = keepLargestComponent(opened, w, h);

  // Fallback if segmentation failed to find a meaningful document region
  if (compArea < w * h * 0.08) {
    return {
      quad: {
        tl: { x: 0, y: 0 },
        tr: { x: source.width, y: 0 },
        br: { x: source.width, y: source.height },
        bl: { x: 0, y: source.height },
      },
      angleDeg: 0,
      confidence: 0,
      removedAreaPct: 0,
    };
  }

  const filled = fillInteriorHoles(mainComp, w, h);

  // Step 3: Collect boundary pixels of the clean document silhouette
  const boundary: Point2D[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (filled[i] === 0) continue;
      if (
        filled[i - 1] === 0 ||
        filled[i + 1] === 0 ||
        filled[i - w] === 0 ||
        filled[i + w] === 0
      ) {
        boundary.push({ x, y });
      }
    }
  }

  const hull = convexHull(boundary);
  const rect = findMinAreaRectAngle(hull);
  const cosA = Math.cos(rect.angleRad);
  const sinA = Math.sin(rect.angleRad);

  // Step 4: Rotate boundary points into minAreaRect frame and fit 4 robust straight lines
  const rW = rect.maxX - rect.minX;
  const rH = rect.maxY - rect.minY;
  const bandX = Math.max(4, rW * 0.08);
  const bandY = Math.max(4, rH * 0.08);

  // For each column / row strip, record the outermost paper edge point to dodge interior holes
  const topMap = new Map<number, number>();
  const botMap = new Map<number, number>();
  const leftMap = new Map<number, number>();
  const rightMap = new Map<number, number>();

  for (const p of boundary) {
    const rx = p.x * cosA - p.y * sinA;
    const ry = p.x * sinA + p.y * cosA;
    const nx = (rx - rect.minX) / rW;
    const ny = (ry - rect.minY) / rH;

    // Exclude extreme 12% near corners so rounded corners / smudges don't tilt the edge line
    if (nx > 0.12 && nx < 0.88) {
      const bx = Math.round(rx);
      if (ry - rect.minY < bandY * 1.6) {
        const prev = topMap.get(bx);
        if (prev === undefined || ry < prev) topMap.set(bx, ry);
      }
      if (rect.maxY - ry < bandY * 1.6) {
        const prev = botMap.get(bx);
        if (prev === undefined || ry > prev) botMap.set(bx, ry);
      }
    }
    if (ny > 0.12 && ny < 0.88) {
      const by = Math.round(ry);
      if (rx - rect.minX < bandX * 1.6) {
        const prev = leftMap.get(by);
        if (prev === undefined || rx < prev) leftMap.set(by, rx);
      }
      if (rect.maxX - rx < bandX * 1.6) {
        const prev = rightMap.get(by);
        if (prev === undefined || rx > prev) rightMap.set(by, rx);
      }
    }
  }

  const topSamples = Array.from(topMap.entries()).map(([t, v]) => ({ t, v }));
  const botSamples = Array.from(botMap.entries()).map(([t, v]) => ({ t, v }));
  const leftSamples = Array.from(leftMap.entries()).map(([t, v]) => ({ t, v }));
  const rightSamples = Array.from(rightMap.entries()).map(([t, v]) => ({ t, v }));

  const topFit = robustFitLine(topSamples) ?? { a: 0, b: rect.minY };
  const botFit = robustFitLine(botSamples) ?? { a: 0, b: rect.maxY };
  const leftFit = robustFitLine(leftSamples) ?? { a: 0, b: rect.minX };
  const rightFit = robustFitLine(rightSamples) ?? { a: 0, b: rect.maxX };

  // Convert lines into Ax + By = C in rotated space
  // Horizontal: ry = a*rx + b  => (-a)*rx + (1)*ry = b
  // Vertical:   rx = a*ry + b  => (1)*rx + (-a)*ry = b
  const lTop = { A: -topFit.a, B: 1, C: topFit.b };
  const lBot = { A: -botFit.a, B: 1, C: botFit.b };
  const lLeft = { A: 1, B: -leftFit.a, C: leftFit.b };
  const lRight = { A: 1, B: -rightFit.a, C: rightFit.b };

  const rawCorners = [
    intersectLines(lTop, lLeft) ?? { x: rect.minX, y: rect.minY },
    intersectLines(lTop, lRight) ?? { x: rect.maxX, y: rect.minY },
    intersectLines(lBot, lRight) ?? { x: rect.maxX, y: rect.maxY },
    intersectLines(lBot, lLeft) ?? { x: rect.minX, y: rect.maxY },
  ];

  // Un-rotate back to original canvas coordinates & clamp
  const invC = Math.cos(-rect.angleRad);
  const invS = Math.sin(-rect.angleRad);
  const fullCorners: Point2D[] = rawCorners.map((p) => {
    const ox = (p.x * invC - p.y * invS) / scale;
    const oy = (p.x * invS + p.y * invC) / scale;
    return {
      x: Math.max(0, Math.min(source.width, ox)),
      y: Math.max(0, Math.min(source.height, oy)),
    };
  });

  const quad = orderQuadCorners(fullCorners);

  // Subtle inward trim (1% max, ~2-4px) to eliminate any faint residual halo line on the border
  const center = {
    x: (quad.tl.x + quad.tr.x + quad.br.x + quad.bl.x) / 4,
    y: (quad.tl.y + quad.tr.y + quad.br.y + quad.bl.y) / 4,
  };
  const inset = 0.008;
  const pullIn = (p: Point2D): Point2D => ({
    x: Math.max(0, Math.min(source.width, p.x + (center.x - p.x) * inset)),
    y: Math.max(0, Math.min(source.height, p.y + (center.y - p.y) * inset)),
  });
  const tightQuad: DocumentQuad = {
    tl: pullIn(quad.tl),
    tr: pullIn(quad.tr),
    br: pullIn(quad.br),
    bl: pullIn(quad.bl),
  };

  const angleDeg = Number(
    ((Math.atan2(tightQuad.tr.y - tightQuad.tl.y, tightQuad.tr.x - tightQuad.tl.x) * 180) / Math.PI).toFixed(2)
  );
  const quadArea = Math.abs(
    0.5 *
      ((tightQuad.tl.x * tightQuad.tr.y - tightQuad.tr.x * tightQuad.tl.y) +
        (tightQuad.tr.x * tightQuad.br.y - tightQuad.br.x * tightQuad.tr.y) +
        (tightQuad.br.x * tightQuad.bl.y - tightQuad.bl.x * tightQuad.br.y) +
        (tightQuad.bl.x * tightQuad.tl.y - tightQuad.tl.x * tightQuad.bl.y))
  );
  const removedAreaPct = Math.max(
    0,
    Math.min(99, Math.round(100 - (quadArea / (source.width * source.height)) * 100))
  );

  return {
    quad: tightQuad,
    angleDeg,
    confidence: Math.min(1, compArea / (w * h * 0.5)),
    removedAreaPct,
  };
}

/* -------------------------------------------------------------------------- */
/*                  Exact 3×3 Homography & Perspective Warp                   */
/* -------------------------------------------------------------------------- */

function solveLinear8(A: number[][], b: number[]): number[] {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    // Partial pivot
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    const tmp = M[col];
    M[col] = M[pivot];
    M[pivot] = tmp;

    const div = M[col][col];
    if (Math.abs(div) < 1e-10) continue;
    for (let j = col; j <= n; j++) M[col][j] /= div;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) M[row][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

function computeHomography(src: Point2D[], dst: Point2D[]): number[] {
  // Maps dst -> src so we can pull crisp bilinear samples directly
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const x = dst[i].x;
    const y = dst[i].y;
    const u = src[i].x;
    const v = src[i].y;
    A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -x * v, -y * v]);
    b.push(v);
  }
  const h = solveLinear8(A, b);
  return [...h, 1];
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Warps a 4-corner perspective document quad into a perfectly straight, flat,
 * border-free rectangular scan with bilinear interpolation.
 */
export function warpPerspectiveQuad(
  source: HTMLCanvasElement,
  quad: DocumentQuad
): HTMLCanvasElement {
  const { tl, tr, br, bl } = quad;
  const outW = Math.max(100, Math.round(Math.max(dist(tl, tr), dist(bl, br))));
  const outH = Math.max(100, Math.round(Math.max(dist(tl, bl), dist(tr, br))));

  const srcCtx = source.getContext('2d')!;
  const srcImg = srcCtx.getImageData(0, 0, source.width, source.height);
  const sData = srcImg.data;
  const sW = source.width;
  const sH = source.height;

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const dstCtx = out.getContext('2d')!;
  const dstImg = dstCtx.createImageData(outW, outH);
  const dData = dstImg.data;

  const H = computeHomography(
    [tl, tr, br, bl],
    [
      { x: 0, y: 0 },
      { x: outW - 1, y: 0 },
      { x: outW - 1, y: outH - 1 },
      { x: 0, y: outH - 1 },
    ]
  );

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const denom = H[6] * x + H[7] * y + 1;
      const sx = (H[0] * x + H[1] * y + H[2]) / denom;
      const sy = (H[3] * x + H[4] * y + H[5]) / denom;

      const dIdx = (y * outW + x) * 4;
      if (sx < 0 || sy < 0 || sx >= sW - 1 || sy >= sH - 1) {
        dData[dIdx] = 255;
        dData[dIdx + 1] = 255;
        dData[dIdx + 2] = 255;
        dData[dIdx + 3] = 255;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sW + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sW * 4;
      const i11 = i01 + 4;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const r = sData[i00] * w00 + sData[i10] * w10 + sData[i01] * w01 + sData[i11] * w11;
      const g = sData[i00 + 1] * w00 + sData[i10 + 1] * w10 + sData[i01 + 1] * w01 + sData[i11 + 1] * w11;
      const b = sData[i00 + 2] * w00 + sData[i10 + 2] * w10 + sData[i01 + 2] * w01 + sData[i11 + 2] * w11;
      const a = sData[i00 + 3] * w00 + sData[i10 + 3] * w10 + sData[i01 + 3] * w01 + sData[i11 + 3] * w11;

      // Composite transparent fringe cleanly onto pure white paper
      const alpha = a / 255;
      dData[dIdx] = Math.round(r * alpha + 255 * (1 - alpha));
      dData[dIdx + 1] = Math.round(g * alpha + 255 * (1 - alpha));
      dData[dIdx + 2] = Math.round(b * alpha + 255 * (1 - alpha));
      dData[dIdx + 3] = 255;
    }
  }

  dstCtx.putImageData(dstImg, 0, 0);
  return out;
}

/* -------------------------------------------------------------------------- */
/*                     Fine Deskew & Clean Scan Enhancement                   */
/* -------------------------------------------------------------------------- */

/**
 * Rotates a canvas by an arbitrary fine angle (degrees) and keeps crisp white fill.
 */
export function rotateCanvasFine(source: HTMLCanvasElement, angleDeg: number): HTMLCanvasElement {
  if (Math.abs(angleDeg) < 0.05) return source;
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const newW = Math.round(source.width * c + source.height * s);
  const newH = Math.round(source.width * s + source.height * c);

  const out = document.createElement('canvas');
  out.width = newW;
  out.height = newH;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, newW, newH);
  ctx.translate(newW / 2, newH / 2);
  ctx.rotate(rad);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return out;
}

/**
 * Cleans up leftover gray paper cast & brightens background to crisp pure white
 * while preserving ink colors (tricolor bands, stamps, QR codes, portraits).
 */
export function enhanceCleanScan(canvas: HTMLCanvasElement, strength = 0.65): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0);

  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;

  // Estimate bright paper white point from upper percentile luminance
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 16) {
    const lum = Math.min(255, Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]));
    hist[lum]++;
  }
  const totalSamples = Math.floor(d.length / 16);
  const target = totalSamples * 0.85;
  let acc = 0;
  let whitePoint = 225;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= target) {
      whitePoint = Math.max(175, v);
      break;
    }
  }

  const gain = 255 / whitePoint;
  const mix = Math.max(0, Math.min(1, strength));

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];

    const sr = Math.min(255, r * gain);
    const sg = Math.min(255, g * gain);
    const sb = Math.min(255, b * gain);

    // Subtle S-curve contrast lift on shadows/text without clipping colored ink
    const nr = r + (sr - r) * mix;
    const ng = g + (sg - g) * mix;
    const nb = b + (sb - b) * mix;

    d[i] = Math.round(Math.max(0, Math.min(255, nr)));
    d[i + 1] = Math.round(Math.max(0, Math.min(255, ng)));
    d[i + 2] = Math.round(Math.max(0, Math.min(255, nb)));
  }

  ctx.putImageData(img, 0, 0);
  return out;
}

/**
 * Unsharp Mask Sharpening (pure TypeScript):
 * Crisp-sharpens blurry WhatsApp photos, small text, and QR codes.
 */
export function sharpenCanvas(canvas: HTMLCanvasElement, amount = 0.65): HTMLCanvasElement {
  if (amount <= 0.01) return canvas;
  const w = canvas.width;
  const h = canvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0);

  const srcImg = ctx.getImageData(0, 0, w, h);
  const dstImg = ctx.createImageData(w, h);
  const s = srcImg.data;
  const d = dstImg.data;
  const k = Math.max(0, Math.min(2.0, amount));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        d[i] = s[i];
        d[i + 1] = s[i + 1];
        d[i + 2] = s[i + 2];
        d[i + 3] = s[i + 3];
        continue;
      }

      const up = i - w * 4;
      const dn = i + w * 4;
      const lt = i - 4;
      const rt = i + 4;

      for (let c = 0; c < 3; c++) {
        const blur = (s[i + c] * 4 + s[up + c] + s[dn + c] + s[lt + c] + s[rt + c]) / 8;
        const val = s[i + c] + k * (s[i + c] - blur);
        d[i + c] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      }
      d[i + 3] = s[i + 3];
    }
  }

  ctx.putImageData(dstImg, 0, 0);
  return out;
}

/**
 * 1-Click Auto Document Color, Shadow & Clarity Correction:
 * 1. Estimates local illumination (16x16 grid 85th-percentile paper white) so very dark
 *    shadows & uneven phone lighting become uniform crisp white.
 * 2. Applies ink contrast curve & color preservation (or crisp B&W mode).
 * 3. Applies unsharp mask sharpening to clarify blurry text & QR codes.
 */
export function autoCorrectDocument(
  canvas: HTMLCanvasElement,
  mode: 'magic_color' | 'bw_crisp' = 'magic_color',
  sharpness = 0.85
): HTMLCanvasElement {
  const w = canvas.width;
  const h = canvas.height;
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0);

  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;

  // Step 1: Local Illumination Grid (16x16 blocks) -> removes heavy shadows & dark casts
  const gridN = 16;
  const bgR = new Float32Array(gridN * gridN);
  const bgG = new Float32Array(gridN * gridN);
  const bgB = new Float32Array(gridN * gridN);

  for (let gy = 0; gy < gridN; gy++) {
    const y0 = Math.floor((gy * h) / gridN);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * h) / gridN));
    for (let gx = 0; gx < gridN; gx++) {
      const x0 = Math.floor((gx * w) / gridN);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * w) / gridN));

      // Collect sampled pixels in this block and pick ~88th percentile brightest neutral pixel
      const samples: { lum: number; r: number; g: number; b: number }[] = [];
      const stepY = Math.max(1, Math.floor((y1 - y0) / 14));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 14));
      for (let y = y0; y < y1; y += stepY) {
        for (let x = x0; x < x1; x += stepX) {
          const idx = (y * w + x) * 4;
          const r = d[idx];
          const g = d[idx + 1];
          const b = d[idx + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          samples.push({ lum, r, g, b });
        }
      }
      samples.sort((a, b) => a.lum - b.lum);
      const pick = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.88))];
      const gi = gy * gridN + gx;
      // Floor at 55 so extreme pitch-black shadows don't blow out noise
      bgR[gi] = Math.max(55, pick?.r ?? 220);
      bgG[gi] = Math.max(55, pick?.g ?? 220);
      bgB[gi] = Math.max(55, pick?.b ?? 220);
    }
  }

  // Smooth the 16x16 illumination grid once (3x3 box) to prevent any block seams
  const smoothGrid = (arr: Float32Array) => {
    const out = new Float32Array(arr.length);
    for (let gy = 0; gy < gridN; gy++) {
      for (let gx = 0; gx < gridN; gx++) {
        let sum = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const ny = gy + dy;
            const nx = gx + dx;
            if (ny >= 0 && ny < gridN && nx >= 0 && nx < gridN) {
              sum += arr[ny * gridN + nx];
              cnt++;
            }
          }
        }
        out[gy * gridN + gx] = sum / cnt;
      }
    }
    return out;
  };

  const sBgR = smoothGrid(bgR);
  const sBgG = smoothGrid(bgG);
  const sBgB = smoothGrid(bgB);

  // Step 2: Bilinear local white-balance division + crisp ink contrast curve
  for (let y = 0; y < h; y++) {
    const fy = ((y + 0.5) / h) * gridN - 0.5;
    const y0 = Math.max(0, Math.min(gridN - 1, Math.floor(fy)));
    const y1 = Math.max(0, Math.min(gridN - 1, y0 + 1));
    const ty = Math.max(0, Math.min(1, fy - y0));

    for (let x = 0; x < w; x++) {
      const fx = ((x + 0.5) / w) * gridN - 0.5;
      const x0 = Math.max(0, Math.min(gridN - 1, Math.floor(fx)));
      const x1 = Math.max(0, Math.min(gridN - 1, x0 + 1));
      const tx = Math.max(0, Math.min(1, fx - x0));

      const i00 = y0 * gridN + x0;
      const i10 = y0 * gridN + x1;
      const i01 = y1 * gridN + x0;
      const i11 = y1 * gridN + x1;

      const localR =
        (sBgR[i00] * (1 - tx) + sBgR[i10] * tx) * (1 - ty) +
        (sBgR[i01] * (1 - tx) + sBgR[i11] * tx) * ty;
      const localG =
        (sBgG[i00] * (1 - tx) + sBgG[i10] * tx) * (1 - ty) +
        (sBgG[i01] * (1 - tx) + sBgG[i11] * tx) * ty;
      const localB =
        (sBgB[i00] * (1 - tx) + sBgB[i10] * tx) * (1 - ty) +
        (sBgB[i01] * (1 - tx) + sBgB[i11] * tx) * ty;

      const idx = (y * w + x) * 4;
      let r = Math.min(255, (d[idx] / localR) * 255);
      let g = Math.min(255, (d[idx + 1] / localG) * 255);
      let b = Math.min(255, (d[idx + 2] / localB) * 255);

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;

      if (mode === 'bw_crisp') {
        // High-contrast crisp B&W scan
        const v = lum > 205 ? 255 : lum < 120 ? Math.max(0, lum * 0.55) : ((lum - 120) / 85) * 255;
        r = g = b = v;
      } else {
        // Magic Color Scan: snap near-white paper to pure 255, deepen dark ink, boost color ink slightly
        if (lum > 218 && sat < 0.16) {
          r = g = b = 255;
        } else {
          // Mild S-curve contrast + 12% saturation lift for colored stamps/headers
          const norm = (v: number) => {
            const n = v / 255;
            const c = n < 0.5 ? Math.pow(n * 2, 1.25) / 2 : 1 - Math.pow((1 - n) * 2, 1.25) / 2;
            return Math.max(0, Math.min(255, c * 255));
          };
          r = norm(r);
          g = norm(g);
          b = norm(b);
          const l2 = 0.299 * r + 0.587 * g + 0.114 * b;
          r = Math.max(0, Math.min(255, l2 + (r - l2) * 1.15));
          g = Math.max(0, Math.min(255, l2 + (g - l2) * 1.15));
          b = Math.max(0, Math.min(255, l2 + (b - l2) * 1.15));
        }
      }

      d[idx] = Math.round(r);
      d[idx + 1] = Math.round(g);
      d[idx + 2] = Math.round(b);
    }
  }

  ctx.putImageData(img, 0, 0);

  // Step 3: Unsharp mask sharpening
  return sharpenCanvas(tmp, sharpness);
}

/**
 * Deletes small detached orphan pixel islands left over after Magic Eraser
 * background removal (e.g., floating maroon dots, dust, edge blotches).
 */
export function removeStrayIslands(canvas: HTMLCanvasElement, minAreaRatio = 0.015): number {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.getImageData(0, 0, width, height);
  const d = img.data;

  const total = width * height;
  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);
  const minPixels = Math.max(50, Math.round(total * minAreaRatio));
  let removed = 0;

  for (let i = 0; i < total; i++) {
    if (visited[i] || d[i * 4 + 3] < 40) continue;

    // Collect component indices
    const comp: number[] = [];
    let sp = 0;
    stack[sp++] = i;
    visited[i] = 1;

    while (sp > 0) {
      const pos = stack[--sp];
      comp.push(pos);
      const x = pos % width;
      const y = (pos - x) / width;

      if (x > 0 && !visited[pos - 1] && d[(pos - 1) * 4 + 3] >= 40) {
        visited[pos - 1] = 1;
        stack[sp++] = pos - 1;
      }
      if (x < width - 1 && !visited[pos + 1] && d[(pos + 1) * 4 + 3] >= 40) {
        visited[pos + 1] = 1;
        stack[sp++] = pos + 1;
      }
      if (y > 0 && !visited[pos - width] && d[(pos - width) * 4 + 3] >= 40) {
        visited[pos - width] = 1;
        stack[sp++] = pos - width;
      }
      if (y < height - 1 && !visited[pos + width] && d[(pos + width) * 4 + 3] >= 40) {
        visited[pos + width] = 1;
        stack[sp++] = pos + width;
      }
    }

    if (comp.length < minPixels) {
      for (const pos of comp) {
        d[pos * 4 + 3] = 0;
      }
      removed += comp.length;
    }
  }

  ctx.putImageData(img, 0, 0);
  return removed;
}
