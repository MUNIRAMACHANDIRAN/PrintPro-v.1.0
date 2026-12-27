/**
 * NEET Exam Photo & Signature Generator Utilities
 * - Encodes JPG/JPEG strictly within target KB bounds (10-300 KB for photo, 10-100 KB for signature).
 * - Uses binary search over JPEG quality, and valid JPEG COM (0xFF 0xFE) padding if a clean
 *   small-dimension image (like 275x118 signature) falls below the 10 KB minimum portal threshold.
 */

export interface JpegEncodeResult {
  blob: Blob;
  dataUrl: string;
  sizeBytes: number;
  sizeKb: number;
  quality: number;
  width: number;
  height: number;
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Failed to encode JPEG'))),
      'image/jpeg',
      quality
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read encoded JPEG'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Inserts a valid JPEG COM (comment) marker right after SOI (FF D8) to meet minimum KB
 * requirements without changing image pixels or dimensions.
 */
async function padJpegToMinBytes(blob: Blob, minBytes: number): Promise<Blob> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  if (buf.length >= minBytes || buf.length < 2 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return blob;
  }

  let remaining = minBytes - buf.length;
  const chunks: Uint8Array[] = [buf.slice(0, 2)];

  // Each COM segment can hold up to 65533 bytes of payload (length field = payload + 2)
  while (remaining > 4) {
    const payloadLen = Math.min(remaining - 4, 65000);
    const segLen = payloadLen + 2;
    const seg = new Uint8Array(4 + payloadLen);
    seg[0] = 0xff;
    seg[1] = 0xfe;
    seg[2] = (segLen >> 8) & 0xff;
    seg[3] = segLen & 0xff;
    seg.fill(0x20, 4); // spaces
    chunks.push(seg);
    remaining -= 4 + payloadLen;
  }

  chunks.push(buf.slice(2));
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return new Blob([out], { type: 'image/jpeg' });
}

export async function encodeJpegWithinSizeRange(
  sourceCanvas: HTMLCanvasElement,
  options: {
    minKb: number;
    maxKb: number;
    targetKb: number;
  }
): Promise<JpegEncodeResult> {
  const minBytes = Math.round(options.minKb * 1024);
  const maxBytes = Math.round(options.maxKb * 1024);
  const targetBytes = Math.max(minBytes, Math.min(maxBytes, Math.round(options.targetKb * 1024)));

  let workCanvas = sourceCanvas;
  let bestBlob = await canvasToJpegBlob(workCanvas, 0.92);
  let bestQuality = 0.92;

  // Binary search quality to get closest to targetBytes while <= maxBytes
  let lo = 0.05;
  let hi = 0.99;
  let foundUnderMax = false;

  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2;
    const blob = await canvasToJpegBlob(workCanvas, mid);
    if (blob.size <= maxBytes) {
      foundUnderMax = true;
      bestBlob = blob;
      bestQuality = mid;
      if (blob.size >= targetBytes) {
        // Close enough or slightly above target while still <= maxBytes
        hi = mid;
      } else {
        lo = mid;
      }
    } else {
      hi = mid;
    }
  }

  // If even quality 0.05 is larger than maxBytes, downscale slightly until it fits
  let scale = 0.9;
  while (!foundUnderMax && scale >= 0.35) {
    const scaled = document.createElement('canvas');
    scaled.width = Math.max(64, Math.round(sourceCanvas.width * scale));
    scaled.height = Math.max(64, Math.round(sourceCanvas.height * scale));
    const ctx = scaled.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, scaled.width, scaled.height);
    ctx.drawImage(sourceCanvas, 0, 0, scaled.width, scaled.height);
    workCanvas = scaled;

    const lowBlob = await canvasToJpegBlob(workCanvas, 0.65);
    if (lowBlob.size <= maxBytes) {
      bestBlob = lowBlob;
      bestQuality = 0.65;
      foundUnderMax = true;
      break;
    }
    const minBlob = await canvasToJpegBlob(workCanvas, 0.15);
    if (minBlob.size <= maxBytes) {
      bestBlob = minBlob;
      bestQuality = 0.15;
      foundUnderMax = true;
      break;
    }
    scale -= 0.1;
  }

  // If the resulting JPEG is smaller than minBytes (common for 275x118 signatures), pad COM marker
  if (bestBlob.size < minBytes) {
    bestBlob = await padJpegToMinBytes(bestBlob, Math.min(targetBytes, minBytes + 2048));
  }

  const dataUrl = await blobToDataUrl(bestBlob);
  return {
    blob: bestBlob,
    dataUrl,
    sizeBytes: bestBlob.size,
    sizeKb: Number((bestBlob.size / 1024).toFixed(1)),
    quality: Math.round(bestQuality * 100),
    width: workCanvas.width,
    height: workCanvas.height,
  };
}

/**
 * Cleans a signature image onto a pure white (#FFFFFF) background with crisp dark ink.
 */
