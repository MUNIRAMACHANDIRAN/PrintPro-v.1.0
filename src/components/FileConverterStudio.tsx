import React, { useState, useRef } from 'react';
import {
  Upload,
  FileText,
  Trash2,
  ArrowUp,
  ArrowDown,
  Layers,
  Files,
  Download,
  Printer,
  Loader2,
  FileCode2,
  Image as ImageIcon,
  FileSpreadsheet,
  CheckCircle2,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { Document, ImageRun, Packer, Paragraph, convertMillimetersToTwip } from 'docx';
import { ExportFormat } from '../types/app';
import { useApp } from '../context/AppContext';
import { fileToDataUrl, loadImageElement, renderPdfPages } from '../lib/imageProcessing';
import { ExportPage, exportPages, printPages } from '../lib/exportEngine';
import { mmToPx } from '../lib/constants';

type OutputMode = 'merge_single' | 'each_separate';
type PagePreset = 'a4' | 'letter' | 'legal' | 'fit';

interface QueuedFileItem {
  id: string;
  name: string;
  sizeBytes: number;
  kind: 'image' | 'pdf' | 'text' | 'other';
  pageDataUrls: string[];
}

const PAGE_DIMS_MM: Record<Exclude<PagePreset, 'fit'>, { label: string; w: number; h: number }> = {
  a4: { label: 'A4 (210×297 mm)', w: 210, h: 297 },
  letter: { label: 'Letter (216×279 mm)', w: 215.9, h: 279.4 },
  legal: { label: 'Legal (216×356 mm)', w: 215.9, h: 355.6 },
};

const FORMAT_OPTIONS: { key: ExportFormat; label: string; desc: string }[] = [
  { key: 'pdf', label: 'PDF (.pdf)', desc: 'Merge / Document' },
  { key: 'docx', label: 'Word (.docx)', desc: 'Editable Doc' },
  { key: 'jpg', label: 'JPG (.jpg)', desc: 'Compressed' },
  { key: 'png', label: 'PNG (.png)', desc: 'Lossless' },
  { key: 'tiff', label: 'TIFF (.tiff)', desc: 'Print Quality' },
];

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'csv',
  'json',
  'xml',
  'html',
  'htm',
  'log',
  'js',
  'ts',
  'tsx',
  'jsx',
  'css',
  'py',
  'java',
  'c',
  'cpp',
  'sql',
  'ini',
  'yaml',
  'yml',
]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Renders plain text / code / CSV onto paginated A4 data URLs so any text-based file
 * can be previewed, merged into PDF/Word, or exported as images.
 */
function renderTextToPageDataUrls(text: string, filename: string): string[] {
  const width = 1240;
  const height = 1754; // A4 @ ~150 DPI
  const marginX = 80;
  const marginTop = 96;
  const lineHeight = 28;
  const maxLineWidth = width - marginX * 2;
  const maxLinesPerPage = Math.floor((height - marginTop - 80) / lineHeight);

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d')!;
  mCtx.font = '20px Consolas, "Courier New", monospace';

  const wrappedLines: string[] = [];
  const rawLines = text.replace(/\r\n/g, '\n').split('\n');
  for (const raw of rawLines) {
    if (!raw) {
      wrappedLines.push('');
      continue;
    }
    let current = '';
    for (const ch of raw) {
      const test = current + ch;
      if (mCtx.measureText(test).width > maxLineWidth) {
        wrappedLines.push(current);
        current = ch;
      } else {
        current = test;
      }
    }
    if (current) wrappedLines.push(current);
  }

  if (wrappedLines.length === 0) wrappedLines.push('(Empty file)');

  const pages: string[] = [];
  const totalPages = Math.min(30, Math.ceil(wrappedLines.length / maxLinesPerPage));

  for (let p = 0; p < totalPages; p++) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    // Header
    ctx.fillStyle = '#64748B';
    ctx.font = '600 18px Inter, Arial, sans-serif';
    ctx.fillText(filename, marginX, 52);
    ctx.textAlign = 'right';
    ctx.fillText(`Page ${p + 1} / ${totalPages}`, width - marginX, 52);
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(marginX, 68);
    ctx.lineTo(width - marginX, 68);
    ctx.stroke();

    // Body
    ctx.fillStyle = '#0F172A';
    ctx.font = '20px Consolas, "Courier New", monospace';
    const slice = wrappedLines.slice(p * maxLinesPerPage, (p + 1) * maxLinesPerPage);
    slice.forEach((line, idx) => {
      ctx.fillText(line, marginX, marginTop + idx * lineHeight);
    });

    pages.push(c.toDataURL('image/png'));
  }

  return pages;
}

