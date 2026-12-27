import { ColorMode } from '../types/app';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { removeStrayIslands } from './documentScanner';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function renderPdfPages(file: File, scale = 2.0, maxPages = 10): Promise<string[]> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const pageCount = Math.min(pdf.numPages, maxPages);
  const pages: string[] = [];

  for (let i = 1; i <= pageCount; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    pages.push(canvas.toDataURL('image/png'));
  }

  return pages;
}

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Intelligent Auto-Crop: samples perimeter edge color and detects the tight
 * bounding box of non-background document content with tolerance & safety padding.
 */
export function detectAutoCropBounds(
  canvas: HTMLCanvasElement,
  tolerance = 28,
  padding = 6
): CropRect {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d')!;
  const data = ctx.getImageData(0, 0, width, height).data;

  // Sample average border color from 4 corners and mid-edges
  const sampleCoords = [
    [2, 2],
    [width - 3, 2],
    [2, height - 3],
    [width - 3, height - 3],
    [Math.floor(width / 2), 2],
    [Math.floor(width / 2), height - 3],
    [2, Math.floor(height / 2)],
    [width - 3, Math.floor(height / 2)],
  ];

  // Check if perimeter is primarily transparent (already partially erased)
  let transEdges = 0;
  for (const [sx, sy] of sampleCoords) {
    const idx = (Math.max(0, sy) * width + Math.max(0, sx)) * 4;
    if (data[idx + 3] < 40) transEdges++;
  }
  const hasTransparentBorder = transEdges >= 3;

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let opaqueSamples = 0;
  for (const [sx, sy] of sampleCoords) {
    const idx = (Math.max(0, sy) * width + Math.max(0, sx)) * 4;
    if (data[idx + 3] >= 40) {
      rSum += data[idx];
      gSum += data[idx + 1];
      bSum += data[idx + 2];
      opaqueSamples++;
    }
  }
  const bgR = opaqueSamples > 0 ? rSum / opaqueSamples : 255;
  const bgG = opaqueSamples > 0 ? gSum / opaqueSamples : 255;
  const bgB = opaqueSamples > 0 ? bSum / opaqueSamples : 255;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  const thresholdSq = tolerance * tolerance * 3;
  const step = Math.max(1, Math.floor(Math.min(width, height) / 450));

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const idx = (y * width + x) * 4;
      const a = data[idx + 3];
      if (a < 40) continue;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      if (hasTransparentBorder) {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
        // Reject leftover dark brown/maroon edge blotches when trimming erased scans
        if (lum < 120 && sat > 0.28) continue;
        found = true;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      } else {
        const dr = r - bgR;
        const dg = g - bgG;
        const db = b - bgB;
        if (dr * dr + dg * dg + db * db > thresholdSq) {
          found = true;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  if (!found || maxX <= minX + 10 || maxY <= minY + 10) {
    return { x: 0, y: 0, w: width, h: height };
  }

  const x = Math.max(0, minX - padding);
  const y = Math.max(0, minY - padding);
  const w = Math.min(width - x, maxX - minX + padding * 2);
  const h = Math.min(height - y, maxY - minY + padding * 2);

  return { x, y, w, h };
}

export function cropCanvas(source: HTMLCanvasElement, rect: CropRect): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(rect.w));
  out.height = Math.max(1, Math.round(rect.h));
  const ctx = out.getContext('2d')!;
  ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, out.width, out.height);
  return out;
}

export function applyColorModeAndAdjustments(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  colorMode: ColorMode,
  brightness = 0, // -100 to 100
  contrast = 0,   // -100 to 100
  saturation = 0  // -100 to 100
): void {
  if (colorMode === 'color' && brightness === 0 && contrast === 0 && saturation === 0) {
    return;
  }

  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;

  const bOffset = brightness * 2.55;
  const cFactor = (259 * (contrast + 255)) / (255 * (259 - contrast));
  const sFactor = 1 + saturation / 100;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;

    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];

    // Brightness + Contrast
    r = cFactor * (r + bOffset - 128) + 128;
    g = cFactor * (g + bOffset - 128) + 128;
    b = cFactor * (b + bOffset - 128) + 128;

    // Saturation
    if (saturation !== 0) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = lum + (r - lum) * sFactor;
      g = lum + (g - lum) * sFactor;
      b = lum + (b - lum) * sFactor;
    }

    if (colorMode === 'grayscale') {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = g = b = gray;
    } else if (colorMode === 'bw') {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      const bw = gray >= 138 ? 255 : 0;
      r = g = b = bw;
    }

    d[i] = Math.max(0, Math.min(255, r));
    d[i + 1] = Math.max(0, Math.min(255, g));
    d[i + 2] = Math.max(0, Math.min(255, b));
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Perceptual color distance (weighted RGB approximation of human eye sensitivity)
 */
function colorDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const rMean = (r1 + r2) * 0.5;
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr +
      4 * dg * dg +
      (2 + (255 - rMean) / 256) * db * db
  );
}

/**
 * Magic Eraser Object Flood-Fill:
 * Clicking on any object/region automatically selects and erases the connected
 * color region with optional anti-aliased edge feathering.
 */