export function enhanceSignatureCanvas(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  options: {
    zoom: number;
    offsetX: number;
    offsetY: number;
    contrastBoost: number; // 0 to 100
    cleanWhiteBg: boolean;
  }
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);

  const imgRatio = img.width / img.height;
  const boxRatio = targetW / targetH;
  let drawW = targetW * 0.88;
  let drawH = drawW / imgRatio;
  if (imgRatio < boxRatio) {
    drawH = targetH * 0.82;
    drawW = drawH * imgRatio;
  }
  drawW *= options.zoom;
  drawH *= options.zoom;

  const dx = (targetW - drawW) / 2 + options.offsetX * targetW;
  const dy = (targetH - drawH) / 2 + options.offsetY * targetH;
  ctx.drawImage(img, dx, dy, drawW, drawH);

  if (options.cleanWhiteBg || options.contrastBoost > 0) {
    const imgData = ctx.getImageData(0, 0, targetW, targetH);
    const d = imgData.data;
    const whiteThreshold = 235 - Math.round(options.contrastBoost * 0.65);
    const factor = 1 + options.contrastBoost / 55;

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      if (options.cleanWhiteBg && lum >= whiteThreshold) {
        d[i] = 255;
        d[i + 1] = 255;
        d[i + 2] = 255;
      } else if (options.contrastBoost > 0) {
        d[i] = Math.max(0, Math.min(255, Math.round((r - 128) * factor + 128)));
        d[i + 1] = Math.max(0, Math.min(255, Math.round((g - 128) * factor + 128)));
        d[i + 2] = Math.max(0, Math.min(255, Math.round((b - 128) * factor + 128)));
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  return canvas;
}

/**
 * Composites a transparent portrait cutout onto pure white (#FFFFFF) while
 * removing colored background halos/fringes (such as blue studio backdrop edges).
 */
export function compositeOnWhiteWithDefringe(source: HTMLCanvasElement | HTMLImageElement): HTMLCanvasElement {
  const w = source.width;
  const h = source.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(source, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Copy original alpha to detect 2px boundary around transparent background
  const alphaCopy = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = d[i * 4 + 3];
    alphaCopy[i] = a < 28 ? 0 : a;
    if (a < 28) {
      d[i * 4 + 3] = 0;
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const a = alphaCopy[idx];
      if (a === 0) {
        d[p] = 255;
        d[p + 1] = 255;
        d[p + 2] = 255;
        d[p + 3] = 255;
        continue;
      }

      // Check if pixel is semi-transparent or within 2px of transparent background
      let isEdge = a < 245;
      if (!isEdge) {
        outer: for (let dy = -2; dy <= 2; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            if (alphaCopy[ny * w + nx] < 180) {
              isEdge = true;
              break outer;
            }
          }
        }
      }

      let r = d[p];
      let g = d[p + 1];
      let b = d[p + 2];

      if (isEdge) {
        // Despill blue/cyan studio background cast on boundary pixels
        const maxRG = Math.max(r, g);
        if (b > maxRG + 8) {
          const spill = b - maxRG;
          b = Math.max(0, b - Math.round(spill * 0.92));
          if (g > r + 10) {
            g = Math.max(r, g - Math.round((g - r) * 0.5));
          }
        }
        // Soften outer low-alpha fringe cleanly toward white
        if (a < 160) {
          const t = a / 160;
          r = Math.round(255 * (1 - t) + r * t);
          g = Math.round(255 * (1 - t) + g * t);
          b = Math.round(255 * (1 - t) + b * t);
          d[p] = r;
          d[p + 1] = g;
          d[p + 2] = b;
          d[p + 3] = 255;
          continue;
        }
      }

      const af = a / 255;
      d[p] = Math.round(255 * (1 - af) + r * af);
      d[p + 1] = Math.round(255 * (1 - af) + g * af);
      d[p + 2] = Math.round(255 * (1 - af) + b * af);
      d[p + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

/**
 * Applies crisp 3x3 unsharp-style sharpening to enhance facial clarity.
 * amount: 0 to 100
 */
export function applySharpness(canvas: HTMLCanvasElement, amount: number): void {
  if (amount <= 0) return;
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d')!;
  const srcData = ctx.getImageData(0, 0, w, h);
  const src = srcData.data;
  const out = new Uint8ClampedArray(src.length);

  const strength = (amount / 100) * 1.15;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        out[i] = src[i];
        out[i + 1] = src[i + 1];
        out[i + 2] = src[i + 2];
        out[i + 3] = src[i + 3];
        continue;
      }

      const top = ((y - 1) * w + x) * 4;
      const bot = ((y + 1) * w + x) * 4;
      const lft = (y * w + (x - 1)) * 4;
      const rgt = (y * w + (x + 1)) * 4;

      for (let c = 0; c < 3; c++) {
        const blur = (src[top + c] + src[bot + c] + src[lft + c] + src[rgt + c]) * 0.25;
        const val = src[i + c] + strength * (src[i + c] - blur);
        out[i + c] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      }
      out[i + 3] = src[i + 3];
    }
  }

  ctx.putImageData(new ImageData(out, w, h), 0, 0);
}
