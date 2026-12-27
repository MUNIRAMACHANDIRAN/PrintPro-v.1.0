import { jsPDF } from 'jspdf';
import { Document, ImageRun, Packer, Paragraph, convertMillimetersToTwip } from 'docx';
import { ExportFormat } from '../types/app';

export interface ExportPage {
  canvas: HTMLCanvasElement;
  widthMm: number;
  heightMm: number;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 150);
}

function flattenCanvas(canvas: HTMLCanvasElement, bgColor = '#FFFFFF'): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d')!;
  if (bgColor && bgColor !== 'transparent') {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  ctx.drawImage(canvas, 0, 0);
  return out;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode canvas blob'));
      },
      type,
      quality
    );
  });
}

function drawWatermarkIfNeeded(canvas: HTMLCanvasElement, text?: string): HTMLCanvasElement {
  if (!text) return canvas;
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0);
  ctx.save();
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((-28 * Math.PI) / 180);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.10)';
  const fontSize = Math.max(24, Math.round(Math.min(out.width, out.height) * 0.055));
  ctx.font = `700 ${fontSize}px Inter, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 0);
  ctx.restore();
  return out;
}

/**
 * Pure TypeScript Baseline TIFF 6.0 encoder (uncompressed RGB + DPI resolution tags).
 */
export function encodeCanvasToTIFF(canvas: HTMLCanvasElement, dpi = 300): Blob {
  const flat = flattenCanvas(canvas, '#FFFFFF');
  const width = flat.width;
  const height = flat.height;
  const ctx = flat.getContext('2d')!;
  const rgba = ctx.getImageData(0, 0, width, height).data;

  const pixelByteLength = width * height * 3;
  const numEntries = 12;
  const headerSize = 8;
  const ifdSize = 2 + numEntries * 12 + 4;
  const extraOffset = headerSize + ifdSize;
  const bpsOffset = extraOffset;            // 6 bytes (3 SHORTs)
  const xResOffset = bpsOffset + 8;         // 8 bytes (RATIONAL)
  const yResOffset = xResOffset + 8;        // 8 bytes (RATIONAL)
  const stripOffset = yResOffset + 8;       // pixel data start
  const totalSize = stripOffset + pixelByteLength;

  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // Little-endian TIFF header "II", magic 42, IFD0 offset = 8
  view.setUint8(0, 0x49);
  view.setUint8(1, 0x49);
  view.setUint16(2, 42, true);
  view.setUint32(4, headerSize, true);

  let pos = headerSize;
  view.setUint16(pos, numEntries, true);
  pos += 2;

  const writeEntry = (tag: number, type: number, count: number, value: number) => {
    view.setUint16(pos, tag, true);
    view.setUint16(pos + 2, type, true);
    view.setUint32(pos + 4, count, true);
    if (type === 3 && count === 1) {
      view.setUint16(pos + 8, value, true);
      view.setUint16(pos + 10, 0, true);
    } else {
      view.setUint32(pos + 8, value, true);
    }
    pos += 12;
  };

  writeEntry(256, 4, 1, width);            // ImageWidth
  writeEntry(257, 4, 1, height);           // ImageLength
  writeEntry(258, 3, 3, bpsOffset);        // BitsPerSample (8,8,8)
  writeEntry(259, 3, 1, 1);                // Compression = None
  writeEntry(262, 3, 1, 2);                // Photometric = RGB
  writeEntry(273, 4, 1, stripOffset);      // StripOffsets
  writeEntry(277, 3, 1, 3);                // SamplesPerPixel = 3
  writeEntry(278, 4, 1, height);           // RowsPerStrip
  writeEntry(279, 4, 1, pixelByteLength);  // StripByteCounts
  writeEntry(282, 5, 1, xResOffset);       // XResolution
  writeEntry(283, 5, 1, yResOffset);       // YResolution
  writeEntry(296, 3, 1, 2);                // ResolutionUnit = Inch (DPI)

  // Next IFD offset = 0
  view.setUint32(pos, 0, true);

  // BitsPerSample: 8, 8, 8
  view.setUint16(bpsOffset, 8, true);
  view.setUint16(bpsOffset + 2, 8, true);
  view.setUint16(bpsOffset + 4, 8, true);

  // XResolution / YResolution (rational: dpi / 1)
  const safeDpi = Math.max(72, Math.round(dpi));
  view.setUint32(xResOffset, safeDpi, true);
  view.setUint32(xResOffset + 4, 1, true);
  view.setUint32(yResOffset, safeDpi, true);
  view.setUint32(yResOffset + 4, 1, true);

  // Write RGB pixels
  let outIdx = stripOffset;
  for (let i = 0; i < rgba.length; i += 4) {
    bytes[outIdx++] = rgba[i];
    bytes[outIdx++] = rgba[i + 1];
    bytes[outIdx++] = rgba[i + 2];
  }

  return new Blob([buffer], { type: 'image/tiff' });
}

export async function exportPages(
  pages: ExportPage[],
  format: ExportFormat,
  baseFilename: string,
  dpi = 300,
  watermarkText?: string
): Promise<void> {
  if (pages.length === 0) return;

  const processed = pages.map((p) => ({
    ...p,
    canvas: drawWatermarkIfNeeded(p.canvas, watermarkText),
  }));

  const safeName = baseFilename.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_|_$/g, '') || 'printflow_output';

  if (format === 'pdf') {
    const first = processed[0];
    const orientation = first.widthMm > first.heightMm ? 'l' : 'p';
    const pdf = new jsPDF({
      orientation,
      unit: 'mm',
      format: [first.widthMm, first.heightMm],
      compress: true,
    });

    for (let i = 0; i < processed.length; i++) {
      const p = processed[i];
      if (i > 0) {
        pdf.addPage([p.widthMm, p.heightMm], p.widthMm > p.heightMm ? 'l' : 'p');
      }
      const flat = flattenCanvas(p.canvas, '#FFFFFF');
      const imgData = flat.toDataURL('image/jpeg', 0.94);
      pdf.addImage(imgData, 'JPEG', 0, 0, p.widthMm, p.heightMm, undefined, 'FAST');
    }

    pdf.save(`${safeName}.pdf`);
    return;
  }

  if (format === 'docx') {
    const sections = await Promise.all(
      processed.map(async (p) => {
        const flat = flattenCanvas(p.canvas, '#FFFFFF');
        const blob = await canvasToBlob(flat, 'image/png');
        const arrayBuf = await blob.arrayBuffer();
        const pxW = Math.round((p.widthMm / 25.4) * 96);
        const pxH = Math.round((p.heightMm / 25.4) * 96);

        return {
          properties: {
            page: {
              size: {
                width: convertMillimetersToTwip(p.widthMm),
                height: convertMillimetersToTwip(p.heightMm),
              },
              margin: { top: 0, right: 0, bottom: 0, left: 0 },
            },
          },
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0 },
              children: [
                new ImageRun({
                  data: new Uint8Array(arrayBuf),
                  type: 'png',
                  transformation: {
                    width: pxW,
                    height: pxH,
                  },
                }),
              ],
            }),
          ],
        };
      })
    );

    const doc = new Document({ sections });
    const docxBlob = await Packer.toBlob(doc);
    triggerDownload(docxBlob, `${safeName}.docx`);
    return;
  }

  if (format === 'jpg') {
    for (let i = 0; i < processed.length; i++) {
      const flat = flattenCanvas(processed[i].canvas, '#FFFFFF');
      const blob = await canvasToBlob(flat, 'image/jpeg', 0.95);
      const suffix = processed.length > 1 ? `_page${i + 1}` : '';
      triggerDownload(blob, `${safeName}${suffix}.jpg`);
    }
    return;
  }

  if (format === 'png') {
    for (let i = 0; i < processed.length; i++) {
      const blob = await canvasToBlob(processed[i].canvas, 'image/png');
      const suffix = processed.length > 1 ? `_page${i + 1}` : '';
      triggerDownload(blob, `${safeName}${suffix}.png`);
    }
    return;
  }

  if (format === 'tiff') {
    for (let i = 0; i < processed.length; i++) {
      const tiffBlob = encodeCanvasToTIFF(processed[i].canvas, dpi);
      const suffix = processed.length > 1 ? `_page${i + 1}` : '';
      triggerDownload(tiffBlob, `${safeName}${suffix}.tiff`);
    }
  }
}

/**
 * Triggers native browser print dialog with exact @page physical dimensions
 * via an isolated iframe so app UI never appears on printed paper.
 */
export function printPages(pages: ExportPage[], title = 'PrintFlow Print Job', watermarkText?: string): void {
  if (pages.length === 0) return;

  const first = pages[0];
  const imgTags = pages
    .map((p) => {
      const c = drawWatermarkIfNeeded(p.canvas, watermarkText);
      const dataUrl = flattenCanvas(c, '#FFFFFF').toDataURL('image/png');
      return `<div class="page" style="width:${p.widthMm}mm;height:${p.heightMm}mm;"><img src="${dataUrl}" /></div>`;
    })
    .join('');

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) return;

  doc.open();
  doc.write(`<!doctype html>
<html>
<head>
  <title>${title}</title>
  <style>
    @page { size: ${first.widthMm}mm ${first.heightMm}mm; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #fff; margin: 0; padding: 0; }
    .page { page-break-after: always; overflow: hidden; display: flex; align-items: center; justify-content: center; }
    .page:last-child { page-break-after: auto; }
    .page img { width: 100%; height: 100%; display: block; object-fit: contain; }
  </style>
</head>
<body>${imgTags}</body>
</html>`);
  doc.close();

  // Wait for every page image inside the print iframe to fully load & decode before printing
  // so Direct PVC Card / A4 print preview is NEVER blank!
  const triggerPrint = async () => {
    const imgs = Array.from(doc.images);
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) {
              if (typeof img.decode === 'function') {
                img.decode().then(() => resolve()).catch(() => resolve());
              } else {
                resolve();
              }
              return;
            }
            img.onload = () => resolve();
            img.onerror = () => resolve();
          })
      )
    );
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (document.body.contains(iframe)) {
        document.body.removeChild(iframe);
      }
    }, 1500);
  };

  setTimeout(() => {
    triggerPrint();
  }, 120);
}