export function magicEraseFloodFill(
  canvas: HTMLCanvasElement,
  startX: number,
  startY: number,
  tolerance = 32,
  feather = 2,
  contiguous = true
): number {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;

  const sx = Math.max(0, Math.min(width - 1, Math.floor(startX)));
  const sy = Math.max(0, Math.min(height - 1, Math.floor(startY)));
  const startIdx = (sy * width + sx) * 4;

  if (data[startIdx + 3] < 8) return 0;

  const targetR = data[startIdx];
  const targetG = data[startIdx + 1];
  const targetB = data[startIdx + 2];

  // Scale tolerance (1-100) into weighted perceptual RGB distance (max ~764)
  const maxDist = (tolerance / 100) * 320;
  const softBand = maxDist + Math.max(0, feather) * 14;
  let erasedPixels = 0;

  if (!contiguous) {
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      const dist = colorDistance(data[i], data[i + 1], data[i + 2], targetR, targetG, targetB);
      if (dist <= maxDist) {
        data[i + 3] = 0;
        erasedPixels++;
      } else if (feather > 0 && dist <= softBand) {
        const factor = (dist - maxDist) / (softBand - maxDist);
        data[i + 3] = Math.min(data[i + 3], Math.round(data[i + 3] * factor));
        erasedPixels++;
      }
    }
    ctx.putImageData(img, 0, 0);
    return erasedPixels;
  }

  const visited = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  let sp = 0;

  const startPos = sy * width + sx;
  stack[sp++] = startPos;
  visited[startPos] = 1;

  while (sp > 0) {
    const pos = stack[--sp];
    const x = pos % width;
    const y = (pos - x) / width;
    const i = pos * 4;

    if (data[i + 3] === 0) continue;
    const dist = colorDistance(data[i], data[i + 1], data[i + 2], targetR, targetG, targetB);

    if (dist <= maxDist) {
      data[i + 3] = 0;
      erasedPixels++;

      // Push 4-connected neighbors
      if (x > 0 && !visited[pos - 1]) {
        visited[pos - 1] = 1;
        stack[sp++] = pos - 1;
      }
      if (x < width - 1 && !visited[pos + 1]) {
        visited[pos + 1] = 1;
        stack[sp++] = pos + 1;
      }
      if (y > 0 && !visited[pos - width]) {
        visited[pos - width] = 1;
        stack[sp++] = pos - width;
      }
      if (y < height - 1 && !visited[pos + width]) {
        visited[pos + width] = 1;
        stack[sp++] = pos + width;
      }
    } else if (feather > 0 && dist <= softBand) {
      const factor = (dist - maxDist) / (softBand - maxDist);
      data[i + 3] = Math.min(data[i + 3], Math.round(data[i + 3] * factor));
      erasedPixels++;
    }
  }

  ctx.putImageData(img, 0, 0);
  return erasedPixels;
}

/**
 * Upgraded 1-Click Smart Auto Background Removal:
 * Samples densely along all 4 perimeter edges, removes connected outer backdrops,
 * then strips detached orphan speckles/blotches cleanly.
 */
export function autoRemoveBackground(
  canvas: HTMLCanvasElement,
  tolerance = 32,
  feather = 2
): number {
  const { width, height } = canvas;
  const seeds: [number, number][] = [];
  const steps = 8;

  for (let i = 0; i <= steps; i++) {
    const x = Math.max(2, Math.min(width - 3, Math.round((width * i) / steps)));
    const y = Math.max(2, Math.min(height - 3, Math.round((height * i) / steps)));
    seeds.push([x, 2]);
    seeds.push([x, height - 3]);
    seeds.push([2, y]);
    seeds.push([width - 3, y]);
  }

  let total = 0;
  for (const [x, y] of seeds) {
    total += magicEraseFloodFill(canvas, x, y, tolerance, feather, true);
  }

  // Strip detached floating specks/shadows left behind outside the main subject
  total += removeStrayIslands(canvas, 0.012);
  return total;
}

export function applyBrushEraseOrRestore(
  canvas: HTMLCanvasElement,
  originalImageData: ImageData,
  cx: number,
  cy: number,
  radius: number,
  mode: 'erase' | 'restore'
): void {
  const ctx = canvas.getContext('2d')!;
  const { width, height } = canvas;
  const r = Math.max(2, Math.round(radius));

  if (mode === 'erase') {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const grad = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, r);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    const x0 = Math.max(0, Math.floor(cx - r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const x1 = Math.min(width - 1, Math.ceil(cx + r));
    const y1 = Math.min(height - 1, Math.ceil(cy + r));
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    if (w <= 0 || h <= 0) return;

    const current = ctx.getImageData(x0, y0, w, h);
    const dst = current.data;
    const src = originalImageData.data;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r * r) {
          const dIdx = ((y - y0) * w + (x - x0)) * 4;
          const sIdx = (y * width + x) * 4;
          dst[dIdx] = src[sIdx];
          dst[dIdx + 1] = src[sIdx + 1];
          dst[dIdx + 2] = src[sIdx + 2];
          dst[dIdx + 3] = src[sIdx + 3];
        }
      }
    }
    ctx.putImageData(current, x0, y0);
  }
}
