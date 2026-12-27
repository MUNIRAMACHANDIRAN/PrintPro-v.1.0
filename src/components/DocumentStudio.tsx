import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Upload,
  Crop,
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
  Wand2,
  Sparkles,
  Link2,
  Unlink2,
  Check,
  X,
  Lock,
  Grid2x2,
  FileText,
  Undo2,
  ScanLine,
  SunMedium,
} from 'lucide-react';
import {
  ColorMode,
  ExportFormat,
  FitMode,
  MarginSettings,
  Orientation,
  PaperSizeKey,
  PaperType,
  PrintQuality,
  UnitType,
} from '../types/app';
import {
  BACKGROUND_SWATCHES,
  DPI_PRESETS,
  PAPER_SIZES,
  PAPER_TYPES,
  PRINTER_PROFILES,
  PRINT_QUALITIES,
  mmToPx,
  mmToUnit,
  unitToMm,
} from '../lib/constants';
import {
  applyColorModeAndAdjustments,
  cropCanvas,
  detectAutoCropBounds,
  fileToDataUrl,
  loadImageElement,
  renderPdfPages,
} from '../lib/imageProcessing';
import {
  autoDetectDocumentQuad,
  autoCorrectDocument,
  DocumentQuad,
  enhanceCleanScan,
  Point2D,
  sharpenCanvas,
  warpPerspectiveQuad,
} from '../lib/documentScanner';
import { generateSampleScannedDocument } from '../lib/sampleAssets';
import { exportPages, printPages } from '../lib/exportEngine';
import { useApp } from '../context/AppContext';
import { ExportBar } from './ui/ExportBar';
import { PrinterSelect } from './ui/PrinterSelect';

