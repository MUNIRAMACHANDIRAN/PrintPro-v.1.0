/**
 * Dual-Engine Studio Portrait Background Removal
 * 1) Primary AI Neural Segmentation via @imgly/background-removal (studio-quality hair, ears,
 *    and white-shirt-on-white-background preservation, runs 100% locally in the browser).
 * 2) Instant Offline Edge-Aware Portrait Fallback: only floods from top/left/right borders
 *    (never bottom torso/shirt!) and halts at subtle Sobel shoulder/collar edges.
 */

export interface AIProgressUpdate {
  stage: string;
  percent: number;
}

export async function removeBackgroundAI(
  source: HTMLCanvasElement | string,
  onProgress?: (update: AIProgressUpdate) => void
): Promise<string> {
  onProgress?.({ stage: 'Loading AI segmentation engine…', percent: 5 });

  // Dynamic import keeps initial app bundle small & super fast
  const { removeBackground } = await import('@imgly/background-removal');

  let input: Blob | string;
  if (typeof source === 'string') {
    input = source;
  } else {
    input = await new Promise<Blob>((resolve, reject) => {
      source.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to read canvas image'))),
        'image/png'
      );
    });
  }

  const resultBlob = await removeBackground(input, {
    model: 'isnet_fp16',
    output: { format: 'image/png', quality: 0.95 },
    progress: (key: string, current: number, total: number) => {
      const pct = total > 0 ? Math.min(98, Math.round((current / total) * 100)) : 30;
      const friendly = key.includes('fetch')
        ? `Downloading AI model… ${pct}%`
        : key.includes('compute')
        ? `Separating person & shirt cleanly… ${pct}%`
        : `Processing portrait… ${pct}%`;
      onProgress?.({ stage: friendly, percent: pct });
    },
  });

  onProgress?.({ stage: 'Finalizing cutout…', percent: 100 });

  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to encode AI cutout'));
    reader.readAsDataURL(resultBlob);
  });
}

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const rMean = (r1 + r2) * 0.5;
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db
  );
}

/**
 * Instant Offline Edge-Aware Portrait Cutout:
 * - Protects the bottom torso/white shirt by NOT seeding from the bottom edge.
 * - Uses gradient edge barrier (Sobel magnitude) so flood-fill stops cleanly at shoulders,
 *   ears, and collar lines even when shirt color is similar to background color!
 * - Applies smooth 1-2px alpha feathering along cutout boundary.
 */
export function removePortraitBackgroundSmart(
  canvas: HTMLCanvasElement,
  tolerance = 26,
  edgeStopStrength = 22
): number {
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const total = w * h;

  // Step 1: Compute Sobel gradient magnitude (detects faint shoulder/collar/hair edges!)
  const lum = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    lum[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
  }
  const grad = new Float32Array(total);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx =
        -lum[i - w - 1] + lum[i - w + 1] -
        2 * lum[i - 1] + 2 * lum[i + 1] -
        lum[i + w - 1] + lum[i + w + 1];
      const gy =
        -lum[i - w - 1] - 2 * lum[i - w] - lum[i - w + 1] +
        lum[i + w - 1] + 2 * lum[i + w] + lum[i + w + 1];
      grad[i] = Math.hypot(gx, gy) * 0.25;
    }
  }

  // Step 2: Sample dominant backdrop color from TOP + upper LEFT/RIGHT edges ONLY (skip bottom shirt!)
  const seeds: number[] = [];
  const bgSamples: [number, number, number][] = [];

  for (let x = 2; x < w - 2; x += Math.max(2, Math.floor(w / 18))) {
    const idx = 2 * w + x;
    seeds.push(idx);
    bgSamples.push([d[idx * 4], d[idx * 4 + 1], d[idx * 4 + 2]]);
  }
  // Left & right edges down to 82% height (leave bottom shoulders protected!)
  const maxSideY = Math.floor(h * 0.82);
  for (let y = 2; y < maxSideY; y += Math.max(2, Math.floor(h / 18))) {
    const lIdx = y * w + 2;
    const rIdx = y * w + (w - 3);
    seeds.push(lIdx, rIdx);
    bgSamples.push(
      [d[lIdx * 4], d[lIdx * 4 + 1], d[lIdx * 4 + 2]],
      [d[rIdx * 4], d[rIdx * 4 + 1], d[rIdx * 4 + 2]]
    );
  }

  // Median-like mean of upper-edge backdrop color
  let bgR = 0, bgG = 0, bgB = 0;
  for (const [r, g, b] of bgSamples) {
    bgR += r;
    bgG += g;
    bgB += b;
  }
  bgR /= Math.max(1, bgSamples.length);
  bgG /= Math.max(1, bgSamples.length);
  bgB /= Math.max(1, bgSamples.length);

  // Lower threshold slightly inside the lower-center torso protection zone (protects white shirts!)
  const baseMaxDist = (tolerance / 100) * 230;
  const barrier = Math.max(8, edgeStopStrength);

  const visited = new Uint8Array(total);
  const bgMask = new Uint8Array(total);
  const stack = new Int32Array(total);
  let sp = 0;

  for (const sIdx of seeds) {
    if (visited[sIdx] || d[sIdx * 4 + 3] < 20) continue;
    const distToBg = colorDist(d[sIdx * 4], d[sIdx * 4 + 1], d[sIdx * 4 + 2], bgR, bgG, bgB);
    if (distToBg <= baseMaxDist * 1.15) {
      visited[sIdx] = 1;
      stack[sp++] = sIdx;
    }
  }

  let erased = 0;
  while (sp > 0) {
    const pos = stack[--sp];
    const x = pos % w;
    const y = (pos - x) / w;
    const p = pos * 4;

    if (d[p + 3] < 15) continue;

    // Protect central lower chest/shirt zone where white shirts blend into white walls
    const nx = x / w;
    const ny = y / h;
    const inTorsoProtect = ny > 0.62 && nx > 0.24 && nx < 0.76;
    if (inTorsoProtect) continue;

    const dist = colorDist(d[p], d[p + 1], d[p + 2], bgR, bgG, bgB);
    if (dist > baseMaxDist) continue;

    // Mark as background
    bgMask[pos] = 1;
    erased++;

    // Stop propagating further inward when crossing a visible shoulder/hair/ear edge!
    if (grad[pos] > barrier) continue;

    const neighbors = [
      x > 0 ? pos - 1 : -1,
      x < w - 1 ? pos + 1 : -1,
      y > 0 ? pos - w : -1,
      y < h - 1 ? pos + w : -1,
    ];
    for (const nb of neighbors) {
      if (nb >= 0 && !visited[nb]) {
        visited[nb] = 1;
        stack[sp++] = nb;
      }
    }
  }

  // Apply transparent alpha with smooth 1-pixel edge feathering
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (bgMask[i]) {
        d[i * 4 + 3] = 0;
      } else if (x > 0 && x < w - 1 && y > 0 && y < h - 1) {
        const bgNeighbors =
          bgMask[i - 1] + bgMask[i + 1] + bgMask[i - w] + bgMask[i + w];
        if (bgNeighbors > 0) {
          d[i * 4 + 3] = Math.round(d[i * 4 + 3] * (1 - bgNeighbors * 0.16));
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return erased;
}
