import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { cropCanvas, loadImageElement } from './imageProcessing';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export class AadhaarPasswordError extends Error {
  code: 'NEED_PASSWORD' | 'INCORRECT_PASSWORD';
  constructor(code: 'NEED_PASSWORD' | 'INCORRECT_PASSWORD', message: string) {
    super(message);
    this.name = 'AadhaarPasswordError';
    this.code = code;
  }
}

export interface AadhaarExtractionResult {
  frontSrc: string;
  backSrc: string;
  fullPageSrc: string;
  detectedMobile: string;
  layoutType: 'full_eaadhaar_sheet' | 'side_by_side_card';
}

/**
 * Extracts a 10-digit Indian mobile number from Aadhaar PDF text if present,
 * avoiding 12-digit Aadhaar numbers and 16-digit VIDs.
 */
function extractMobileFromText(text: string): string {
  // Prefer explicit Mobile / Ph label match first
  const labeled = text.match(/(?:Mobile|Mob\.?|Phone|Ph\.?)\s*[:\-]?\s*(?:\+91[\s-]*)?([6-9]\d{9})\b/i);
  if (labeled?.[1]) return labeled[1];

  // Fallback: standalone 10-digit mobile starting with 6-9 not adjacent to other digits
  const matches = text.match(/(?<!\d)[6-9]\d{9}(?!\d)/g);
  if (matches && matches.length > 0) {
    return matches[0];
  }
  return '';
}

/**
 * Finds the tight bounding box of non-white content on an Aadhaar page/image,
 * ensuring the bottom security footer ("Mera Aadhaar, Meri Pehchan") is never clipped.
 */
function findContentBounds(canvas: HTMLCanvasElement): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d')!;
  const data = ctx.getImageData(0, 0, width, height).data;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  // Step 2px for speed while remaining accurate to 2px
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 20) continue;
      // Non-white pixel (any ink, border line, or tinted card background)
      if (data[i] < 244 || data[i + 1] < 244 || data[i + 2] < 244) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    return { minX: 0, minY: 0, maxX: width - 1, maxY: height - 1 };
  }

  return {
    minX: Math.max(0, minX - 4),
    minY: Math.max(0, minY - 4),
    maxX: Math.min(width - 1, maxX + 4),
    maxY: Math.min(height - 1, maxY + 6), // extra 6px safety so bottom footer is NEVER cut off
  };
}

/**
 * Tightly crops a single Aadhaar card half (Front or Back), skipping any outer
 * whitespace or residual top/side scissor-cut dashes while preserving 100% of
 * the card's solid border and bottom footer bar.
 */