export const DocumentStudio: React.FC = () => {
  const {
    settings,
    hasPermission,
    logPrintJob,
    logAudit,
    pushToast,
    sendToStudio,
    transfer,
    consumeTransfer,
    printers,
    defaultLocalPrinterId,
  } = useApp();

  const canModifyPrinter = hasPermission('printer_settings');
  const canUseEraser = hasPermission('magic_eraser');

  // Document source & PDF multi-page support
  const [sourcePages, setSourcePages] = useState<string[]>(() => [generateSampleScannedDocument()]);
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [previousSrc, setPreviousSrc] = useState<string | null>(null);
  const [docName, setDocName] = useState('Sample_Scanned_Invoice');
  const [loadingPdf, setLoadingPdf] = useState(false);

  // Transform & Crop
  const [rotation, setRotation] = useState(0);
  const [fineAngle, setFineAngle] = useState(0); // -25 to +25 deg manual straighten
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [cropTolerance, setCropTolerance] = useState(26);
  const [manualCropMode, setManualCropMode] = useState(false);
  // Normalized 0..1 4-corner perspective quad handles for CamScanner-style manual crop
  const [quadHandles, setQuadHandles] = useState<DocumentQuad | null>(null);
  const [draggingCorner, setDraggingCorner] = useState<keyof DocumentQuad | null>(null);
  const cropImgRef = useRef<HTMLImageElement | null>(null);
  const cropOverlayRef = useRef<HTMLDivElement | null>(null);

  // Page Size & Custom Size Settings
  const [paperSizeKey, setPaperSizeKey] = useState<PaperSizeKey>(settings.defaultPaperSize);
  const [orientation, setOrientation] = useState<Orientation>('portrait');
  const [fitMode, setFitMode] = useState<FitMode>('auto_resize');
  const [customUnit, setCustomUnit] = useState<UnitType>('mm');
  const [customW, setCustomW] = useState(210);
  const [customH, setCustomH] = useState(297);
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [tilePassportSheet, setTilePassportSheet] = useState(false);
  const [tileCount, setTileCount] = useState(8);

  const [margins, setMargins] = useState<MarginSettings>({
    top: 8,
    right: 8,
    bottom: 8,
    left: 8,
    linked: true,
  });

  // Color & Printer Settings
  const [printerId, setPrinterId] = useState(settings.defaultPrinterId);
  const [paperType, setPaperType] = useState<PaperType>('plain_a4');
  const [quality, setQuality] = useState<PrintQuality>(settings.defaultQuality);
  const [colorMode, setColorMode] = useState<ColorMode>(settings.defaultColorMode);
  const [dpi, setDpi] = useState(settings.defaultDpi);
  const [customDpiMode, setCustomDpiMode] = useState(false);
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [saturation, setSaturation] = useState(0);
  const [sharpness, setSharpness] = useState(0);
  const [copies, setCopies] = useState(1);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSrc = sourcePages[activePageIdx] ?? null;

  // Receive image transferred from Magic Eraser
  useEffect(() => {
    if (transfer && transfer.target === 'documents') {
      setPreviousSrc(activeSrc);
      setSourcePages([transfer.src]);
      setActivePageIdx(0);
      setDocName(transfer.label ?? 'Magic_Erased_Image');
      setRotation(0);
      setFineAngle(0);
      setFlipH(false);
      setFlipV(false);
      pushToast('success', 'Applied from Magic Eraser', 'Ready to resize, change background & print!');
      consumeTransfer();
    }
  }, [transfer, activeSrc, consumeTransfer, pushToast]);

  const sizeDef = PAPER_SIZES.find((p) => p.key === paperSizeKey) ?? PAPER_SIZES[0];
  const baseWidthMm =
    paperSizeKey === 'custom'
      ? Math.max(10, unitToMm(customW, customUnit, dpi))
      : sizeDef.widthMm;
  const baseHeightMm =
    paperSizeKey === 'custom'
      ? Math.max(10, unitToMm(customH, customUnit, dpi))
      : sizeDef.heightMm;

  const sheetW =
    orientation === 'landscape'
      ? Math.max(baseWidthMm, baseHeightMm)
      : Math.min(baseWidthMm, baseHeightMm);
  const sheetH =
    orientation === 'landscape'
      ? Math.min(baseWidthMm, baseHeightMm)
      : Math.max(baseWidthMm, baseHeightMm);

  const printer = printers.find((p) => p.id === printerId) ?? printers[0];

  // Auto-select detected OS default printer on startup
  useEffect(() => {
    if (defaultLocalPrinterId && printerId === settings.defaultPrinterId) {
      setPrinterId(defaultLocalPrinterId);
    }
  }, [defaultLocalPrinterId]);

  // Build transformed source canvas (rotate 90° + fine straighten angle + flip)
  const buildTransformedSource = useCallback(
    async (src: string): Promise<HTMLCanvasElement> => {
      const img = await loadImageElement(src);
      const totalRad = ((rotation + fineAngle) * Math.PI) / 180;
      const cAbs = Math.abs(Math.cos(totalRad));
      const sAbs = Math.abs(Math.sin(totalRad));
      const cw = Math.max(1, Math.round(img.width * cAbs + img.height * sAbs));
      const ch = Math.max(1, Math.round(img.width * sAbs + img.height * cAbs));
      const c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      const ctx = c.getContext('2d')!;
      if (bgColor !== 'transparent' && Math.abs(fineAngle) > 0.05) {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, cw, ch);
      }
      ctx.translate(cw / 2, ch / 2);
      ctx.rotate(totalRad);
      ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      return c;
    },
    [rotation, fineAngle, flipH, flipV, bgColor]
  );

  // Render final document onto exact target paper size canvas
  const renderPageToCanvas = useCallback(
    async (src: string, targetDpi: number): Promise<HTMLCanvasElement> => {
      const pxW = Math.max(180, mmToPx(sheetW, targetDpi));
      const pxH = Math.max(180, mmToPx(sheetH, targetDpi));
      const canvas = document.createElement('canvas');
      canvas.width = pxW;
      canvas.height = pxH;
      const ctx = canvas.getContext('2d')!;

      // Background color fill
      if (bgColor !== 'transparent') {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, pxW, pxH);
      }

      const transformed = await buildTransformedSource(src);
      const scale = pxW / sheetW;
      const mL = margins.left * scale;
      const mR = margins.right * scale;
      const mT = margins.top * scale;
      const mB = margins.bottom * scale;
      const availW = Math.max(10, pxW - mL - mR);
      const availH = Math.max(10, pxH - mT - mB);

      if (tilePassportSheet && (paperSizeKey === 'a4' || paperSizeKey === '4x6' || paperSizeKey === 'letter')) {
        // Auto-tile 35x45mm passport photos across selected sheet!
        const pW = 35 * scale;
        const pH = 45 * scale;
        const gap = 3.5 * scale;
        const cols = Math.max(1, Math.floor((availW + gap) / (pW + gap)));
        const rows = Math.max(1, Math.floor((availH + gap) / (pH + gap)));
        const totalSlots = Math.min(cols * rows, Math.max(1, tileCount));
        const usedCols = Math.min(cols, totalSlots);
        const usedRows = Math.ceil(totalSlots / cols);
        const gridW = usedCols * pW + (usedCols - 1) * gap;
        const gridH = usedRows * pH + (usedRows - 1) * gap;
        const startX = mL + (availW - gridW) / 2;
        const startY = mT + (availH - gridH) / 2;

        for (let i = 0; i < totalSlots; i++) {
          const r = Math.floor(i / cols);
          const c = i % cols;
          const dx = startX + c * (pW + gap);
          const dy = startY + r * (pH + gap);

          // Fill individual photo background swatch
          if (bgColor !== 'transparent') {
            ctx.fillStyle = bgColor;
            ctx.fillRect(dx, dy, pW, pH);
          }

          // Draw cover-fit portrait
          ctx.save();
          ctx.beginPath();
          ctx.rect(dx, dy, pW, pH);
          ctx.clip();
          const ratio = Math.max(pW / transformed.width, pH / transformed.height);
          const dw = transformed.width * ratio;
          const dh = transformed.height * ratio;
          ctx.drawImage(transformed, dx + (pW - dw) / 2, dy + (pH - dh) / 2, dw, dh);
          ctx.restore();

          // Cut line border
          ctx.strokeStyle = 'rgba(15,23,42,0.4)';
          ctx.lineWidth = Math.max(1, scale * 0.2);
          ctx.strokeRect(dx, dy, pW, pH);
        }
      } else {
        // Single document / image placement based on fitMode
        if (fitMode === 'stretch') {
          ctx.drawImage(transformed, mL, mT, availW, availH);
        } else if (fitMode === 'fill') {
          ctx.save();
          ctx.beginPath();
          ctx.rect(mL, mT, availW, availH);
          ctx.clip();
          const ratio = Math.max(availW / transformed.width, availH / transformed.height);
          const dw = transformed.width * ratio;
          const dh = transformed.height * ratio;
          ctx.drawImage(transformed, mL + (availW - dw) / 2, mT + (availH - dh) / 2, dw, dh);
          ctx.restore();
        } else {
          // auto_resize or fit — preserve aspect ratio cleanly inside printable area
          const ratio = Math.min(availW / transformed.width, availH / transformed.height);
          const dw = transformed.width * ratio;
          const dh = transformed.height * ratio;
          const dx = mL + (availW - dw) / 2;
          const dy = mT + (availH - dh) / 2;
          ctx.drawImage(transformed, dx, dy, dw, dh);
        }
      }

      // Color mode & adjustments
      applyColorModeAndAdjustments(ctx, pxW, pxH, colorMode, brightness, contrast, saturation);
      if (sharpness > 0) {
        const sharpened = sharpenCanvas(canvas, sharpness / 100);
        ctx.clearRect(0, 0, pxW, pxH);
        ctx.drawImage(sharpened, 0, 0);
      }
      return canvas;
    },
    [
      sheetW,
      sheetH,
      bgColor,
      buildTransformedSource,
      margins,
      tilePassportSheet,
      paperSizeKey,
      tileCount,
      fitMode,
      colorMode,
      brightness,
      contrast,
      saturation,
      sharpness,
    ]
  );

  // Live preview render (~110 DPI)
  useEffect(() => {
    if (!activeSrc || manualCropMode) return;
    let cancelled = false;
    (async () => {
      const rendered = await renderPageToCanvas(activeSrc, 110);
      if (cancelled || !previewCanvasRef.current) return;
      const dest = previewCanvasRef.current;
      dest.width = rendered.width;
      dest.height = rendered.height;
      const ctx = dest.getContext('2d')!;
      ctx.clearRect(0, 0, dest.width, dest.height);
      ctx.drawImage(rendered, 0, 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSrc, renderPageToCanvas, manualCropMode]);

  const handleFileUpload = async (file?: File) => {
    if (!file) return;
    try {
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        setLoadingPdf(true);
        const pages = await renderPdfPages(file, 2.0, 10);
        setLoadingPdf(false);
        if (pages.length === 0) {
          pushToast('error', 'Empty PDF document');
          return;
        }
        setPreviousSrc(activeSrc);
        setSourcePages(pages);
        setActivePageIdx(0);
        setDocName(file.name.replace(/\.pdf$/i, ''));
        setRotation(0);
        setFineAngle(0);
        setFlipH(false);
        setFlipV(false);
        pushToast('success', 'PDF Imported', `Loaded ${pages.length} page(s) ready to crop, resize & print.`);
      } else {
        const src = await fileToDataUrl(file);
        setPreviousSrc(activeSrc);
        setSourcePages([src]);
        setActivePageIdx(0);
        setDocName(file.name.replace(/\.[^.]+$/, ''));
        setRotation(0);
        setFineAngle(0);
        setFlipH(false);
        setFlipV(false);
        pushToast('success', 'Document loaded', file.name);
      }
    } catch {
      setLoadingPdf(false);
      pushToast('error', 'Failed to read file', 'Supported: JPG, PNG, WEBP, BMP, PDF.');
    }
  };

  const handleAutoStraightenAndCrop = async () => {
    if (!activeSrc) return;
    try {
      const transformed = await buildTransformedSource(activeSrc);
      const detected = autoDetectDocumentQuad(transformed);
      if (detected.confidence < 0.05) {
        pushToast('warning', 'Could not isolate edges', 'Try clicking "4-Corner Crop" to place corners manually.');
        return;
      }
      const straightened = warpPerspectiveQuad(transformed, detected.quad);
      setPreviousSrc(activeSrc);
      const newSrc = straightened.toDataURL('image/png');
      setSourcePages((prev) => prev.map((p, idx) => (idx === activePageIdx ? newSrc : p)));
      setRotation(0);
      setFineAngle(0);
      setFlipH(false);
      setFlipV(false);
      logAudit(
        'Auto Straighten & Crop',
        'Document Studio',
        `Detected 4 corners (${detected.angleDeg}° tilt), removed ${detected.removedAreaPct}% unwanted border/background.`
      );
      pushToast(
        'success',
        'Straightened & Cropped Cleanly!',
        `Fixed ${Math.abs(detected.angleDeg)}° rotation and removed ${detected.removedAreaPct}% unwanted background.`
      );
    } catch {
      pushToast('error', 'Auto Straighten failed');
    }
  };

  const handleAutoCorrectClearSharp = async (mode: 'magic_color' | 'bw_crisp' = 'magic_color') => {
    if (!activeSrc) return;
    try {
      const transformed = await buildTransformedSource(activeSrc);
      const corrected = autoCorrectDocument(transformed, mode, 0.9);
      setPreviousSrc(activeSrc);
      const newSrc = corrected.toDataURL('image/png');
      setSourcePages((prev) => prev.map((p, idx) => (idx === activePageIdx ? newSrc : p)));
      setRotation(0);
      setFineAngle(0);
      setFlipH(false);
      setFlipV(false);
      logAudit(
        'Auto Clear & Sharp Correction',
        'Document Studio',
        `Applied ${mode === 'magic_color' ? 'Magic Color Scan' : 'Crisp B&W Scan'} with adaptive shadow removal & sharpening on ${docName}.`
      );
      pushToast(
        'success',
        mode === 'magic_color' ? '1-Click Auto Clear & Sharp Applied!' : 'Crisp B&W Document Applied!',
        'Removed dark shadows, brightened paper to white, enhanced colors & sharpened text.'
      );
    } catch {
      pushToast('error', 'Auto correction failed');
    }
  };

  const handleCleanWhiteScan = async () => {
    if (!activeSrc) return;
    try {
      const transformed = await buildTransformedSource(activeSrc);
      const cleaned = enhanceCleanScan(transformed, 0.7);
      setPreviousSrc(activeSrc);
      const newSrc = cleaned.toDataURL('image/png');
      setSourcePages((prev) => prev.map((p, idx) => (idx === activePageIdx ? newSrc : p)));
      setRotation(0);
      setFineAngle(0);
      setFlipH(false);
      setFlipV(false);
      pushToast('success', 'Clean White Scan Applied!', 'Brightened paper background while keeping colors & text crisp.');
    } catch {
      pushToast('error', 'Enhancement failed');
    }
  };

  const handleAutoCrop = async () => {
    if (!activeSrc) return;
    try {
      const transformed = await buildTransformedSource(activeSrc);
      const bounds = detectAutoCropBounds(transformed, cropTolerance, 4);
      const trimmedPct =
        100 - Math.round(((bounds.w * bounds.h) / (transformed.width * transformed.height)) * 100);
      const cropped = cropCanvas(transformed, bounds);
      setPreviousSrc(activeSrc);
      const newSrc = cropped.toDataURL('image/png');
      setSourcePages((prev) => prev.map((p, idx) => (idx === activePageIdx ? newSrc : p)));
      setRotation(0);
      setFineAngle(0);
      setFlipH(false);
      setFlipV(false);
      logAudit('Auto Crop Executed', 'Document Studio', `Trimmed ${trimmedPct}% border area from ${docName}.`);
      pushToast(
        'success',
        'Auto Crop Complete!',
        trimmedPct > 1
          ? `Removed ${trimmedPct}% excess background/scanner border.`
          : 'Document edges are already tight.'
      );
    } catch {
      pushToast('error', 'Auto Crop failed');
    }
  };

  const handleConvertToA4 = () => {
    setPaperSizeKey('a4');
    setOrientation('portrait');
    setFitMode('auto_resize');
    setTilePassportSheet(false);
    setMargins({ top: 8, right: 8, bottom: 8, left: 8, linked: true });
    pushToast('success', 'Converted to A4 Paper', 'Auto-resized to fit 210 × 297 mm with crisp margins.');
  };

  const handleUndoCrop = () => {
    if (!previousSrc) return;
    setSourcePages((prev) => prev.map((p, idx) => (idx === activePageIdx ? previousSrc : p)));
    setPreviousSrc(null);
    setRotation(0);
    setFineAngle(0);
    pushToast('info', 'Reverted to previous version');
  };

  // Open Interactive 4-Corner Perspective Crop initialized with auto-detected corners
  const openPerspectiveCrop = async () => {
    if (manualCropMode) {
      setManualCropMode(false);
      setQuadHandles(null);
      return;
    }
    if (!activeSrc) return;
    const transformed = await buildTransformedSource(activeSrc);
    const detected = autoDetectDocumentQuad(transformed);
    const norm = (p: Point2D) => ({
      x: Math.max(0.01, Math.min(0.99, p.x / transformed.width)),
      y: Math.max(0.01, Math.min(0.99, p.y / transformed.height)),
    });
    if (detected.confidence >= 0.05 && detected.removedAreaPct >= 2) {
      setQuadHandles({
        tl: norm(detected.quad.tl),
        tr: norm(detected.quad.tr),
        br: norm(detected.quad.br),
        bl: norm(detected.quad.bl),
      });
    } else {
      setQuadHandles({
        tl: { x: 0.06, y: 0.06 },
        tr: { x: 0.94, y: 0.06 },
        br: { x: 0.94, y: 0.94 },
        bl: { x: 0.06, y: 0.94 },
      });
    }
    setManualCropMode(true);
  };

  const moveCornerDrag = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!draggingCorner || !quadHandles || !cropOverlayRef.current) return;
    const rect = cropOverlayRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setQuadHandles((prev) => (prev ? { ...prev, [draggingCorner]: { x, y } } : prev));
  };

  const endCornerDrag = () => {
    setDraggingCorner(null);
  };

  const applyManualCrop = async () => {
    if (!activeSrc || !quadHandles) return;
    const transformed = await buildTransformedSource(activeSrc);
    const denorm = (p: Point2D) => ({
      x: p.x * transformed.width,
      y: p.y * transformed.height,
    });
    const fullQuad: DocumentQuad = {
      tl: denorm(quadHandles.tl),
      tr: denorm(quadHandles.tr),
      br: denorm(quadHandles.br),
      bl: denorm(quadHandles.bl),
    };
    const warped = warpPerspectiveQuad(transformed, fullQuad);
    setPreviousSrc(activeSrc);
    const newSrc = warped.toDataURL('image/png');
    setSourcePages((prev) => prev.map((p, idx) => (idx === activePageIdx ? newSrc : p)));
    setRotation(0);
    setFineAngle(0);
    setFlipH(false);
    setFlipV(false);
    setManualCropMode(false);
    setQuadHandles(null);
    pushToast('success', 'Perspective Straighten & Crop Applied!', 'Warped flat with zero unwanted border.');
  };

  const updateMargin = (side: keyof Omit<MarginSettings, 'linked'>, val: number) => {
    const clean = Math.max(0, Math.min(50, val));
    setMargins((prev) =>
      prev.linked
        ? { top: clean, right: clean, bottom: clean, left: clean, linked: true }
        : { ...prev, [side]: clean }
    );
  };

  const buildAllExportPages = async () => {
    const effectiveDpi = Math.min(dpi, 450);
    const out = [];
    for (const src of sourcePages) {
      const c = await renderPageToCanvas(src, effectiveDpi);
      out.push({ canvas: c, widthMm: sheetW, heightMm: sheetH });
    }
    return out;
  };

  const handleExport = async (format: ExportFormat) => {
    setExporting(format);
    try {
      const pages = await buildAllExportPages();
      const watermark = settings.requireWatermarkOnExport ? settings.watermarkText : undefined;
      await exportPages(pages, format, `${docName}_${sizeDef.shortLabel}_${dpi}dpi`, dpi, watermark);
      logPrintJob({
        jobName: docName,
        studio: 'Document Studio',
        paperSize: `${sizeDef.shortLabel} (${Math.round(sheetW)}×${Math.round(sheetH)}mm)`,
        printerName: printer.name,
        format,
        colorMode,
        dpi,
        copies,
      });
      pushToast('success', `Exported ${format.toUpperCase()}`, `${pages.length} page(s) saved.`);
    } catch (e) {
      pushToast('error', 'Export failed', String(e));
    } finally {
      setExporting(null);
    }
  };

  const handlePrint = async () => {
    const pages = await buildAllExportPages();
    const watermark = settings.requireWatermarkOnExport ? settings.watermarkText : undefined;
    printPages(pages, docName, watermark);
    logPrintJob({
      jobName: docName,
      studio: 'Document Studio',
      paperSize: sizeDef.shortLabel,
      printerName: printer.name,
      format: 'PRINT',
      colorMode,
      dpi,
      copies,
    });
    pushToast('info', 'Print dialog opened', `Printer: ${printer.name} • ${copies} copy(ies)`);
  };

  const outPxW = mmToPx(sheetW, dpi);
  const outPxH = mmToPx(sheetH, dpi);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
        {/* LEFT PANEL — Upload, Auto Crop, Convert A4, Sizes */}
        <aside className="w-full lg:w-72 xl:w-80 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 overflow-y-auto shrink-0 p-4 space-y-4">
          {/* Upload */}
          <div className="space-y-2">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>{loadingPdf ? 'Loading PDF Pages…' : 'Upload Image or PDF'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files?.[0])}
            />
            <button
              onClick={() => {
                setPreviousSrc(activeSrc);
                setSourcePages([generateSampleScannedDocument()]);
                setActivePageIdx(0);
                setDocName('Sample_Scanned_Invoice');
                setRotation(0);
                setFlipH(false);
                setFlipV(false);
              }}
              className="w-full py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-600 cursor-pointer"
            >
              Load Sample Scan (Border Demo)
            </button>
          </div>

          {/* Multi-page PDF selector */}
          {sourcePages.length > 1 && (
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 inline-flex items-center gap-1">
                <FileText className="w-3.5 h-3.5 text-blue-600" />
                Page {activePageIdx + 1} / {sourcePages.length}
              </span>
              <div className="flex gap-1">
                <button
                  disabled={activePageIdx === 0}
                  onClick={() => setActivePageIdx((i) => Math.max(0, i - 1))}
                  className="px-2 py-0.5 rounded border border-slate-300 bg-white text-[11px] disabled:opacity-40 cursor-pointer"
                >
                  Prev
                </button>
                <button
                  disabled={activePageIdx === sourcePages.length - 1}
                  onClick={() => setActivePageIdx((i) => Math.min(sourcePages.length - 1, i + 1))}
                  className="px-2 py-0.5 rounded border border-slate-300 bg-white text-[11px] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}

          {/* Auto Crop & Convert to A4 Actions */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-800">Smart Document Scanner</h3>
            <button
              onClick={() => handleAutoCorrectClearSharp('magic_color')}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm shadow-indigo-600/25 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" /> 1-Click Auto Clear, White &amp; Sharp
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={handleAutoStraightenAndCrop}
                className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold shadow-xs cursor-pointer"
              >
                <ScanLine className="w-3.5 h-3.5" /> Auto Crop
              </button>
              <button
                onClick={() => handleAutoCorrectClearSharp('bw_crisp')}
                className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl border border-slate-300 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
              >
                Crisp B&amp;W Scan
              </button>
            </div>
            <p className="text-[10px] text-slate-500 leading-snug">
              Fixes dark/shadowed photos to pure white paper, boosts colors &amp; sharpens blurry text in 1 click.
            </p>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={openPerspectiveCrop}
                className={`flex items-center justify-center gap-1 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                  manualCropMode
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <Crop className="w-3.5 h-3.5" /> 4-Corner Crop
              </button>
              <button
                onClick={handleCleanWhiteScan}
                className="flex items-center justify-center gap-1 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-semibold cursor-pointer"
              >
                <SunMedium className="w-3.5 h-3.5" /> Clean White
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={handleAutoCrop}
                className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Auto Trim
              </button>
              <button
                onClick={handleConvertToA4}
                className="flex items-center justify-center gap-1 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold cursor-pointer"
              >
                Convert → A4
              </button>
            </div>

            {/* Fine Straighten Angle Slider */}
            <div className="pt-1 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-600">Straighten Angle</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-slate-700">{fineAngle.toFixed(1)}°</span>
                  {fineAngle !== 0 && (
                    <button
                      onClick={() => setFineAngle(0)}
                      className="text-[10px] text-blue-600 font-semibold cursor-pointer"
                    >
                      0°
                    </button>
                  )}
                </div>
              </div>
              <input
                type="range"
                min={-25}
                max={25}
                step={0.5}
                value={fineAngle}
                onChange={(e) => setFineAngle(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-500">Trim Tolerance</span>
              <input
                type="range"
                min={8}
                max={65}
                value={cropTolerance}
                onChange={(e) => setCropTolerance(Number(e.target.value))}
                className="flex-1"
              />
              <span className="font-mono text-slate-600 w-6 text-right">{cropTolerance}</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" /> 90°
              </button>
              <button
                onClick={() => setFlipH((f) => !f)}
                className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                title="Flip Horizontal"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" /> Flip H
              </button>
              <button
                onClick={() => setFlipV((f) => !f)}
                className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                title="Flip Vertical"
              >
                <FlipVertical2 className="w-3.5 h-3.5" /> Flip V
              </button>
              {previousSrc && (
                <button
                  onClick={handleUndoCrop}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                  title="Undo Crop/Change"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {canUseEraser && activeSrc && (
              <button
                onClick={() =>
                  sendToStudio({
                    src: activeSrc,
                    target: 'eraser',
                    label: docName,
                    returnTo: 'documents',
                  })
                }
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg border border-violet-200 bg-violet-50 hover:bg-violet-100 text-violet-700 text-xs font-semibold cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" /> Open in Magic Eraser
              </button>
            )}
          </div>

          {/* Paper Size Options */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-800">Select Print Size</h3>
            <select
              value={paperSizeKey}
              onChange={(e) => {
                const k = e.target.value as PaperSizeKey;
                setPaperSizeKey(k);
                if (k === 'id_card') setOrientation('landscape');
                else setOrientation('portrait');
              }}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white font-medium"
            >
              {PAPER_SIZES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap gap-1">
              {(['a4', 'legal', '4x6', 'id_card', 'passport_intl', 'custom'] as PaperSizeKey[]).map((k) => {
                const def = PAPER_SIZES.find((p) => p.key === k)!;
                return (
                  <button
                    key={k}
                    onClick={() => {
                      setPaperSizeKey(k);
                      if (k === 'id_card') setOrientation('landscape');
                      else setOrientation('portrait');
                    }}
                    className={`px-2 py-1 rounded-md text-[10.5px] font-semibold border cursor-pointer ${
                      paperSizeKey === k
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {def.shortLabel}
                  </button>
                );
              })}
            </div>

            {paperSizeKey === 'custom' && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="grid grid-cols-3 gap-1.5">
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500">Width</span>
                    <input
                      type="number"
                      min={1}
                      value={customW}
                      onChange={(e) => setCustomW(Math.max(1, Number(e.target.value)))}
                      className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs font-mono"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500">Height</span>
                    <input
                      type="number"
                      min={1}
                      value={customH}
                      onChange={(e) => setCustomH(Math.max(1, Number(e.target.value)))}
                      className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs font-mono"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500">Unit</span>
                    <select
                      value={customUnit}
                      onChange={(e) => {
                        const newUnit = e.target.value as UnitType;
                        const wMm = unitToMm(customW, customUnit, dpi);
                        const hMm = unitToMm(customH, customUnit, dpi);
                        setCustomUnit(newUnit);
                        setCustomW(mmToUnit(wMm, newUnit, dpi));
                        setCustomH(mmToUnit(hMm, newUnit, dpi));
                      }}
                      className="w-full px-1.5 py-1 rounded border border-slate-300 bg-white text-xs"
                    >
                      <option value="mm">mm</option>
                      <option value="cm">cm</option>
                      <option value="in">in</option>
                      <option value="px">px</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => setOrientation('portrait')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  orientation === 'portrait'
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                Portrait
              </button>
              <button
                onClick={() => setOrientation('landscape')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  orientation === 'landscape'
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                Landscape
              </button>
            </div>
          </div>

          {/* Fit / Auto Resize / Stretch Options */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-800">Size Fit Option</h3>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { key: 'auto_resize', label: 'Auto Resize' },
                { key: 'fit', label: 'Fit (Contain)' },
                { key: 'stretch', label: 'Stretch Fill' },
                { key: 'fill', label: 'Crop to Fill' },
              ].map((m) => (
                <button
                  key={m.key}
                  onClick={() => setFitMode(m.key as FitMode)}
                  className={`py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    fitMode === m.key
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {(paperSizeKey === 'a4' || paperSizeKey === '4x6' || paperSizeKey === 'letter') && (
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tilePassportSheet}
                    onChange={(e) => setTilePassportSheet(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <Grid2x2 className="w-3.5 h-3.5 text-blue-600" />
                  <span>Passport Photo Grid (35×45mm)</span>
                </label>
                {tilePassportSheet && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">Photos on sheet</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={tileCount}
                      onChange={(e) => setTileCount(Math.max(1, Math.min(30, Number(e.target.value))))}
                      className="w-16 px-2 py-0.5 rounded border border-slate-300 bg-white font-mono text-center"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Background Color Change */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-800">Background Color Change</h3>
            <div className="grid grid-cols-4 gap-1.5">
              {BACKGROUND_SWATCHES.map((sw) => (
                <button
                  key={sw.value}
                  onClick={() => setBgColor(sw.value)}
                  title={sw.label}
                  className={`h-7 rounded-lg border cursor-pointer transition-transform ${
                    sw.value === 'transparent' ? 'bg-checkerboard' : ''
                  } ${
                    bgColor === sw.value
                      ? 'ring-2 ring-blue-600 border-blue-600 scale-105'
                      : 'border-slate-300 hover:scale-105'
                  }`}
                  style={sw.value !== 'transparent' ? { backgroundColor: sw.value } : undefined}
                />
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={bgColor === 'transparent' ? '#FFFFFF' : bgColor}
                onChange={(e) => setBgColor(e.target.value)}
                className="w-8 h-7 rounded border border-slate-300 p-0.5 cursor-pointer"
              />
              <span className="font-mono text-[11px] text-slate-600">
                {bgColor === 'transparent' ? 'Transparent' : bgColor.toUpperCase()}
              </span>
            </div>
          </div>
        </aside>

        {/* CENTER PREVIEW / MANUAL CROP */}
        <main className="flex-1 bg-studio-grid flex flex-col min-w-0 overflow-hidden">
          <div className="px-4 py-2 bg-white/85 backdrop-blur-xs border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-slate-800 truncate max-w-48">{docName}</span>
              <span className="font-mono text-[11px] bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-md">
                {sheetW.toFixed(1)} × {sheetH.toFixed(1)} mm ({sizeDef.shortLabel})
              </span>
              <span className="font-mono text-[11px] bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded-md">
                {fitMode.replace('_', ' ').toUpperCase()}
              </span>
            </div>

            {manualCropMode && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-blue-700">Drag the 4 corner dots onto document corners</span>
                <button
                  onClick={applyManualCrop}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" /> Straighten &amp; Crop
                </button>
                <button
                  onClick={() => {
                    setManualCropMode(false);
                    setQuadHandles(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" /> Cancel
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-auto p-6 flex items-center justify-center">
            {manualCropMode && activeSrc && quadHandles ? (
              <div
                ref={cropOverlayRef}
                onMouseMove={moveCornerDrag}
                onMouseUp={endCornerDrag}
                onMouseLeave={endCornerDrag}
                className="relative select-none shadow-2xl ring-1 ring-slate-300 bg-white"
              >
                <img
                  ref={cropImgRef}
                  src={activeSrc}
                  alt="4-Corner Perspective Crop Source"
                  draggable={false}
                  className="block max-w-full max-h-[calc(100vh-240px)] w-auto h-auto pointer-events-none"
                />
                {/* SVG Quad Polygon Overlay */}
                <svg
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  <polygon
                    points={`${quadHandles.tl.x * 100},${quadHandles.tl.y * 100} ${quadHandles.tr.x * 100},${quadHandles.tr.y * 100} ${quadHandles.br.x * 100},${quadHandles.br.y * 100} ${quadHandles.bl.x * 100},${quadHandles.bl.y * 100}`}
                    fill="rgba(37, 99, 235, 0.14)"
                    stroke="#2563EB"
                    strokeWidth="0.6"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
                {/* 4 Draggable Corner Handles */}
                {(['tl', 'tr', 'br', 'bl'] as const).map((corner) => (
                  <div
                    key={corner}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setDraggingCorner(corner);
                    }}
                    title={`Drag ${corner.toUpperCase()} corner`}
                    className="absolute w-5 h-5 -ml-2.5 -mt-2.5 rounded-full bg-blue-600 border-2 border-white shadow-lg cursor-grab active:cursor-grabbing flex items-center justify-center hover:scale-125 transition-transform"
                    style={{
                      left: `${quadHandles[corner].x * 100}%`,
                      top: `${quadHandles[corner].y * 100}%`,
                    }}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  </div>
                ))}
              </div>
            ) : (
              <div
                className={`relative shadow-2xl shadow-slate-400/35 ring-1 ring-slate-300/80 rounded-sm overflow-hidden ${
                  bgColor === 'transparent' ? 'bg-checkerboard' : 'bg-white'
                }`}
              >
                <canvas
                  ref={previewCanvasRef}
                  className="block max-w-full max-h-[calc(100vh-235px)] w-auto h-auto object-contain"
                />
              </div>
            )}
          </div>
        </main>

        {/* RIGHT PANEL — Printer, Quality, Color, DPI, Adjustments & Margins */}
        <aside className="w-full lg:w-72 xl:w-80 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 overflow-y-auto shrink-0">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900">Printer, Color &amp; Resolution</h3>
            {!canModifyPrinter && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                <Lock className="w-2.5 h-2.5" /> Locked
              </span>
            )}
          </div>

          <fieldset disabled={!canModifyPrinter} className="p-4 space-y-4 disabled:opacity-65">
            <PrinterSelect
              value={printerId}
              onChange={(id, profile) => {
                setPrinterId(id);
                setPaperType(profile.recommendedPaper);
              }}
            />

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Copies</label>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={copies}
                  onChange={(e) => setCopies(Math.max(1, Number(e.target.value)))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Print Quality</label>
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as PrintQuality)}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  {PRINT_QUALITIES.map((q) => (
                    <option key={q.key} value={q.key}>
                      {q.label.split(' ')[0]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Paper Type</label>
              <select
                value={paperType}
                onChange={(e) => setPaperType(e.target.value as PaperType)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
              >
                {PAPER_TYPES.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label} ({p.gsm})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Color Mode</label>
              <div className="grid grid-cols-3 gap-1">
                {[
                  { key: 'color', label: 'Color' },
                  { key: 'grayscale', label: 'Grayscale' },
                  { key: 'bw', label: 'B&W' },
                ].map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setColorMode(m.key as ColorMode)}
                    className={`py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      colorMode === m.key
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Resolution Mode */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-700">Resolution Mode (DPI)</label>
                <label className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-blue-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customDpiMode}
                    onChange={(e) => setCustomDpiMode(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Custom
                </label>
              </div>
              {customDpiMode ? (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={72}
                    max={1200}
                    value={dpi}
                    onChange={(e) => setDpi(Math.max(72, Math.min(1200, Number(e.target.value) || 300)))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                  <span className="text-xs font-semibold text-slate-500">DPI</span>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-1">
                  {DPI_PRESETS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDpi(d)}
                      className={`py-1.5 rounded-lg text-[11px] font-mono font-semibold border cursor-pointer ${
                        dpi === d
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              )}
              <p className="font-mono text-[10.5px] text-slate-500">
                Pixels: {outPxW} × {outPxH} px @ {dpi} DPI
              </p>
            </div>

            {/* Image Enhancements */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-700">Image Adjustments</label>
                <button
                  type="button"
                  onClick={() => {
                    setBrightness(0);
                    setContrast(0);
                    setSaturation(0);
                    setSharpness(0);
                  }}
                  className="text-[10.5px] font-semibold text-blue-600 cursor-pointer"
                >
                  Reset
                </button>
              </div>
              {[
                { label: 'Brightness', val: brightness, set: setBrightness, min: -80, max: 80 },
                { label: 'Contrast', val: contrast, set: setContrast, min: -80, max: 80 },
                { label: 'Saturation', val: saturation, set: setSaturation, min: -80, max: 80 },
                { label: 'Sharpness', val: sharpness, set: setSharpness, min: 0, max: 150 },
              ].map((sl) => (
                <div key={sl.label}>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-600">{sl.label}</span>
                    <span className="font-mono text-slate-500">{sl.val}</span>
                  </div>
                  <input
                    type="range"
                    min={sl.min}
                    max={sl.max}
                    value={sl.val}
                    onChange={(e) => sl.set(Number(e.target.value))}
                    className="w-full"
                  />
                </div>
              ))}
            </div>

            {/* Margins */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-700">Margins (mm)</label>
                <button
                  type="button"
                  onClick={() => setMargins((m) => ({ ...m, linked: !m.linked }))}
                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-blue-600 cursor-pointer"
                >
                  {margins.linked ? <Link2 className="w-3 h-3" /> : <Unlink2 className="w-3 h-3" />}
                  {margins.linked ? 'Linked' : 'Free'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
                  <div key={side}>
                    <span className="block text-[10px] uppercase font-semibold text-slate-500 mb-0.5">
                      {side}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step={0.5}
                      value={margins[side]}
                      onChange={(e) => updateMargin(side, Number(e.target.value))}
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono"
                    />
                  </div>
                ))}
              </div>
            </div>
          </fieldset>
        </aside>
      </div>

      <ExportBar
        onExport={handleExport}
        onPrint={handlePrint}
        exporting={exporting}
        summaryText={`${printer.name} • ${sizeDef.shortLabel} (${Math.round(sheetW)}×${Math.round(sheetH)}mm) • ${dpi} DPI • ${colorMode.toUpperCase()}`}
      />
    </div>
  );
};
