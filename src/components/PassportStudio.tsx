import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Upload,
  Sparkles,
  Plus,
  Trash2,
  Wand2,
  Scissors,
  UserRound,
  Link2,
  Unlink2,
  Loader2,
  Lock,
  Grid3x3,
  Minus,
  Move,
} from 'lucide-react';
import {
  ColorMode,
  ExportFormat,
  MarginSettings,
  Orientation,
  PaperType,
  PrintQuality,
} from '../types/app';
import {
  BACKGROUND_SWATCHES,
  DPI_PRESETS,
  PAPER_TYPES,
  PASSPORT_PHOTO_PRESETS,
  PRINTER_PROFILES,
  PRINT_QUALITIES,
  mmToPx,
} from '../lib/constants';
import {
  applyColorModeAndAdjustments,
  fileToDataUrl,
  loadImageElement,
} from '../lib/imageProcessing';
import {
  AIProgressUpdate,
  removeBackgroundAI,
  removePortraitBackgroundSmart,
} from '../lib/portraitCutout';
import { generateSampleEraserPortrait } from '../lib/sampleAssets';
import { exportPages, printPages } from '../lib/exportEngine';
import { useApp } from '../context/AppContext';
import { ExportBar } from './ui/ExportBar';
import { PrinterSelect } from './ui/PrinterSelect';

type SheetSizeOption = '4x6' | 'a4' | '5x7' | 'legal';

interface PassportPhotoItem {
  id: string;
  label: string;
  src: string;
  copies: number;
  zoom: number;      // 1.0 - 2.2
  offsetY: number;   // -0.3 to +0.3
  offsetX: number;   // -0.3 to +0.3
  nameTag: string;
  dateTag: string;
}

const SHEET_DIMS: Record<SheetSizeOption, { label: string; w: number; h: number }> = {
  '4x6': { label: '4×6 Photo', w: 101.6, h: 152.4 },
  a4: { label: 'A4 Sheet', w: 210, h: 297 },
  '5x7': { label: '5×7 Photo', w: 127, h: 177.8 },
  legal: { label: 'Legal', w: 215.9, h: 355.6 },
};