function tightTrimCardHalf(
  canvas: HTMLCanvasElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): HTMLCanvasElement {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d')!;
  const x0 = Math.max(0, Math.round(rx));
  const y0 = Math.max(0, Math.round(ry));
  const x1 = Math.min(width - 1, Math.round(rx + rw));
  const y1 = Math.min(height - 1, Math.round(ry + rh));
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  if (w <= 10 || h <= 10) return cropCanvas(canvas, { x: x0, y: y0, w: Math.max(1, w), h: Math.max(1, h) });

  const data = ctx.getImageData(x0, y0, w, h).data;

  const rowInkRatio = (y: number) => {
    let dark = 0;
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      if (data[i] < 232 || data[i + 1] < 232 || data[i + 2] < 232) dark++;
    }
    return dark / Math.max(1, w / 2);
  };

  const colInkRatio = (x: number, topY: number, botY: number) => {
    let dark = 0;
    let cnt = 0;
    for (let y = topY; y <= botY; y += 2) {
      const i = (y * w + x) * 4;
      if (data[i] < 232 || data[i + 1] < 232 || data[i + 2] < 232) dark++;
      cnt++;
    }
    return dark / Math.max(1, cnt);
  };

  // Top: trim blank white rows and any top-edge isolated dashed scissor line (first 14px max)
  let top = 0;
  for (let y = 0; y < Math.floor(h * 0.12); y++) {
    if (rowInkRatio(y) > 0.006) {
      top = y;
      break;
    }
  }
  for (let y = top; y < Math.min(h - 20, top + 14); y++) {
    let transitions = 0;
    let prevDark = false;
    let dark = 0;
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      const isDark = data[i] < 175 && data[i + 1] < 175 && data[i + 2] < 175;
      if (isDark) dark++;
      if (isDark !== prevDark) {
        transitions++;
        prevDark = isDark;
      }
    }
    const dens = dark / Math.max(1, w / 2);
    // Isolated horizontal scissor dash row has moderate density & many gaps; never touch dense Tamil/English header
    if (transitions >= 10 && dens > 0.04 && dens < 0.42) {
      top = y + 2;
    } else if (dens >= 0.42) {
      break;
    }
  }

  // Bottom: detect unbroken solid black bottom border line (>80% width), step past it
  let bottom = h - 1;
  for (let y = h - 1; y > Math.floor(h * 0.85); y--) {
    const r = rowInkRatio(y);
    if (r > 0.80) {
      let innerY = y;
      while (innerY > Math.floor(h * 0.85) && rowInkRatio(innerY) > 0.65) {
        innerY--;
      }
      bottom = Math.max(top + 20, innerY - 1);
      break;
    }
    if (r > 0.008 && bottom === h - 1) {
      bottom = y;
    }
  }

  // Left: ONLY detect unbroken solid outer border line (>82% of card height) within outer 3.5%
  // Never touches "Details as on:" or "Aadhaar no. issued:"!
  let left = 0;
  let lastLeftBorderEnd = -1;
  const maxLeftScan = Math.floor(w * 0.035);
  for (let x = 0; x < maxLeftScan; x++) {
    const c = colInkRatio(x, top + 8, bottom - 8);
    if (c > 0.82) {
      lastLeftBorderEnd = x;
    }
  }
  if (lastLeftBorderEnd >= 0) {
    left = Math.min(w - 20, lastLeftBorderEnd + 2);
  } else {
    for (let x = 0; x < maxLeftScan; x++) {
      if (colInkRatio(x, top + 8, bottom - 8) > 0.015) {
        left = x;
        break;
      }
    }
  }

  // Right: ONLY detect unbroken solid outer border line (>82% of card height) within outer 3.5%
  // Never touches QR code or "www.uidai.gov.in"!
  let right = w - 1;
  let firstRightBorderStart = -1;
  const minRightScan = Math.floor(w * 0.965);
  const bodyTop = Math.min(bottom - 15, top + 22);
  for (let x = w - 1; x >= minRightScan; x--) {
    const c = colInkRatio(x, top + 8, bottom - 8);
    if (c > 0.82) {
      firstRightBorderStart = x;
    }
  }
  if (firstRightBorderStart >= 0) {
    right = Math.max(left + 20, firstRightBorderStart - 2);
  } else {
    for (let x = w - 1; x >= minRightScan; x--) {
      if (colInkRatio(x, bodyTop, bottom - 8) > 0.015) {
        right = Math.min(w - 1, x + 2);
        break;
      }
    }
  }

  return cropCanvas(canvas, {
    x: x0 + left,
    y: y0 + top,
    w: Math.max(10, right - left + 1),
    h: Math.max(10, bottom - top + 1),
  });
}

/**
 * Automatically detects the Aadhaar PVC card Front & Back regions from a full e-Aadhaar
 * A4 sheet (or side-by-side cutout image), preserving the entire bottom section & proportions.
 */