/**
 * Fallback summary sheet for unsupported binary files so any file type can be converted/merged.
 */
function renderBinarySummaryPage(file: File): string {
  const c = document.createElement('canvas');
  c.width = 1240;
  c.height = 1754;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 4;
  ctx.strokeRect(100, 140, 1040, 460);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 36px Inter, Arial, sans-serif';
  ctx.fillText('Attached File Record', 150, 220);

  ctx.fillStyle = '#334155';
  ctx.font = '500 24px Inter, Arial, sans-serif';
  ctx.fillText(`File Name: ${file.name}`, 150, 300);
  ctx.fillText(`MIME Type: ${file.type || 'application/octet-stream'}`, 150, 355);
  ctx.fillText(`File Size: ${formatBytes(file.size)}`, 150, 410);
  ctx.fillText(`Last Modified: ${new Date(file.lastModified).toLocaleString()}`, 150, 465);

  return c.toDataURL('image/png');
}

export const FileConverterStudio: React.FC = () => {
  const { pushToast, consumeAccessUse, logPrintJob, logAudit, hasPermission, settings } = useApp();
  const canExport = hasPermission('export_files');

  const [files, setFiles] = useState<QueuedFileItem[]>([]);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [outputMode, setOutputMode] = useState<OutputMode>('merge_single');
  const [targetFormat, setTargetFormat] = useState<ExportFormat>('pdf');
  const [pagePreset, setPagePreset] = useState<PagePreset>('a4');
  const [dpi, setDpi] = useState<150 | 300>(300);
  const [limitFileSize, setLimitFileSize] = useState<boolean>(false);
  const [targetSizeKb, setTargetSizeKb] = useState<number>(300);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [converting, setConverting] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const processIncomingFiles = async (incoming: FileList | File[]) => {
    const list = Array.from(incoming);
    if (list.length === 0) return;

    setLoadingFiles(true);
    const added: QueuedFileItem[] = [];

    for (const file of list) {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      try {
        if (file.type === 'application/pdf' || ext === 'pdf') {
          const pageDataUrls = await renderPdfPages(file, 2.0, 50);
          added.push({
            id: `fc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            sizeBytes: file.size,
            kind: 'pdf',
            pageDataUrls,
          });
        } else if (
          file.type.startsWith('image/') ||
          ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'svg'].includes(ext)
        ) {
          const dataUrl = await fileToDataUrl(file);
          added.push({
            id: `fc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            sizeBytes: file.size,
            kind: 'image',
            pageDataUrls: [dataUrl],
          });
        } else if (file.type.startsWith('text/') || TEXT_EXTENSIONS.has(ext)) {
          const text = await file.text();
          const pageDataUrls = renderTextToPageDataUrls(text, file.name);
          added.push({
            id: `fc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            sizeBytes: file.size,
            kind: 'text',
            pageDataUrls,
          });
        } else {
          const pageDataUrls = [renderBinarySummaryPage(file)];
          added.push({
            id: `fc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            sizeBytes: file.size,
            kind: 'other',
            pageDataUrls,
          });
        }
      } catch {
        pushToast('error', 'File Read Error', `Could not process ${file.name}.`);
      }
    }

    if (added.length > 0) {
      setFiles((prev) => [...prev, ...added]);
      setSelectedFileId((prev) => prev ?? added[0].id);
      pushToast(
        'success',
        `${added.length} File(s) Added`,
        `Ready to ${outputMode === 'merge_single' ? 'merge' : 'convert'} as ${targetFormat.toUpperCase()}.`
      );
    }
    setLoadingFiles(false);
  };

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      await processIncomingFiles(e.target.files);
    }
    e.target.value = '';
  };

  const moveFile = (index: number, dir: -1 | 1) => {
    const nextIdx = index + dir;
    if (nextIdx < 0 || nextIdx >= files.length) return;
    setFiles((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const removeFile = (id: string) => {
    setFiles((prev) => {
      const filtered = prev.filter((f) => f.id !== id);
      if (selectedFileId === id) {
        setSelectedFileId(filtered[0]?.id ?? null);
      }
      return filtered;
    });
  };

  const buildExportPagesForItems = async (items: QueuedFileItem[]): Promise<ExportPage[]> => {
    const pages: ExportPage[] = [];

    for (const item of items) {
      for (const src of item.pageDataUrls) {
        const img = await loadImageElement(src);
        let widthMm: number;
        let heightMm: number;
        let canvasW: number;
        let canvasH: number;

        if (pagePreset === 'fit') {
          canvasW = img.width;
          canvasH = img.height;
          widthMm = Number(((canvasW / dpi) * 25.4).toFixed(1));
          heightMm = Number(((canvasH / dpi) * 25.4).toFixed(1));
        } else {
          const spec = PAGE_DIMS_MM[pagePreset];
          const isLandscape = img.width > img.height * 1.15;
          widthMm = isLandscape ? spec.h : spec.w;
          heightMm = isLandscape ? spec.w : spec.h;
          canvasW = mmToPx(widthMm, dpi);
          canvasH = mmToPx(heightMm, dpi);
        }

        const c = document.createElement('canvas');
        c.width = canvasW;
        c.height = canvasH;
        const ctx = c.getContext('2d')!;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvasW, canvasH);

        const pad = pagePreset === 'fit' ? 0 : Math.round(canvasW * 0.03);
        const availW = canvasW - pad * 2;
        const availH = canvasH - pad * 2;
        const scale = Math.min(availW / img.width, availH / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const dx = (canvasW - drawW) / 2;
        const dy = (canvasH - drawH) / 2;
        ctx.drawImage(img, dx, dy, drawW, drawH);

        pages.push({ canvas: c, widthMm, heightMm });
      }
    }

    return pages;
  };

  /**
   * When merging multiple pages into a single JPG/PNG image, stitches pages vertically
   * into one continuous image file.
   */
  const stitchPagesVertically = (pages: ExportPage[]): ExportPage[] => {
    if (pages.length <= 1) return pages;
    const maxW = Math.max(...pages.map((p) => p.canvas.width));
    const totalH = pages.reduce((sum, p) => sum + p.canvas.height, 0);
    const maxWm = Math.max(...pages.map((p) => p.widthMm));
    const totalHm = pages.reduce((sum, p) => sum + p.heightMm, 0);

    const out = document.createElement('canvas');
    out.width = maxW;
    out.height = totalH;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, maxW, totalH);

    let y = 0;
    for (const p of pages) {
      const x = Math.round((maxW - p.canvas.width) / 2);
      ctx.drawImage(p.canvas, x, y);
      y += p.canvas.height;
    }

    return [{ canvas: out, widthMm: maxWm, heightMm: totalHm }];
  };

  const downloadBlob = (blob: Blob, filename: string) => {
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
  };

  const canvasToBlobAsync = (c: HTMLCanvasElement, mime: string, q?: number): Promise<Blob> =>
    new Promise((resolve, reject) => {
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Blob failed'))), mime, q);
    });

  const exportWithTargetSize = async (
    pages: ExportPage[],
    format: ExportFormat,
    baseName: string,
    maxKb: number,
    watermark?: string
  ): Promise<number> => {
    const maxBytes = Math.max(20, maxKb) * 1024;

    if (format === 'pdf') {
      const buildPdfBlob = async (quality: number, scale: number): Promise<Blob> => {
        const first = pages[0];
        const doc = new jsPDF({
          orientation: first.widthMm > first.heightMm ? 'landscape' : 'portrait',
          unit: 'mm',
          format: [first.widthMm, first.heightMm],
          compress: true,
        });

        for (let i = 0; i < pages.length; i++) {
          const p = pages[i];
          if (i > 0) {
            doc.addPage([p.widthMm, p.heightMm], p.widthMm > p.heightMm ? 'landscape' : 'portrait');
          }
          const sc = document.createElement('canvas');
          sc.width = Math.max(120, Math.round(p.canvas.width * scale));
          sc.height = Math.max(120, Math.round(p.canvas.height * scale));
          const sctx = sc.getContext('2d')!;
          sctx.fillStyle = '#FFFFFF';
          sctx.fillRect(0, 0, sc.width, sc.height);
          sctx.drawImage(p.canvas, 0, 0, sc.width, sc.height);
          const dataUrl = sc.toDataURL('image/jpeg', quality);
          doc.addImage(dataUrl, 'JPEG', 0, 0, p.widthMm, p.heightMm, undefined, 'FAST');
        }
        return doc.output('blob');
      };

      let bestBlob = await buildPdfBlob(0.85, 1);
      if (bestBlob.size > maxBytes) {
        let lo = 0.12;
        let hi = 0.85;
        let fitted = false;
        for (let i = 0; i < 6; i++) {
          const mid = (lo + hi) / 2;
          const b = await buildPdfBlob(mid, 1);
          if (b.size <= maxBytes) {
            bestBlob = b;
            fitted = true;
            lo = mid;
          } else {
            hi = mid;
          }
        }
        if (!fitted) {
          for (const scale of [0.75, 0.55, 0.4, 0.28]) {
            const b = await buildPdfBlob(0.35, scale);
            bestBlob = b;
            if (b.size <= maxBytes) break;
          }
        }
      }
      downloadBlob(bestBlob, `${baseName}.pdf`);
      return Number((bestBlob.size / 1024).toFixed(1));
    }

    if (format === 'jpg') {
      const p = pages[0];
      let bestBlob = await canvasToBlobAsync(p.canvas, 'image/jpeg', 0.9);
      if (bestBlob.size > maxBytes) {
        let lo = 0.1;
        let hi = 0.9;
        let fitted = false;
        for (let i = 0; i < 7; i++) {
          const mid = (lo + hi) / 2;
          const b = await canvasToBlobAsync(p.canvas, 'image/jpeg', mid);
          if (b.size <= maxBytes) {
            bestBlob = b;
            fitted = true;
            lo = mid;
          } else {
            hi = mid;
          }
        }
        if (!fitted) {
          for (const scale of [0.75, 0.55, 0.4, 0.25]) {
            const sc = document.createElement('canvas');
            sc.width = Math.max(100, Math.round(p.canvas.width * scale));
            sc.height = Math.max(100, Math.round(p.canvas.height * scale));
            sc.getContext('2d')!.drawImage(p.canvas, 0, 0, sc.width, sc.height);
            bestBlob = await canvasToBlobAsync(sc, 'image/jpeg', 0.35);
            if (bestBlob.size <= maxBytes) break;
          }
        }
      }
      downloadBlob(bestBlob, `${baseName}.jpg`);
      return Number((bestBlob.size / 1024).toFixed(1));
    }

    if (format === 'docx') {
      const buildDocxBlob = async (quality: number, scale: number): Promise<Blob> => {
        const sections = await Promise.all(
          pages.map(async (p) => {
            const sc = document.createElement('canvas');
            sc.width = Math.max(120, Math.round(p.canvas.width * scale));
            sc.height = Math.max(120, Math.round(p.canvas.height * scale));
            const sctx = sc.getContext('2d')!;
            sctx.fillStyle = '#FFFFFF';
            sctx.fillRect(0, 0, sc.width, sc.height);
            sctx.drawImage(p.canvas, 0, 0, sc.width, sc.height);
            const blob = await canvasToBlobAsync(sc, 'image/jpeg', quality);
            const buf = new Uint8Array(await blob.arrayBuffer());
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
                  children: [
                    new ImageRun({
                      data: buf,
                      transformation: { width: pxW, height: pxH },
                      type: 'jpg',
                    }),
                  ],
                }),
              ],
            };
          })
        );
        return Packer.toBlob(new Document({ sections }));
      };

      let bestBlob = await buildDocxBlob(0.75, 0.85);
      if (bestBlob.size > maxBytes) {
        for (const [q, sc] of [
          [0.5, 0.7],
          [0.35, 0.55],
          [0.25, 0.4],
        ] as const) {
          const b = await buildDocxBlob(q, sc);
          bestBlob = b;
          if (b.size <= maxBytes) break;
        }
      }
      downloadBlob(bestBlob, `${baseName}.docx`);
      return Number((bestBlob.size / 1024).toFixed(1));
    }

    // PNG / TIFF fallback using standard exportPages
    await exportPages(pages, format, baseName, dpi, watermark);
    return maxKb;
  };

  const handleConvertAndDownload = async () => {
    if (files.length === 0 || converting) return;
    if (!consumeAccessUse(`File Converter: ${targetFormat.toUpperCase()}`)) return;

    setConverting(true);
    const watermark = settings.requireWatermarkOnExport ? settings.watermarkText : undefined;

    try {
      if (outputMode === 'merge_single') {
        let pages = await buildExportPagesForItems(files);
        if ((targetFormat === 'jpg' || targetFormat === 'png') && pages.length > 1) {
          pages = stitchPagesVertically(pages);
        }
        const baseName = `Merged_${files.length}_Files_${Date.now()}`;
        const finalKb = limitFileSize
          ? await exportWithTargetSize(pages, targetFormat, baseName, targetSizeKb, watermark)
          : (await exportPages(pages, targetFormat, baseName, dpi, watermark), null);

        logPrintJob({
          jobName: `${baseName}.${targetFormat}`,
          studio: 'Document Studio',
          paperSize: pagePreset === 'fit' ? 'Fit Content' : PAGE_DIMS_MM[pagePreset].label,
          printerName: `File Converter (${targetFormat.toUpperCase()})`,
          format: targetFormat,
          colorMode: 'color',
          dpi,
          copies: 1,
        });
        logAudit(
          'Files Merged & Converted',
          'Document Studio',
          `Merged ${files.length} file(s) into ${baseName}.${targetFormat}${
            finalKb !== null ? ` (${finalKb} KB)` : ''
          }`
        );
        pushToast(
          'success',
          'Merged File Downloaded',
          `${files.length} file(s) combined into ${targetFormat.toUpperCase()}${
            finalKb !== null ? ` (${finalKb} KB)` : ''
          }.`
        );
      } else {
        for (const item of files) {
          let pages = await buildExportPagesForItems([item]);
          if ((targetFormat === 'jpg' || targetFormat === 'png') && pages.length > 1) {
            pages = stitchPagesVertically(pages);
          }
          const cleanName = item.name.replace(/\.[^.]+$/, '');
          if (limitFileSize) {
            await exportWithTargetSize(pages, targetFormat, cleanName, targetSizeKb, watermark);
          } else {
            await exportPages(pages, targetFormat, cleanName, dpi, watermark);
          }
        }

        logPrintJob({
          jobName: `Batch_${files.length}_Files.${targetFormat}`,
          studio: 'Document Studio',
          paperSize: pagePreset === 'fit' ? 'Fit Content' : PAGE_DIMS_MM[pagePreset].label,
          printerName: `File Converter Batch (${targetFormat.toUpperCase()})`,
          format: targetFormat,
          colorMode: 'color',
          dpi,
          copies: 1,
        });
        logAudit(
          'Batch File Conversion',
          'Document Studio',
          `Converted ${files.length} individual file(s) to ${targetFormat.toUpperCase()}`
        );
        pushToast(
          'success',
          'All Files Converted',
          `Downloaded ${files.length} separate ${targetFormat.toUpperCase()} file(s).`
        );
      }
    } catch (err) {
      pushToast(
        'error',
        'Conversion Failed',
        err instanceof Error ? err.message : 'Could not convert one or more files.'
      );
    } finally {
      setConverting(false);
    }
  };

  const handlePrintAll = async () => {
    if (files.length === 0) return;
    if (!consumeAccessUse('File Converter Print')) return;

    const pages = await buildExportPagesForItems(files);
    const watermark = settings.requireWatermarkOnExport ? settings.watermarkText : undefined;
    printPages(pages, `File Converter (${files.length} files)`, watermark);
  };

  const totalPages = files.reduce((sum, f) => sum + f.pageDataUrls.length, 0);
  const selectedFile = files.find((f) => f.id === selectedFileId) ?? files[0] ?? null;

  const summaryText =
    files.length > 0
      ? `${files.length} file(s) • ${totalPages} page(s) • ${
          outputMode === 'merge_single' ? 'Merge Single File' : 'Each File Separate'
        } • ${targetFormat.toUpperCase()}`
      : 'Upload any files to convert or merge into PDF / Word / Image';

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[#F4F6FA]">
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left Panel: Upload & File Queue */}
        <div className="w-full lg:w-[340px] xl:w-[360px] bg-white border-r border-slate-200 overflow-y-auto shrink-0 p-4 space-y-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
              1. Upload Multiple Files (Any Type)
            </p>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleFileInput}
              className="hidden"
            />
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={async (e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files?.length) {
                  await processIncomingFiles(e.dataTransfer.files);
                }
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`p-4 rounded-xl border-2 border-dashed text-center transition-all cursor-pointer ${
                dragOver
                  ? 'border-blue-600 bg-blue-50/70'
                  : 'border-slate-300 hover:border-blue-500 hover:bg-blue-50/30'
              }`}
            >
              {loadingFiles ? (
                <div className="flex items-center justify-center gap-2 text-xs font-semibold text-blue-700 py-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Processing files…</span>
                </div>
              ) : (
                <>
                  <Upload className="w-5 h-5 text-blue-600 mx-auto mb-1.5" />
                  <p className="text-xs font-semibold text-slate-800">
                    Click or Drop Multiple Files
                  </p>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    PDF, JPG, PNG, WebP, TXT, CSV, JSON, Code &amp; more
                  </p>
                </>
              )}
            </div>
          </div>

          {/* File Queue */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                File Queue ({files.length})
              </p>
              {files.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFiles([]);
                    setSelectedFileId(null);
                  }}
                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>

            {files.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                No files added yet. Upload 1 or more files to merge or convert.
              </p>
            ) : (
              <div className="space-y-1.5">
                {files.map((item, idx) => {
                  const active = selectedFile?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => setSelectedFileId(item.id)}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'border-blue-500 bg-blue-50/60'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="p-1.5 rounded-lg bg-slate-100 text-slate-600 shrink-0">
                          {item.kind === 'image' ? (
                            <ImageIcon className="w-3.5 h-3.5 text-amber-600" />
                          ) : item.kind === 'pdf' ? (
                            <FileText className="w-3.5 h-3.5 text-rose-600" />
                          ) : item.kind === 'text' ? (
                            <FileCode2 className="w-3.5 h-3.5 text-blue-600" />
                          ) : (
                            <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-800 truncate">
                            {idx + 1}. {item.name}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {formatBytes(item.sizeBytes)} • {item.pageDataUrls.length} page(s)
                          </p>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-0.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveFile(idx, -1)}
                          className="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                          title="Move Up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === files.length - 1}
                          onClick={() => moveFile(idx, 1)}
                          className="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                          title="Move Down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFile(item.id)}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Remove"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Center Dotted Canvas Preview */}
        <div
          className="flex-1 min-h-0 overflow-auto flex items-center justify-center p-6"
          style={{
            backgroundColor: '#EEF2F7',
            backgroundImage: 'radial-gradient(#CBD5E1 1.25px, transparent 1.25px)',
            backgroundSize: '18px 18px',
          }}
        >
          {selectedFile ? (
            <div className="flex flex-col items-center max-w-lg w-full">
              <div className="mb-3 px-3 py-1 rounded-full bg-white/90 border border-slate-200 shadow-sm text-[11px] font-medium text-slate-700">
                Previewing: <span className="font-bold">{selectedFile.name}</span> (
                {selectedFile.pageDataUrls.length} page
                {selectedFile.pageDataUrls.length > 1 ? 's' : ''})
              </div>
              <div className="space-y-4 max-h-[65vh] overflow-y-auto p-2 w-full flex flex-col items-center">
                {selectedFile.pageDataUrls.slice(0, 6).map((url, idx) => (
                  <div
                    key={idx}
                    className="bg-white rounded-xl shadow-lg border border-slate-300 overflow-hidden p-2 max-w-[360px] w-full"
                  >
                    <img
                      src={url}
                      alt={`${selectedFile.name} page ${idx + 1}`}
                      className="w-full h-auto object-contain rounded"
                    />
                  </div>
                ))}
                {selectedFile.pageDataUrls.length > 6 && (
                  <p className="text-xs text-slate-500">
                    +{selectedFile.pageDataUrls.length - 6} more page(s) included in output
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="text-center max-w-sm">
              <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200 shadow-sm flex items-center justify-center text-blue-600 mx-auto mb-3">
                <Layers className="w-7 h-7" />
              </div>
              <h3 className="text-sm font-bold text-slate-800">Universal File Converter &amp; PDF Merger</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Upload multiple images, PDFs, or text files on the left, choose{' '}
                <strong>Merge Single File</strong> or <strong>Each File Separate</strong>, select
                your output format, and download.
              </p>
            </div>
          )}
        </div>

        {/* Right Panel: Output Mode & Format Settings */}
        <div className="w-full lg:w-[300px] xl:w-[320px] bg-white border-l border-slate-200 overflow-y-auto shrink-0 p-4 space-y-4">
          {/* Output Mode */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              2. Output Mode
            </p>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setOutputMode('merge_single')}
                className={`w-full flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  outputMode === 'merge_single'
                    ? 'border-blue-600 bg-blue-50/70 text-blue-950'
                    : 'border-slate-200 hover:border-slate-300 text-slate-700'
                }`}
              >
                <Layers className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold">All Files in Single File (Merge)</p>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Combines all uploaded files into 1 merged output
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setOutputMode('each_separate')}
                className={`w-full flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  outputMode === 'each_separate'
                    ? 'border-blue-600 bg-blue-50/70 text-blue-950'
                    : 'border-slate-200 hover:border-slate-300 text-slate-700'
                }`}
              >
                <Files className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold">Convert Each File Separately</p>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Downloads each uploaded file individually
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Target Format */}
          <div className="space-y-2 pt-3 border-t border-slate-100">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              3. Select Output Format
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {FORMAT_OPTIONS.map((fmt) => {
                const active = targetFormat === fmt.key;
                return (
                  <button
                    key={fmt.key}
                    type="button"
                    onClick={() => setTargetFormat(fmt.key)}
                    className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">{fmt.label}</span>
                      {active && <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />}
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5">{fmt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Page Size & Quality */}
          <div className="space-y-2.5 pt-3 border-t border-slate-100">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              4. Page &amp; Quality
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {(['a4', 'letter', 'legal', 'fit'] as PagePreset[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPagePreset(key)}
                  className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                    pagePreset === key
                      ? 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  {key === 'fit' ? 'Fit Content' : key.toUpperCase()}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] font-semibold text-slate-600">Output DPI</span>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                {([150, 300] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setDpi(val)}
                    className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                      dpi === val
                        ? 'bg-white text-blue-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {val} DPI
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 5. Target File Size */}
          <div className="space-y-2.5 pt-3 border-t border-slate-100">
            <label className="flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                5. Target Download Size
              </span>
              <input
                type="checkbox"
                checked={limitFileSize}
                onChange={(e) => setLimitFileSize(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
            </label>

            {limitFileSize ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-600">Max Size (KB)</span>
                  <input
                    type="number"
                    min={20}
                    max={10240}
                    value={targetSizeKb}
                    onChange={(e) => setTargetSizeKb(Math.max(20, Number(e.target.value)))}
                    className="w-24 px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono font-bold text-blue-700 text-right"
                  />
                </div>
                <input
                  type="range"
                  min={50}
                  max={3000}
                  step={50}
                  value={Math.min(3000, targetSizeKb)}
                  onChange={(e) => setTargetSizeKb(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[100, 200, 300, 500, 1024, 2048].map((kb) => (
                    <button
                      key={kb}
                      type="button"
                      onClick={() => setTargetSizeKb(kb)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition-all cursor-pointer ${
                        targetSizeKb === kb
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-300'
                      }`}
                    >
                      {kb >= 1024 ? `${kb / 1024} MB` : `${kb} KB`}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">
                Auto (Best Quality). Enable to set a max KB/MB limit before download.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Export Bar */}
      <div className="bg-white border-t border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0">
          <span className="font-mono text-[11px] bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md text-slate-700 truncate">
            {summaryText}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <button
              type="button"
              disabled={files.length === 0 || converting}
              onClick={handleConvertAndDownload}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition-all disabled:opacity-45 cursor-pointer"
            >
              {converting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>
                {outputMode === 'merge_single'
                  ? `Merge & Download ${targetFormat.toUpperCase()}`
                  : `Convert All to ${targetFormat.toUpperCase()}`}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={files.length === 0 || converting}
            onClick={handlePrintAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-all disabled:opacity-45 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Now</span>
          </button>
        </div>
      </div>
    </div>
  );
};