export const PassportStudio: React.FC = () => {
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

  const [items, setItems] = useState<PassportPhotoItem[]>(() => [
    {
      id: 'pp_demo_1',
      label: 'Photo #1',
      src: generateSampleEraserPortrait(),
      copies: 8,
      zoom: 1.05,
      offsetY: -0.02,
      offsetX: 0,
      nameTag: '',
      dateTag: '',
    },
  ]);
  const [selectedId, setSelectedId] = useState<string>('pp_demo_1');

  // Sheet & Passport Size
  const [sheetKey, setSheetKey] = useState<SheetSizeOption>('4x6');
  const [orientation, setOrientation] = useState<Orientation>('landscape');
  const [presetKey, setPresetKey] = useState<string>('intl_35x45');
  const [customPhotoW, setCustomPhotoW] = useState(35);
  const [customPhotoH, setCustomPhotoH] = useState(45);
  const [autoFillSheet, setAutoFillSheet] = useState(true);
  // Free drag-to-move offset (in mm) relative to centered position on paper
  const [gridOffsetMm, setGridOffsetMm] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const dragStartRef = useRef<{ clientX: number; clientY: number; startX: number; startY: number } | null>(null);

  // Background, Borders & Guides
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [showBorder, setShowBorder] = useState(true);
  const [borderColor, setBorderColor] = useState('#334155');
  const [showCutMarks, setShowCutMarks] = useState(true);
  const [showNameDateStrip, setShowNameDateStrip] = useState(false);
  const [gapX, setGapX] = useState(3.5);
  const [gapY, setGapY] = useState(3.5);
  const [margins, setMargins] = useState<MarginSettings>({
    top: 4,
    right: 4,
    bottom: 4,
    left: 4,
    linked: true,
  });

  // Printer & Color Settings
  const [printerId, setPrinterId] = useState('canon_g3020');
  const [paperType, setPaperType] = useState<PaperType>('photo_glossy');
  const [quality, setQuality] = useState<PrintQuality>('high');
  const [colorMode, setColorMode] = useState<ColorMode>('color');
  const [dpi, setDpi] = useState<number>(300);
  const [customDpiMode, setCustomDpiMode] = useState(false);
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [sheetCopies, setSheetCopies] = useState(1);

  // AI BG Removal status
  const [aiProgress, setAiProgress] = useState<AIProgressUpdate | null>(null);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const addInputRef = useRef<HTMLInputElement | null>(null);

  const selected = items.find((x) => x.id === selectedId) ?? items[0];
  const printer = printers.find((p) => p.id === printerId) ?? printers[0];

  // Auto-select detected OS default printer on startup
  useEffect(() => {
    if (defaultLocalPrinterId && printerId === 'canon_g3020') {
      setPrinterId(defaultLocalPrinterId);
    }
  }, [defaultLocalPrinterId]);

  // Consume transfer from Magic Eraser
  useEffect(() => {
    if (transfer && transfer.target === 'passport') {
      setItems((prev) =>
        prev.map((it) => (it.id === selectedId ? { ...it, src: transfer.src } : it))
      );
      pushToast('success', 'Portrait applied from Magic Eraser', 'Ready for 4×6 / A4 passport sheet!');
      consumeTransfer();
    }
  }, [transfer, selectedId, consumeTransfer, pushToast]);

  const baseSheet = SHEET_DIMS[sheetKey];
  const sheetW = orientation === 'landscape' ? Math.max(baseSheet.w, baseSheet.h) : Math.min(baseSheet.w, baseSheet.h);
  const sheetH = orientation === 'landscape' ? Math.min(baseSheet.w, baseSheet.h) : Math.max(baseSheet.w, baseSheet.h);

  const preset = PASSPORT_PHOTO_PRESETS.find((p) => p.key === presetKey) ?? PASSPORT_PHOTO_PRESETS[0];
  const photoW = presetKey === 'custom' ? Math.max(10, customPhotoW) : preset.widthMm;
  const photoH = presetKey === 'custom' ? Math.max(10, customPhotoH) : preset.heightMm;

  const computeGrid = useCallback(() => {
    const usableW = Math.max(10, sheetW - margins.left - margins.right);
    const usableH = Math.max(10, sheetH - margins.top - margins.bottom);
    const cols = Math.max(1, Math.floor((usableW + gapX) / (photoW + gapX)));
    const rows = Math.max(1, Math.floor((usableH + gapY) / (photoH + gapY)));
    return { cols, rows, capacity: cols * rows };
  }, [sheetW, sheetH, margins, gapX, gapY, photoW, photoH]);

  const grid = computeGrid();

  // Build list of slots to draw on the sheet
  const buildSlots = useCallback((): PassportPhotoItem[] => {
    if (autoFillSheet && items.length > 0) {
      const filled: PassportPhotoItem[] = [];
      for (let i = 0; i < grid.capacity; i++) {
        filled.push(items[i % items.length]);
      }
      return filled;
    }
    const list: PassportPhotoItem[] = [];
    for (const it of items) {
      for (let i = 0; i < Math.max(0, it.copies); i++) {
        list.push(it);
      }
    }
    return list.slice(0, grid.capacity);
  }, [autoFillSheet, items, grid.capacity]);

  const renderSheet = useCallback(
    async (targetDpi: number): Promise<HTMLCanvasElement> => {
      const pxW = Math.max(200, mmToPx(sheetW, targetDpi));
      const pxH = Math.max(200, mmToPx(sheetH, targetDpi));
      const canvas = document.createElement('canvas');
      canvas.width = pxW;
      canvas.height = pxH;
      const ctx = canvas.getContext('2d')!;

      // Always white paper sheet background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, pxW, pxH);

      const scale = pxW / sheetW;
      const pw = photoW * scale;
      const ph = photoH * scale;
      const gx = gapX * scale;
      const gy = gapY * scale;

      const slots = buildSlots();
      const total = slots.length;
      if (total === 0) return canvas;

      const usedCols = Math.min(grid.cols, total);
      const usedRows = Math.ceil(total / grid.cols);
      const gridW = usedCols * pw + (usedCols - 1) * gx;
      const gridH = usedRows * ph + (usedRows - 1) * gy;
      const centeredX =
        margins.left * scale + Math.max(0, (sheetW - margins.left - margins.right) * scale - gridW) / 2;
      const centeredY =
        margins.top * scale + Math.max(0, (sheetH - margins.top - margins.bottom) * scale - gridH) / 2;

      const rawX = centeredX + gridOffsetMm.x * scale;
      const rawY = centeredY + gridOffsetMm.y * scale;
      const startX = Math.max(2 * scale, Math.min(pxW - gridW - 2 * scale, rawX));
      const startY = Math.max(2 * scale, Math.min(pxH - gridH - 2 * scale, rawY));

      const imgCache = new Map<string, HTMLImageElement>();
      for (const s of slots) {
        if (!imgCache.has(s.src)) {
          try {
            imgCache.set(s.src, await loadImageElement(s.src));
          } catch {
            // skip
          }
        }
      }

      for (let i = 0; i < total; i++) {
        const slot = slots[i];
        const r = Math.floor(i / grid.cols);
        const c = i % grid.cols;
        const x = startX + c * (pw + gx);
        const y = startY + r * (ph + gy);

        // Background color behind each passport photo
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, pw, ph);
        ctx.clip();

        ctx.fillStyle = bgColor === 'transparent' ? '#FFFFFF' : bgColor;
        ctx.fillRect(x, y, pw, ph);

        const img = imgCache.get(slot.src);
        if (img) {
          const stripH = showNameDateStrip && (slot.nameTag || slot.dateTag) ? ph * 0.14 : 0;
          const availH = ph - stripH;
          const coverRatio = Math.max(pw / img.width, availH / img.height) * slot.zoom;
          const dw = img.width * coverRatio;
          const dh = img.height * coverRatio;
          const dx = x + (pw - dw) / 2 + slot.offsetX * pw;
          const dy = y + (availH - dh) / 2 + slot.offsetY * availH;
          ctx.drawImage(img, dx, dy, dw, dh);

          // Optional Name & Date strip underneath portrait
          if (stripH > 0) {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(x, y + ph - stripH, pw, stripH);
            ctx.fillStyle = '#0F172A';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const f1 = Math.max(6, Math.round(stripH * 0.34));
            const f2 = Math.max(5, Math.round(stripH * 0.28));
            if (slot.nameTag && slot.dateTag) {
              ctx.font = `700 ${f1}px Inter, Arial, sans-serif`;
              ctx.fillText(slot.nameTag.toUpperCase(), x + pw / 2, y + ph - stripH * 0.66);
              ctx.font = `600 ${f2}px Inter, Arial, sans-serif`;
              ctx.fillText(slot.dateTag, x + pw / 2, y + ph - stripH * 0.26);
            } else {
              ctx.font = `700 ${f1}px Inter, Arial, sans-serif`;
              ctx.fillText((slot.nameTag || slot.dateTag).toUpperCase(), x + pw / 2, y + ph - stripH / 2);
            }
          }
        }
        ctx.restore();

        // Thin photo cut border
        if (showBorder) {
          ctx.strokeStyle = borderColor;
          ctx.lineWidth = Math.max(1, scale * 0.25);
          ctx.strokeRect(x, y, pw, ph);
        }

        // Subtle scissor crop ticks
        if (showCutMarks) {
          const tick = Math.min(2.2, gapX * 0.45) * scale;
          if (tick > 1) {
            ctx.strokeStyle = 'rgba(100,116,139,0.75)';
            ctx.lineWidth = Math.max(0.8, scale * 0.16);
            ctx.beginPath();
            ctx.moveTo(x - tick, y);
            ctx.lineTo(x, y);
            ctx.moveTo(x, y - tick);
            ctx.lineTo(x, y);
            ctx.moveTo(x + pw, y);
            ctx.lineTo(x + pw + tick, y);
            ctx.moveTo(x + pw, y - tick);
            ctx.lineTo(x + pw, y);
            ctx.moveTo(x - tick, y + ph);
            ctx.lineTo(x, y + ph);
            ctx.moveTo(x, y + ph);
            ctx.lineTo(x, y + ph + tick);
            ctx.moveTo(x + pw, y + ph);
            ctx.lineTo(x + pw + tick, y + ph);
            ctx.moveTo(x + pw, y + ph);
            ctx.lineTo(x + pw, y + ph + tick);
            ctx.stroke();
          }
        }
      }

      applyColorModeAndAdjustments(ctx, pxW, pxH, colorMode, brightness, contrast, 0);
      return canvas;
    },
    [
      sheetW,
      sheetH,
      photoW,
      photoH,
      gapX,
      gapY,
      margins,
      grid.cols,
      buildSlots,
      bgColor,
      showNameDateStrip,
      showBorder,
      borderColor,
      showCutMarks,
      colorMode,
      brightness,
      contrast,
      gridOffsetMm,
    ]
  );

  // Live preview render
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const rendered = await renderSheet(130);
      if (cancelled || !previewCanvasRef.current) return;
      const dest = previewCanvasRef.current;
      dest.width = rendered.width;
      dest.height = rendered.height;
      dest.getContext('2d')!.drawImage(rendered, 0, 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [renderSheet]);

  const handleUploadReplace = async (file?: File) => {
    if (!file || !selected) return;
    const src = await fileToDataUrl(file);
    setItems((prev) =>
      prev.map((it) => (it.id === selected.id ? { ...it, src, label: file.name.replace(/\.[^.]+$/, '') } : it))
    );
    pushToast('success', 'Photo loaded', 'Click "AI Remove Background" for a clean studio cutout (keeps white shirts!).');
  };

  const handleAddNewPerson = async (file?: File) => {
    if (!file) return;
    const src = await fileToDataUrl(file);
    const id = `pp_${Date.now()}`;
    setAutoFillSheet(false);
    setItems((prev) => [
      ...prev,
      {
        id,
        label: file.name.replace(/\.[^.]+$/, ''),
        src,
        copies: 4,
        zoom: 1.0,
        offsetY: 0,
        offsetX: 0,
        nameTag: '',
        dateTag: '',
      },
    ]);
    setSelectedId(id);
    pushToast('success', 'Added to sheet', 'Adjust copy count per person anytime.');
  };

  const handleAIRemoveBackground = async () => {
    if (!selected || aiProgress) return;
    setAiProgress({ stage: 'Starting AI Portrait Cutout…', percent: 3 });
    try {
      const outUrl = await removeBackgroundAI(selected.src, setAiProgress);
      setItems((prev) => prev.map((it) => (it.id === selected.id ? { ...it, src: outUrl } : it)));
      if (bgColor === 'transparent') setBgColor('#FFFFFF');
      logAudit('AI Portrait Cutout', 'Passport Studio', `Cleanly removed background for ${selected.label}.`);
      pushToast('success', 'AI Cutout Complete!', 'Person, hair & shirt preserved cleanly. Pick any background color!');
    } catch {
      // Automatic fallback to edge-aware offline cutout
      try {
        setAiProgress({ stage: 'Using offline edge-aware portrait cutout…', percent: 70 });
        const img = await loadImageElement(selected.src);
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        c.getContext('2d')!.drawImage(img, 0, 0);
        removePortraitBackgroundSmart(c, 26, 20);
        const outUrl = c.toDataURL('image/png');
        setItems((prev) => prev.map((it) => (it.id === selected.id ? { ...it, src: outUrl } : it)));
        pushToast('warning', 'Used Offline Smart Cutout', 'AI model could not download right now. You can fine-tune in Magic Eraser.');
      } catch {
        pushToast('error', 'Background removal failed');
      }
    } finally {
      setAiProgress(null);
    }
  };

  const handleOneClickAutoFill = () => {
    setAutoFillSheet(true);
    setGridOffsetMm({ x: 0, y: 0 });
    pushToast(
      'success',
      `Auto-Filled ${SHEET_DIMS[sheetKey].label}!`,
      `Arranged ${grid.cols} × ${grid.rows} = ${grid.capacity} passport photos (${photoW}×${photoH} mm).`
    );
  };

  const snapGridPosition = (pos: 'top_left' | 'top_center' | 'center' | 'bottom_center') => {
    const total = buildSlots().length;
    if (total === 0) return;
    const usedCols = Math.min(grid.cols, total);
    const usedRows = Math.ceil(total / grid.cols);
    const gridWmm = usedCols * photoW + (usedCols - 1) * gapX;
    const gridHmm = usedRows * photoH + (usedRows - 1) * gapY;
    const centeredXmm = margins.left + Math.max(0, sheetW - margins.left - margins.right - gridWmm) / 2;
    const centeredYmm = margins.top + Math.max(0, sheetH - margins.top - margins.bottom - gridHmm) / 2;

    if (pos === 'center') {
      setGridOffsetMm({ x: 0, y: 0 });
    } else if (pos === 'top_left') {
      setGridOffsetMm({
        x: Number((margins.left - centeredXmm).toFixed(1)),
        y: Number((margins.top - centeredYmm).toFixed(1)),
      });
    } else if (pos === 'top_center') {
      setGridOffsetMm({
        x: 0,
        y: Number((margins.top - centeredYmm).toFixed(1)),
      });
    } else if (pos === 'bottom_center') {
      setGridOffsetMm({
        x: 0,
        y: Number((sheetH - margins.bottom - gridHmm - centeredYmm).toFixed(1)),
      });
    }
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setIsDraggingSheet(true);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startX: gridOffsetMm.x,
      startY: gridOffsetMm.y,
    };
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDraggingSheet || !dragStartRef.current || !previewCanvasRef.current) return;
    const rect = previewCanvasRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const mmPerScreenPxX = sheetW / rect.width;
    const mmPerScreenPxY = sheetH / rect.height;
    const dxMm = (e.clientX - dragStartRef.current.clientX) * mmPerScreenPxX;
    const dyMm = (e.clientY - dragStartRef.current.clientY) * mmPerScreenPxY;
    setGridOffsetMm({
      x: Number((dragStartRef.current.startX + dxMm).toFixed(1)),
      y: Number((dragStartRef.current.startY + dyMm).toFixed(1)),
    });
  };

  const handleCanvasMouseUp = () => {
    setIsDraggingSheet(false);
    dragStartRef.current = null;
  };

  const setExactCopies = (count: number) => {
    if (!selected) return;
    const clean = Math.max(1, Math.min(grid.capacity, count));
    setAutoFillSheet(false);
    setItems((prev) => prev.map((it) => (it.id === selected.id ? { ...it, copies: clean } : it)));
  };

  const updateMargin = (side: keyof Omit<MarginSettings, 'linked'>, val: number) => {
    const clean = Math.max(0, Math.min(25, val));
    setMargins((prev) =>
      prev.linked
        ? { top: clean, right: clean, bottom: clean, left: clean, linked: true }
        : { ...prev, [side]: clean }
    );
  };

  const handleExport = async (format: ExportFormat) => {
    setExporting(format);
    try {
      const effectiveDpi = sheetKey === 'a4' ? Math.min(dpi, 400) : Math.min(dpi, 600);
      const canvas = await renderSheet(effectiveDpi);
      const watermark = settings.requireWatermarkOnExport ? settings.watermarkText : undefined;
      await exportPages(
        [{ canvas, widthMm: sheetW, heightMm: sheetH }],
        format,
        `Passport_${sheetKey.toUpperCase()}_${grid.capacity}up_${dpi}dpi`,
        dpi,
        watermark
      );
      logPrintJob({
        jobName: `Passport_${sheetKey.toUpperCase()}`,
        studio: 'Passport Studio',
        paperSize: `${SHEET_DIMS[sheetKey].label} (${orientation})`,
        printerName: printer.name,
        format,
        colorMode,
        dpi,
        copies: sheetCopies,
      });
      pushToast('success', `Exported ${format.toUpperCase()}`, `${buildSlots().length} passport photos on ${SHEET_DIMS[sheetKey].label}.`);
    } catch (e) {
      pushToast('error', 'Export failed', String(e));
    } finally {
      setExporting(null);
    }
  };

  const handlePrint = async () => {
    const effectiveDpi = sheetKey === 'a4' ? Math.min(dpi, 400) : Math.min(dpi, 600);
    const canvas = await renderSheet(effectiveDpi);
    const watermark = settings.requireWatermarkOnExport ? settings.watermarkText : undefined;
    printPages([{ canvas, widthMm: sheetW, heightMm: sheetH }], `Passport ${sheetKey.toUpperCase()} Print`, watermark);
    logPrintJob({
      jobName: `Passport_Print_${sheetKey.toUpperCase()}`,
      studio: 'Passport Studio',
      paperSize: SHEET_DIMS[sheetKey].label,
      printerName: printer.name,
      format: 'PRINT',
      colorMode,
      dpi,
      copies: sheetCopies,
    });
    pushToast('info', 'Print dialog opened', `${buildSlots().length} photo(s) • ${SHEET_DIMS[sheetKey].label} • ${printer.name}`);
  };

  const activePhotoCount = buildSlots().length;
  const outPxW = mmToPx(sheetW, dpi);
  const outPxH = mmToPx(sheetH, dpi);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
        {/* LEFT PANEL — Upload, AI Cutout, Sheet Size & Auto-Fill Copies */}
        <aside className="w-full lg:w-76 xl:w-80 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 overflow-y-auto shrink-0 p-4 space-y-4">
          {/* Print Sheet Size Big Selector */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-800">1. Print Paper Size</h3>
            <div className="grid grid-cols-2 gap-1.5">
              {(['4x6', 'a4', '5x7', 'legal'] as SheetSizeOption[]).map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    setSheetKey(k);
                    if (k === '4x6') setOrientation('landscape');
                    else setOrientation('portrait');
                    setAutoFillSheet(true);
                  }}
                  className={`py-2 px-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    sheetKey === k
                      ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {SHEET_DIMS[k].label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => setOrientation('portrait')}
                className={`py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                  orientation === 'portrait'
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                Portrait
              </button>
              <button
                onClick={() => setOrientation('landscape')}
                className={`py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                  orientation === 'landscape'
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                Landscape
              </button>
            </div>
          </div>

          {/* Auto Fill & Copies Hero Block */}
          <div className="p-3.5 rounded-xl bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200 space-y-2.5">
            <button
              onClick={handleOneClickAutoFill}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              <Grid3x3 className="w-4 h-4" />
              <span>Auto Fill Full Sheet ({grid.capacity} Photos)</span>
            </button>

            <div className="flex flex-wrap gap-1">
              {[4, 6, 8, 12, 16, 24, 30]
                .filter((n) => n <= grid.capacity)
                .map((n) => (
                  <button
                    key={n}
                    onClick={() => setExactCopies(n)}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold border cursor-pointer ${
                      !autoFillSheet && selected?.copies === n && items.length === 1
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-blue-200 text-blue-800 hover:bg-blue-100'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              <button
                onClick={handleOneClickAutoFill}
                className={`px-2 py-1 rounded-md text-[11px] font-bold border cursor-pointer ${
                  autoFillSheet
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-blue-200 text-blue-800 hover:bg-blue-100'
                }`}
              >
                MAX ({grid.capacity})
              </button>
            </div>

            {selected && !autoFillSheet && (
              <div className="flex items-center justify-between pt-1 text-xs">
                <span className="font-semibold text-slate-700">Copies of selected photo</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setExactCopies(selected.copies - 1)}
                    className="p-1 rounded border border-slate-300 bg-white cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={grid.capacity}
                    value={selected.copies}
                    onChange={(e) => setExactCopies(Number(e.target.value))}
                    className="w-12 py-0.5 text-center rounded border border-slate-300 bg-white font-mono text-xs"
                  />
                  <button
                    onClick={() => setExactCopies(selected.copies + 1)}
                    className="p-1 rounded border border-slate-300 bg-white cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Photo List & Upload */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800">2. Portrait Photo(s)</h3>
              <button
                onClick={() => addInputRef.current?.click()}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add Person
              </button>
              <input
                ref={addInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleAddNewPerson(e.target.files?.[0])}
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" /> Upload Photo
              </button>
              {canUseEraser && selected && (
                <button
                  onClick={() =>
                    sendToStudio({
                      src: selected.src,
                      target: 'eraser',
                      label: selected.label,
                      returnTo: 'passport',
                    })
                  }
                  className="flex items-center justify-center gap-1 py-2 rounded-xl border border-violet-200 bg-violet-50 hover:bg-violet-100 text-violet-700 text-xs font-semibold cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5" /> Touch-Up
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleUploadReplace(e.target.files?.[0])}
              />
            </div>

            {/* AI Portrait Background Removal Button */}
            <button
              disabled={aiProgress !== null}
              onClick={handleAIRemoveBackground}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-sm disabled:opacity-75 cursor-pointer"
            >
              {aiProgress ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {aiProgress ? aiProgress.stage : 'AI Remove Background (Keep Shirt!)'}
              </span>
            </button>
            {aiProgress && (
              <div className="h-1.5 rounded-full bg-violet-100 overflow-hidden">
                <div
                  className="h-full bg-violet-600 transition-all duration-300"
                  style={{ width: `${aiProgress.percent}%` }}
                />
              </div>
            )}

            {/* Multi-photo queue */}
            {items.length > 1 && (
              <div className="space-y-1 max-h-28 overflow-y-auto pt-1">
                {items.map((it) => (
                  <div
                    key={it.id}
                    onClick={() => setSelectedId(it.id)}
                    className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-xs cursor-pointer ${
                      it.id === selectedId
                        ? 'border-blue-400 bg-blue-50'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 truncate font-medium">
                      <UserRound className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      {it.label}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="font-mono text-[10px] text-slate-500">×{it.copies}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = items.filter((x) => x.id !== it.id);
                          setItems(next);
                          if (selectedId === it.id && next[0]) setSelectedId(next[0].id);
                        }}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Background Color Change */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-800">3. Background Color Change</h3>
            <div className="grid grid-cols-4 gap-1.5">
              {BACKGROUND_SWATCHES.filter((s) => s.value !== 'transparent').map((sw) => (
                <button
                  key={sw.value}
                  onClick={() => setBgColor(sw.value)}
                  title={sw.label}
                  className={`h-7 rounded-lg border cursor-pointer transition-transform ${
                    bgColor === sw.value
                      ? 'ring-2 ring-blue-600 border-blue-600 scale-105'
                      : 'border-slate-300 hover:scale-105'
                  }`}
                  style={{ backgroundColor: sw.value }}
                />
              ))}
              <input
                type="color"
                value={bgColor === 'transparent' ? '#FFFFFF' : bgColor}
                onChange={(e) => setBgColor(e.target.value)}
                title="Custom Background Color"
                className="w-full h-7 rounded-lg border border-slate-300 p-0.5 cursor-pointer"
              />
            </div>
          </div>

          {/* Passport Size Standard */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-800">4. Passport Photo Size</h3>
            <select
              value={presetKey}
              onChange={(e) => setPresetKey(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white font-medium"
            >
              {PASSPORT_PHOTO_PRESETS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
            {presetKey === 'custom' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-[10px] font-semibold text-slate-500">Width (mm)</span>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={customPhotoW}
                    onChange={(e) => setCustomPhotoW(Math.max(10, Number(e.target.value)))}
                    className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <span className="text-[10px] font-semibold text-slate-500">Height (mm)</span>
                  <input
                    type="number"
                    min={10}
                    max={120}
                    value={customPhotoH}
                    onChange={(e) => setCustomPhotoH(Math.max(10, Number(e.target.value)))}
                    className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                  />
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* CENTER LIVE SHEET PREVIEW */}
        <main className="flex-1 bg-studio-grid flex flex-col min-w-0 overflow-hidden">
          <div className="px-4 py-2 bg-white/85 backdrop-blur-xs border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-slate-800">Live Passport Sheet</span>
              <span className="font-mono text-[11px] bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-md">
                {SHEET_DIMS[sheetKey].label} ({sheetW}×{sheetH} mm)
              </span>
              <span className="font-mono text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md">
                {activePhotoCount} / {grid.capacity} photos ({grid.cols}×{grid.rows})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
                <Move className="w-3 h-3" /> Drag photos anywhere on paper
              </span>
              <button
                onClick={() => snapGridPosition('top_left')}
                className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[10.5px] font-semibold text-slate-700 cursor-pointer"
              >
                Top-Left
              </button>
              <button
                onClick={() => snapGridPosition('top_center')}
                className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[10.5px] font-semibold text-slate-700 cursor-pointer"
              >
                Top
              </button>
              <button
                onClick={() => snapGridPosition('center')}
                className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[10.5px] font-semibold text-slate-700 cursor-pointer"
              >
                Center
              </button>
              <button
                onClick={() => snapGridPosition('bottom_center')}
                className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[10.5px] font-semibold text-slate-700 cursor-pointer"
              >
                Bottom
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-6 flex items-center justify-center">
            <div className="relative bg-white shadow-2xl shadow-slate-400/35 ring-1 ring-slate-300/80 rounded-sm overflow-hidden">
              <canvas
                ref={previewCanvasRef}
                onMouseDown={handleCanvasMouseDown}
                onMouseMove={handleCanvasMouseMove}
                onMouseUp={handleCanvasMouseUp}
                onMouseLeave={handleCanvasMouseUp}
                title="Click and drag to move passport photos anywhere on the paper"
                className={`block max-w-full max-h-[calc(100vh-235px)] w-auto h-auto object-contain select-none ${
                  isDraggingSheet ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              />
            </div>
          </div>
        </main>

        {/* RIGHT PANEL — Framing, Name/Date, Borders, Printer & DPI */}
        <aside className="w-full lg:w-72 xl:w-80 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 overflow-y-auto shrink-0 p-4 space-y-4">
          {/* Fine Face Framing */}
          {selected && (
            <div className="space-y-2.5 pb-3 border-b border-slate-100">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900">Face Position &amp; Zoom</h3>
                <button
                  type="button"
                  onClick={() =>
                    setItems((prev) =>
                      prev.map((it) =>
                        it.id === selected.id ? { ...it, zoom: 1.0, offsetX: 0, offsetY: 0 } : it
                      )
                    )
                  }
                  className="text-[10.5px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                >
                  Reset
                </button>
              </div>
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">Zoom (30% – 250%)</span>
                  <span className="font-mono text-slate-500">{Math.round(selected.zoom * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={2.5}
                  step={0.02}
                  value={selected.zoom}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((it) => (it.id === selected.id ? { ...it, zoom: Number(e.target.value) } : it))
                    )
                  }
                  className="w-full"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">Move Up / Down</span>
                  <span className="font-mono text-slate-500">{Math.round(selected.offsetY * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={-0.5}
                  max={0.5}
                  step={0.01}
                  value={selected.offsetY}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((it) => (it.id === selected.id ? { ...it, offsetY: Number(e.target.value) } : it))
                    )
                  }
                  className="w-full"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">Move Left / Right</span>
                  <span className="font-mono text-slate-500">{Math.round(selected.offsetX * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={-0.5}
                  max={0.5}
                  step={0.01}
                  value={selected.offsetX}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((it) => (it.id === selected.id ? { ...it, offsetX: Number(e.target.value) } : it))
                    )
                  }
                  className="w-full"
                />
              </div>
            </div>
          )}

          {/* Name & Date Strip */}
          {selected && (
            <div className="space-y-2 pb-3 border-b border-slate-100">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showNameDateStrip}
                  onChange={(e) => setShowNameDateStrip(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Print Name &amp; Date on Photo</span>
              </label>
              {showNameDateStrip && (
                <div className="grid grid-cols-1 gap-1.5">
                  <input
                    value={selected.nameTag}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((it) => (it.id === selected.id ? { ...it, nameTag: e.target.value } : it))
                      )
                    }
                    placeholder="Full Name (e.g. A. KUMAR)"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                  <input
                    value={selected.dateTag}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((it) => (it.id === selected.id ? { ...it, dateTag: e.target.value } : it))
                      )
                    }
                    placeholder="DOP: 26-12-2026"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                </div>
              )}
            </div>
          )}

          {/* Borders & Cutting Guides */}
          <div className="space-y-2 pb-3 border-b border-slate-100">
            <h3 className="text-xs font-bold text-slate-800">Borders &amp; Cut Spacing</h3>
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showBorder}
                  onChange={(e) => setShowBorder(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Photo Frame Border</span>
              </label>
              {showBorder && (
                <input
                  type="color"
                  value={borderColor}
                  onChange={(e) => setBorderColor(e.target.value)}
                  className="w-6 h-5 rounded border border-slate-300 cursor-pointer"
                />
              )}
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={showCutMarks}
                onChange={(e) => setShowCutMarks(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <Scissors className="w-3.5 h-3.5 text-slate-500" />
              <span>Scissor Cut Guides</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-[10px] font-semibold text-slate-500">Gap X (mm)</span>
                <input
                  type="number"
                  min={0}
                  max={15}
                  step={0.5}
                  value={gapX}
                  onChange={(e) => setGapX(Math.max(0, Number(e.target.value)))}
                  className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <span className="text-[10px] font-semibold text-slate-500">Gap Y (mm)</span>
                <input
                  type="number"
                  min={0}
                  max={15}
                  step={0.5}
                  value={gapY}
                  onChange={(e) => setGapY(Math.max(0, Number(e.target.value)))}
                  className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          {/* Printer, Quality & DPI */}
          <fieldset disabled={!canModifyPrinter} className="space-y-3 disabled:opacity-65">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900">Printer Settings</h3>
              {!canModifyPrinter && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                  <Lock className="w-2.5 h-2.5" /> Locked
                </span>
              )}
            </div>

            <PrinterSelect
              value={printerId}
              label="Printer"
              onChange={(id, profile) => {
                setPrinterId(id);
                if (profile.type === 'inkjet') setPaperType('photo_glossy');
                else setPaperType(profile.recommendedPaper);
              }}
            />

            <div className="grid grid-cols-2 gap-2">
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
              <input
                type="number"
                min={1}
                max={99}
                value={sheetCopies}
                onChange={(e) => setSheetCopies(Math.max(1, Number(e.target.value)))}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
                title="Sheet copies"
              />
            </div>

            <select
              value={paperType}
              onChange={(e) => setPaperType(e.target.value as PaperType)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
            >
              {PAPER_TYPES.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>

            <div className="grid grid-cols-3 gap-1">
              {[
                { key: 'color', label: 'Color' },
                { key: 'grayscale', label: 'Gray' },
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

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-slate-700">Resolution (DPI)</span>
                <label className="inline-flex items-center gap-1 text-blue-600 font-semibold cursor-pointer">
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
                <input
                  type="number"
                  min={72}
                  max={1200}
                  value={dpi}
                  onChange={(e) => setDpi(Math.max(72, Math.min(1200, Number(e.target.value) || 300)))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
                />
              ) : (
                <div className="grid grid-cols-4 gap-1">
                  {DPI_PRESETS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDpi(d)}
                      className={`py-1 rounded-lg text-[11px] font-mono font-semibold border cursor-pointer ${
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
              <p className="font-mono text-[10px] text-slate-500">
                Output: {outPxW} × {outPxH} px @ {dpi} DPI
              </p>
            </div>

            {/* Brightness / Contrast */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <span className="text-[10px] text-slate-600">Bright ({brightness})</span>
                <input
                  type="range"
                  min={-60}
                  max={60}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full"
                />
              </div>
              <div>
                <span className="text-[10px] text-slate-600">Contrast ({contrast})</span>
                <input
                  type="range"
                  min={-60}
                  max={60}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            </div>

            {/* Margins */}
            <div className="space-y-1.5 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-slate-700">Margins (mm)</span>
                <button
                  type="button"
                  onClick={() => setMargins((m) => ({ ...m, linked: !m.linked }))}
                  className="inline-flex items-center gap-1 text-blue-600 font-semibold cursor-pointer"
                >
                  {margins.linked ? <Link2 className="w-3 h-3" /> : <Unlink2 className="w-3 h-3" />}
                  {margins.linked ? 'Linked' : 'Free'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(['top', 'right', 'bottom', 'left'] as const).map((s) => (
                  <input
                    key={s}
                    type="number"
                    min={0}
                    max={25}
                    step={0.5}
                    value={margins[s]}
                    onChange={(e) => updateMargin(s, Number(e.target.value))}
                    className="w-full px-2 py-1 rounded border border-slate-300 text-xs font-mono"
                    title={`${s} margin (mm)`}
                  />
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
        summaryText={`${SHEET_DIMS[sheetKey].label} (${activePhotoCount} photos) • ${photoW}×${photoH}mm • ${dpi} DPI • ${printer.name}`}
      />
    </div>
  );
};