export function extractAadhaarCardsFromCanvas(
  canvas: HTMLCanvasElement
): {
  frontCanvas: HTMLCanvasElement;
  backCanvas: HTMLCanvasElement;
  layoutType: 'full_eaadhaar_sheet' | 'side_by_side_card';
} {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d')!;
  const data = ctx.getImageData(0, 0, width, height).data;

  const bounds = findContentBounds(canvas);
  const contentW = bounds.maxX - bounds.minX + 1;
  const contentH = bounds.maxY - bounds.minY + 1;
  const aspect = contentW / Math.max(1, contentH);

  // Helper to find the vertical center split between Front (left) and Back (right)
  const findCenterSplit = (topY: number, botY: number) => {
    const midSearchL = Math.round(bounds.minX + contentW * 0.46);
    const midSearchR = Math.round(bounds.minX + contentW * 0.54);
    let splitX = Math.round(bounds.minX + contentW * 0.5);
    let minColInk = Infinity;

    for (let x = midSearchL; x <= midSearchR; x++) {
      let colInk = 0;
      for (let y = topY + 6; y <= botY - 6; y += 3) {
        const i = (y * width + x) * 4;
        if (data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235) colInk++;
      }
      if (colInk < minColInk) {
        minColInk = colInk;
        splitX = x;
      }
    }
    return splitX;
  };

  // Case A: Already a side-by-side Front + Back card strip (wide aspect >= 2.2)
  if (aspect >= 2.2) {
    const splitX = findCenterSplit(bounds.minY, bounds.maxY);
    const centerGap = Math.max(4, Math.round(contentW * 0.008));
    const frontCanvas = tightTrimCardHalf(
      canvas,
      bounds.minX,
      bounds.minY,
      splitX - bounds.minX - centerGap,
      contentH
    );
    const backCanvas = tightTrimCardHalf(
      canvas,
      splitX + centerGap,
      bounds.minY,
      bounds.maxX - splitX - centerGap,
      contentH
    );
    return { frontCanvas, backCanvas, layoutType: 'side_by_side_card' };
  }

  // Case B: Full e-Aadhaar A4 letter (tall portrait page with scissor-cut line above the bottom PVC card)
  // On UIDAI e-Aadhaar, the two-card PVC strip at the bottom has height ≈ 0.322 * contentW.
  // Never allow searchBot closer than 0.312 * contentW from cardBotY so the top Lion Emblem
  // and saffron/green Government of India header can NEVER be clipped!
  const cardBotY = bounds.maxY;
  const expectedCardH = Math.round(contentW * 0.322);
  const idealTopY = Math.max(bounds.minY, cardBotY - expectedCardH);

  const searchTop = Math.max(bounds.minY, cardBotY - Math.round(contentW * 0.360));
  const searchBot = Math.max(searchTop + 4, cardBotY - Math.round(contentW * 0.312));

  let bestCutY = idealTopY;
  let bestScore = -1;

  for (let y = searchTop; y <= searchBot; y++) {
    let transitions = 0;
    let darkCount = 0;
    let prevDark = false;
    for (let x = bounds.minX; x <= bounds.maxX; x += 2) {
      const idx = (y * width + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      const isDark = lum < 175;
      if (isDark) darkCount++;
      if (isDark !== prevDark) {
        transitions++;
        prevDark = isDark;
      }
    }
    const density = darkCount / Math.max(1, contentW / 2);
    // Dashed scissor line has high dark/light transitions (20+) and moderate density (8%..55%)
    if (transitions >= 20 && density > 0.08 && density < 0.55) {
      const proximityBonus = Math.max(0, 40 - Math.abs(y - idealTopY) * 0.2);
      const score = transitions + proximityBonus;
      if (score > bestScore) {
        bestScore = score;
        bestCutY = y;
      }
    }
  }

  // Start right at the dashed scissor line (with 2px safety above) so the top Government Emblem is NEVER clipped
  const cardTopY = bestScore > 0 ? Math.max(bounds.minY, bestCutY - 2) : idealTopY;
  const cardH = Math.max(40, cardBotY - cardTopY);
  const splitX = findCenterSplit(cardTopY, cardBotY);
  const centerGap = Math.max(4, Math.round(contentW * 0.008));

  const frontCanvas = tightTrimCardHalf(
    canvas,
    bounds.minX,
    cardTopY,
    Math.max(20, splitX - bounds.minX - centerGap),
    cardH
  );

  const backCanvas = tightTrimCardHalf(
    canvas,
    splitX + centerGap,
    cardTopY,
    Math.max(20, bounds.maxX - splitX - centerGap),
    cardH
  );

  return { frontCanvas, backCanvas, layoutType: 'full_eaadhaar_sheet' };
}

/**
 * Loads a PDF (prompting via AadhaarPasswordError if encrypted) or image file,
 * extracts front & back Aadhaar PVC cards + detected mobile number.
 */
export async function processAadhaarFile(
  file: File,
  password?: string
): Promise<AadhaarExtractionResult> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  if (!isPdf) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const img = await loadImageElement(dataUrl);
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    canvas.getContext('2d')!.drawImage(img, 0, 0);

    const { frontCanvas, backCanvas, layoutType } = extractAadhaarCardsFromCanvas(canvas);
    return {
      frontSrc: frontCanvas.toDataURL('image/png'),
      backSrc: backCanvas.toDataURL('image/png'),
      fullPageSrc: dataUrl,
      detectedMobile: '',
      layoutType,
    };
  }

  const buffer = await file.arrayBuffer();
  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await pdfjsLib.getDocument({
      data: buffer,
      password: password || undefined,
    }).promise;
  } catch (err: any) {
    if (err?.name === 'PasswordException') {
      // pdf.js code 1 = NEED_PASSWORD, code 2 = INCORRECT_PASSWORD
      if (err.code === 2 || password) {
        throw new AadhaarPasswordError(
          'INCORRECT_PASSWORD',
          'Incorrect PDF password. Please check and try again.'
        );
      }
      throw new AadhaarPasswordError(
        'NEED_PASSWORD',
        'This Aadhaar PDF is password-protected. Enter the password to unlock.'
      );
    }
    throw err;
  }

  const page = await pdf.getPage(1);

  // Extract text layer to detect cardholder mobile number automatically
  let detectedMobile = '';
  try {
    const textContent = await page.getTextContent();
    const joined = textContent.items
      .map((item: any) => ('str' in item ? item.str : ''))
      .join(' ');
    detectedMobile = extractMobileFromText(joined);
  } catch {
    // Non-fatal if PDF has outlined text
  }

  // Render at high resolution (~300 DPI for A4)
  const viewport = page.getViewport({ scale: 3.0 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;

  const { frontCanvas, backCanvas, layoutType } = extractAadhaarCardsFromCanvas(canvas);

  return {
    frontSrc: frontCanvas.toDataURL('image/png'),
    backSrc: backCanvas.toDataURL('image/png'),
    fullPageSrc: canvas.toDataURL('image/png'),
    detectedMobile,
    layoutType,
  };
}
