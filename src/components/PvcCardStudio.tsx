import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Upload,
  Plus,
  Trash2,
  CreditCard,
  Scissors,
  Wand2,
  FlipHorizontal2,
  Link2,
  Unlink2,
  RotateCw,
  Layers,
  Lock,
  ScanLine,
  KeyRound,
  Eye,
  EyeOff,
  FileKey2,
  X,
  Maximize2,
} from 'lucide-react';
import {
  ColorMode,
  DuplexMode,
  ExportFormat,
  MarginSettings,
  Orientation,
  PaperType,
  PrintQuality,
  PvcCardItem,
} from '../types/app';
import {
  CR80_HEIGHT_MM,
  CR80_RADIUS_MM,
  CR80_WIDTH_MM,
  DPI_PRESETS,
  PAPER_TYPES,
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
  autoDetectDocumentQuad,
  enhanceCleanScan,
  warpPerspectiveQuad,
} from '../lib/documentScanner';
import {
  AadhaarPasswordError,
  processAadhaarFile,
} from '../lib/aadhaarExtractor';
import { generateSampleIdCardBack, generateSampleIdCardFront } from '../lib/sampleAssets';
import { exportPages, printPages, ExportPage } from '../lib/exportEngine';
import { useApp } from '../context/AppContext';
import { ExportBar } from './ui/ExportBar';
import { PrinterSelect } from './ui/PrinterSelect';

export const PvcCardStudio: React.FC = () => {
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

  // Card list state (seeded with 1 crisp sample card so preview is live immediately)
  const [cards, setCards] = useState<PvcCardItem[]>(() => [
    {
      id: 'card_demo_1',
      label: 'Employee Card #1',
      frontSrc: generateSampleIdCardFront('R. SHARMA', 'PF-2026-0482'),
      backSrc: generateSampleIdCardBack('PF-2026-0482'),
      copies: 1,
      mobileNumber: '',
    },
  ]);
  const [selectedCardId, setSelectedCardId] = useState<string>('card_demo_1');

  // Sheet & Auto-Fit Options
  const [sheetMode, setSheetMode] = useState<'a4_sheet' | 'single_cr80'>('a4_sheet');
  const [orientation, setOrientation] = useState<Orientation>('portrait');
  const [duplexMode, setDuplexMode] = useState<DuplexMode>('side_by_side');
  const [previewPage, setPreviewPage] = useState<'front' | 'back'>('front');
  const [autoFitMode, setAutoFitMode] = useState(true);
  const [edgeToEdge, setEdgeToEdge] = useState(true);
  const [preserveProportions, setPreserveProportions] = useState(true);
  const [showCropMarks, setShowCropMarks] = useState(true);
  const [roundedCorners, setRoundedCorners] = useState(true);

  // Aadhaar Password-Protected PDF Upload State
  const [aadhaarFile, setAadhaarFile] = useState<File | null>(null);
  const [aadhaarPwModalOpen, setAadhaarPwModalOpen] = useState(false);
  const [aadhaarPassword, setAadhaarPassword] = useState('');
  const [aadhaarPwError, setAadhaarPwError] = useState<string | null>(null);
  const [aadhaarLoading, setAadhaarLoading] = useState(false);
  const [showAadhaarPw, setShowAadhaarPw] = useState(false);
  const aadhaarInputRef = useRef<HTMLInputElement | null>(null);
  const [gapX, setGapX] = useState(6);
  const [gapY, setGapY] = useState(6);
  const [bleedMm, setBleedMm] = useState(0);
  const [cardWidthMm, setCardWidthMm] = useState(CR80_WIDTH_MM);
  const [cardHeightMm, setCardHeightMm] = useState(CR80_HEIGHT_MM);
  const [cardRotated, setCardRotated] = useState(false);

  const [margins, setMargins] = useState<MarginSettings>({
    top: 8,
    right: 8,
    bottom: 8,
    left: 8,
    linked: true,
  });

  // Printer & Quality Settings
  const [printerId, setPrinterId] = useState(settings.defaultPrinterId);
  const [paperType, setPaperType] = useState<PaperType>(settings.defaultPaperType);
  const [quality, setQuality] = useState<PrintQuality>(settings.defaultQuality);
  const [colorMode, setColorMode] = useState<ColorMode>(settings.defaultColorMode);
  const [dpi, setDpi] = useState<number>(settings.defaultDpi);
  const [customDpiMode, setCustomDpiMode] = useState(false);
  const [sheetBg, setSheetBg] = useState('#FFFFFF');
  const [exporting, setExporting] = useState<ExportFormat | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const frontInputRef = useRef<HTMLInputElement | null>(null);
  const backInputRef = useRef<HTMLInputElement | null>(null);

  // Consume cross-studio transfer (e.g. from Magic Eraser)
  useEffect(() => {
    if (!transfer) return;
    if (transfer.target === 'pvc_front' || transfer.target === 'pvc_back') {
      const sideKey = transfer.target === 'pvc_front' ? 'frontSrc' : 'backSrc';
      setCards((prev) =>
        prev.map((c) => (c.id === selectedCardId ? { ...c, [sideKey]: transfer.src } : c))
      );
      pushToast('success', 'Image applied from Magic Eraser', `Updated ${transfer.target === 'pvc_front' ? 'Front' : 'Back'} side of active card.`);
      consumeTransfer();
    }
  }, [transfer, selectedCardId, consumeTransfer, pushToast]);

  const selectedCard = cards.find((c) => c.id === selectedCardId) ?? cards[0];
  const printer = printers.find((p) => p.id === printerId) ?? printers[0];

  // Auto-switch to detected default local OS printer when available
  useEffect(() => {
    if (defaultLocalPrinterId && printerId === settings.defaultPrinterId) {
      setPrinterId(defaultLocalPrinterId);
    }
  }, [defaultLocalPrinterId]);

  // Sheet dimensions in mm
  const sheetW =
    sheetMode === 'single_cr80'
      ? (cardRotated ? cardHeightMm : cardWidthMm) + bleedMm * 2
      : orientation === 'portrait'
      ? 210
      : 297;
  const sheetH =
    sheetMode === 'single_cr80'
      ? (cardRotated ? cardWidthMm : cardHeightMm) + bleedMm * 2
      : orientation === 'portrait'
      ? 297
      : 210;

  const activeCardW = cardRotated ? cardHeightMm : cardWidthMm;
  const activeCardH = cardRotated ? cardWidthMm : cardHeightMm;

  // Compute grid packing on A4 sheet
  const computeGrid = useCallback(() => {
    if (sheetMode === 'single_cr80') {
      return { cols: 1, rows: 1, capacity: 1 };
    }
    const usableW = Math.max(20, sheetW - margins.left - margins.right);
    const usableH = Math.max(20, sheetH - margins.top - margins.bottom);

    if (duplexMode === 'side_by_side') {
      const pairW = activeCardW * 2 + gapX;
      const cols = Math.max(1, Math.floor((usableW + gapX) / (pairW + gapX)));
      const rows = Math.max(1, Math.floor((usableH + gapY) / (activeCardH + gapY)));
      return { cols, rows, capacity: cols * rows };
    }

    const cols = Math.max(1, Math.floor((usableW + gapX) / (activeCardW + gapX)));
    const rows = Math.max(1, Math.floor((usableH + gapY) / (activeCardH + gapY)));
    return { cols, rows, capacity: cols * rows };
  }, [sheetMode, sheetW, sheetH, margins, duplexMode, activeCardW, activeCardH, gapX, gapY]);

  // Expand cards based on copies or auto-fill A4 sheet
  const getExpandedCards = useCallback((): {
    src: string | null;
    side: 'front' | 'back';
    pairFront?: string | null;
    pairBack?: string | null;
    mobileNumber?: string;
  }[] => {
    const base: PvcCardItem[] = [];
    for (const c of cards) {
      for (let i = 0; i < Math.max(1, c.copies); i++) {
        base.push(c);
      }
    }
    const { capacity } = computeGrid();

    if (autoFitMode && sheetMode === 'a4_sheet' && base.length > 0 && base.length < capacity) {
      // Auto-repeat active cards to optimally fill the A4 sheet
      const filled: PvcCardItem[] = [];
      for (let i = 0; i < capacity; i++) {
        filled.push(base[i % base.length]);
      }
      return filled.map((c) => ({
        src: duplexMode === 'single_back' ? c.backSrc : c.frontSrc,
        side: duplexMode === 'single_back' ? 'back' : 'front',
        pairFront: c.frontSrc,
        pairBack: c.backSrc,
        mobileNumber: c.mobileNumber,
      }));
    }

    return base.slice(0, capacity).map((c) => ({
      src: duplexMode === 'single_back' ? c.backSrc : c.frontSrc,
      side: duplexMode === 'single_back' ? 'back' : 'front',
      pairFront: c.frontSrc,
      pairBack: c.backSrc,
      mobileNumber: c.mobileNumber,
    }));
  }, [cards, computeGrid, autoFitMode, sheetMode, duplexMode]);

  // Render a single sheet to canvas at specified DPI
  const renderSheetToCanvas = useCallback(
    async (targetDpi: number, pageSide: 'front' | 'back'): Promise<HTMLCanvasElement> => {
      const pxW = Math.max(200, mmToPx(sheetW, targetDpi));
      const pxH = Math.max(200, mmToPx(sheetH, targetDpi));
      const canvas = document.createElement('canvas');
      canvas.width = pxW;
      canvas.height = pxH;
      const ctx = canvas.getContext('2d')!;

      // Sheet background
      ctx.fillStyle = sheetBg;
      ctx.fillRect(0, 0, pxW, pxH);

      const scale = pxW / sheetW; // px per mm
      const cw = activeCardW * scale;
      const ch = activeCardH * scale;
      const gx = gapX * scale;
      const gy = gapY * scale;
      const rPx =
        edgeToEdge && sheetMode === 'single_cr80'
          ? 0
          : roundedCorners
          ? CR80_RADIUS_MM * scale
          : 0;

      // Helper to load image map
      const imgCache = new Map<string, HTMLImageElement>();
      const getImg = async (src: string | null) => {
        if (!src) return null;
        if (imgCache.has(src)) return imgCache.get(src)!;
        try {
          const img = await loadImageElement(src);
          imgCache.set(src, img);
          return img;
        } catch {
          return null;
        }
      };

      const drawCardSlot = async (
        src: string | null,
        x: number,
        y: number,
        labelFallback: string
      ) => {
        const img = await getImg(src);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x, y, cw, ch, rPx);
        ctx.clip();

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(x, y, cw, ch);

        if (img) {
          if (edgeToEdge && sheetMode === 'single_cr80') {
            // Direct PVC Card edge-to-edge: fill exact CR80 85.6 x 53.98 mm with zero side gaps
            ctx.drawImage(img, x, y, cw, ch);
          } else if (preserveProportions) {
            // Maintain exact original proportions (never distorts or cuts off bottom!)
            const ratio = Math.min(cw / img.width, ch / img.height);
            const dw = img.width * ratio;
            const dh = img.height * ratio;
            ctx.drawImage(img, x + (cw - dw) / 2, y + (ch - dh) / 2, dw, dh);
          } else {
            // Edge-to-edge full bleed fill
            const ratio = Math.max(cw / img.width, ch / img.height);
            const dw = img.width * ratio;
            const dh = img.height * ratio;
            ctx.drawImage(img, x + (cw - dw) / 2, y + (ch - dh) / 2, dw, dh);
          }
        } else {
          ctx.fillStyle = '#94A3B8';
          ctx.font = `600 ${Math.max(10, Math.round(cw * 0.045))}px Inter, Arial, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(labelFallback, x + cw / 2, y + ch / 2);
        }

        ctx.restore();

        // Card hairline border (omitted in Edge-to-Edge borderless mode) & optional crop ticks
        ctx.save();
        if (!edgeToEdge) {
          ctx.strokeStyle = 'rgba(15,23,42,0.22)';
          ctx.lineWidth = Math.max(1, scale * 0.18);
          ctx.beginPath();
          ctx.roundRect(x, y, cw, ch, rPx);
          ctx.stroke();
        }

        if (showCropMarks && sheetMode === 'a4_sheet') {
          const tick = 3.2 * scale;
          const off = 1.1 * scale;
          ctx.strokeStyle = '#334155';
          ctx.lineWidth = Math.max(1, scale * 0.22);
          ctx.beginPath();
          // Top-left
          ctx.moveTo(x - off - tick, y);
          ctx.lineTo(x - off, y);
          ctx.moveTo(x, y - off - tick);
          ctx.lineTo(x, y - off);
          // Top-right
          ctx.moveTo(x + cw + off, y);
          ctx.lineTo(x + cw + off + tick, y);
          ctx.moveTo(x + cw, y - off - tick);
          ctx.lineTo(x + cw, y - off);
          // Bottom-left
          ctx.moveTo(x - off - tick, y + ch);
          ctx.lineTo(x - off, y + ch);
          ctx.moveTo(x, y + ch + off);
          ctx.lineTo(x, y + ch + off + tick);
          // Bottom-right
          ctx.moveTo(x + cw + off, y + ch);
          ctx.lineTo(x + cw + off + tick, y + ch);
          ctx.moveTo(x + cw, y + ch + off);
          ctx.lineTo(x + cw, y + ch + off + tick);
          ctx.stroke();
        }
        ctx.restore();
      };

      const slots = getExpandedCards();
      const { cols, rows } = computeGrid();

      if (sheetMode === 'single_cr80') {
        const b = edgeToEdge ? 0 : bleedMm * scale;
        const src =
          pageSide === 'back' ? selectedCard?.backSrc ?? null : selectedCard?.frontSrc ?? null;
        await drawCardSlot(
          src,
          b,
          b,
          pageSide === 'back' ? 'NO BACK IMAGE' : 'NO FRONT IMAGE'
        );
      } else if (duplexMode === 'side_by_side') {
        const pairW = cw * 2 + gx;
        const gridW = cols * pairW + (cols - 1) * gx;
        const gridH = rows * ch + (rows - 1) * gy;
        const startX =
          margins.left * scale + (Math.max(0, (sheetW - margins.left - margins.right) * scale - gridW)) / 2;
        const startY =
          margins.top * scale + (Math.max(0, (sheetH - margins.top - margins.bottom) * scale - gridH)) / 2;

        for (let i = 0; i < slots.length; i++) {
          const r = Math.floor(i / cols);
          const c = i % cols;
          if (r >= rows) break;
          const x = startX + c * (pairW + gx);
          const y = startY + r * (ch + gy);
          await drawCardSlot(slots[i].pairFront ?? null, x, y, 'FRONT');
          await drawCardSlot(slots[i].pairBack ?? null, x + cw + gx, y, 'BACK');

          // Center fold dashed line between front & back
          if (showCropMarks) {
            ctx.save();
            ctx.setLineDash([scale * 1.4, scale * 1.2]);
            ctx.strokeStyle = 'rgba(37,99,235,0.45)';
            ctx.lineWidth = Math.max(1, scale * 0.22);
            ctx.beginPath();
            ctx.moveTo(x + cw + gx / 2, y - scale * 1.5);
            ctx.lineTo(x + cw + gx / 2, y + ch + scale * 1.5);
            ctx.stroke();
            ctx.restore();
          }
        }
      } else {
        const gridW = cols * cw + (cols - 1) * gx;
        const gridH = rows * ch + (rows - 1) * gy;
        const startX =
          margins.left * scale + (Math.max(0, (sheetW - margins.left - margins.right) * scale - gridW)) / 2;
        const startY =
          margins.top * scale + (Math.max(0, (sheetH - margins.top - margins.bottom) * scale - gridH)) / 2;

        for (let i = 0; i < slots.length; i++) {
          const r = Math.floor(i / cols);
          const c = i % cols;
          if (r >= rows) break;

          // Mirror coordinates on Back duplex sheets so front & back align cleanly!
          let drawCol = c;
          let drawRow = r;
          if (pageSide === 'back' && duplexMode === 'duplex_long') {
            drawCol = cols - 1 - c;
          } else if (pageSide === 'back' && duplexMode === 'duplex_short') {
            drawRow = rows - 1 - r;
          }

          const x = startX + drawCol * (cw + gx);
          const y = startY + drawRow * (ch + gy);
          const src =
            pageSide === 'back' ? slots[i].pairBack ?? null : slots[i].pairFront ?? null;
          await drawCardSlot(
            src,
            x,
            y,
            pageSide === 'back' ? 'NO BACK' : 'NO FRONT'
          );
        }
      }

      // Sheet registration header label (very subtle margin caption on A4)
      if (sheetMode === 'a4_sheet') {
        ctx.save();
        ctx.fillStyle = '#64748B';
        ctx.font = `600 ${Math.max(9, Math.round(scale * 2.1))}px Inter, Arial, sans-serif`;
        ctx.textAlign = 'center';
        const sideLabel =
          duplexMode === 'side_by_side'
            ? 'FRONT + BACK SIDE-BY-SIDE'
            : pageSide === 'back'
            ? `BACK SHEET (${duplexMode === 'duplex_long' ? 'MIRRORED LONG-EDGE' : duplexMode === 'duplex_short' ? 'MIRRORED SHORT-EDGE' : 'SINGLE'})`
            : 'FRONT SHEET';
        ctx.fillText(
          `${sideLabel}  •  A4 ${orientation.toUpperCase()}  •  ${targetDpi} DPI  •  CR80 (${cardWidthMm}×${cardHeightMm} mm)`,
          pxW / 2,
          Math.max(scale * 3.6, margins.top * scale * 0.55)
        );
        ctx.restore();
      }

      // Color mode transformation (Grayscale / B&W)
      applyColorModeAndAdjustments(ctx, pxW, pxH, colorMode, 0, 0, 0);

      return canvas;
    },
    [
      sheetW,
      sheetH,
      sheetBg,
      activeCardW,
      activeCardH,
      gapX,
      gapY,
      roundedCorners,
      showCropMarks,
      sheetMode,
      getExpandedCards,
      computeGrid,
      bleedMm,
      selectedCard,
      duplexMode,
      margins,
      orientation,
      cardWidthMm,
      cardHeightMm,
      colorMode,
      edgeToEdge,
      preserveProportions,
    ]
  );

  // Live preview render (~110 DPI for snappy updates)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const rendered = await renderSheetToCanvas(115, previewPage);
      if (cancelled || !previewCanvasRef.current) return;
      const dest = previewCanvasRef.current;
      dest.width = rendered.width;
      dest.height = rendered.height;
      const ctx = dest.getContext('2d')!;
      ctx.drawImage(rendered, 0, 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [renderSheetToCanvas, previewPage]);

  const handleAadhaarUpload = async (file?: File, password?: string) => {
    if (!file) return;
    setAadhaarLoading(true);
    setAadhaarPwError(null);
    try {
      const result = await processAadhaarFile(file, password);
      const id = `aadhaar_${Date.now()}`;
      const newCard: PvcCardItem = {
        id,
        label: `Aadhaar: ${file.name.replace(/\.(pdf|png|jpg|jpeg|webp)$/i, '').slice(0, 18)}`,
        frontSrc: result.frontSrc,
        backSrc: result.backSrc,
        copies: 1,
      };
      setCards([newCard]);
      setSelectedCardId(id);
      setSheetMode('a4_sheet');
      setOrientation('portrait');
      setDuplexMode('side_by_side');
      setAutoFitMode(false); // Display ONLY the Aadhaar card's front and back sides cleanly on A4!
      setEdgeToEdge(true);
      setPreserveProportions(true);
      setAadhaarPwModalOpen(false);
      setAadhaarPassword('');
      setAadhaarFile(null);
      logAudit(
        'Aadhaar PVC Extracted',
        'PVC Studio',
        `Extracted Front & Back Aadhaar PVC cards from "${file.name}"${result.detectedMobile ? ` (Mobile: ${result.detectedMobile})` : ''}.`
      );
      pushToast(
        'success',
        'Aadhaar Front & Back Extracted!',
        'Front & back cropped cleanly on single A4 sheet ready for edge-to-edge printing.'
      );
    } catch (err: any) {
      if (err instanceof AadhaarPasswordError || err?.name === 'AadhaarPasswordError') {
        setAadhaarFile(file);
        setAadhaarPwModalOpen(true);
        if (err.code === 'INCORRECT_PASSWORD') {
          setAadhaarPwError('Incorrect password. For e-Aadhaar, use first 4 letters of name (CAPS) + Birth Year.');
        }
      } else {
        pushToast('error', 'Failed to process Aadhaar file', String(err?.message ?? err));
      }
    } finally {
      setAadhaarLoading(false);
    }
  };

  const handleOneClickAutoFitA4 = () => {
    setSheetMode('a4_sheet');
    setOrientation('portrait');
    setCardWidthMm(CR80_WIDTH_MM);
    setCardHeightMm(CR80_HEIGHT_MM);
    setCardRotated(false);
    setGapX(6);
    setGapY(5);
    setMargins({ top: 10, right: 10, bottom: 10, left: 10, linked: true });
    setAutoFitMode(true);
    setShowCropMarks(true);
    setRoundedCorners(true);
    if (duplexMode === 'side_by_side') {
      pushToast('success', 'One-Click Auto Fit Applied!', 'Fitted 5 Front + Back card pairs (10 CR80 cards) perfectly on A4 with cut marks.');
    } else {
      pushToast('success', 'One-Click Auto Fit Applied!', 'Maximized CR80 cards centered on A4 sheet with crop marks.');
    }
    logAudit('PVC Auto-Fit A4', 'PVC Studio', `Applied 1-click A4 auto-fit (${duplexMode}).`);
  };

  const handleUploadSide = async (side: 'front' | 'back', file?: File) => {
    if (!file || !selectedCard) return;
    try {
      const src = await fileToDataUrl(file);
      setCards((prev) =>
        prev.map((c) =>
          c.id === selectedCard.id
            ? { ...c, [side === 'front' ? 'frontSrc' : 'backSrc']: src }
            : c
        )
      );
      pushToast('success', `${side === 'front' ? 'Front' : 'Back'} image loaded`, file.name);
    } catch {
      pushToast('error', 'Failed to read image file');
    }
  };

  const handleAutoStraightenSide = async (side: 'front' | 'back') => {
    if (!selectedCard) return;
    const src = side === 'front' ? selectedCard.frontSrc : selectedCard.backSrc;
    if (!src) return;
    try {
      const img = await loadImageElement(src);
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      c.getContext('2d')!.drawImage(img, 0, 0);
      const detected = autoDetectDocumentQuad(c);
      if (detected.confidence < 0.05) {
        pushToast('warning', 'Card edges not detected', 'Try opening in Magic Eraser or Document Studio 4-Corner Crop.');
        return;
      }
      const warped = warpPerspectiveQuad(c, detected.quad);
      const cleaned = enhanceCleanScan(warped, 0.35);
      const outUrl = cleaned.toDataURL('image/png');
      setCards((prev) =>
        prev.map((item) =>
          item.id === selectedCard.id
            ? { ...item, [side === 'front' ? 'frontSrc' : 'backSrc']: outUrl }
            : item
        )
      );
      pushToast(
        'success',
        `${side === 'front' ? 'Front' : 'Back'} Card Auto-Straightened!`,
        `Fixed ${Math.abs(detected.angleDeg)}° tilt and trimmed ${detected.removedAreaPct}% unwanted border.`
      );
    } catch {
      pushToast('error', 'Auto-straighten failed');
    }
  };

  const addNewCard = () => {
    const idx = cards.length + 1;
    const id = `card_${Date.now()}`;
    const idNo = `PF-2026-0${482 + idx}`;
    setCards((prev) => [
      ...prev,
      {
        id,
        label: `Card #${idx}`,
        frontSrc: generateSampleIdCardFront(`HOLDER #${idx}`, idNo),
        backSrc: generateSampleIdCardBack(idNo),
        copies: 1,
      },
    ]);
    setSelectedCardId(id);
  };

  const removeCard = (id: string) => {
    if (cards.length <= 1) return;
    const next = cards.filter((c) => c.id !== id);
    setCards(next);
    if (selectedCardId === id) setSelectedCardId(next[0].id);
  };

  const updateMargin = (side: keyof Omit<MarginSettings, 'linked'>, val: number) => {
    const clean = Math.max(0, Math.min(40, val));
    setMargins((prev) =>
      prev.linked
        ? { top: clean, right: clean, bottom: clean, left: clean, linked: true }
        : { ...prev, [side]: clean }
    );
  };

  const buildExportPages = async (): Promise<ExportPage[]> => {
    // Cap giant exports gently if > 600 DPI on full A4 to avoid browser OOM
    const effectiveDpi = sheetMode === 'a4_sheet' ? Math.min(dpi, 450) : Math.min(dpi, 600);
    if (
      duplexMode === 'duplex_long' ||
      duplexMode === 'duplex_short' ||
      (sheetMode === 'single_cr80' && duplexMode === 'side_by_side')
    ) {
      const frontCanvas = await renderSheetToCanvas(effectiveDpi, 'front');
      const backCanvas = await renderSheetToCanvas(effectiveDpi, 'back');
      return [
        { canvas: frontCanvas, widthMm: sheetW, heightMm: sheetH },
        { canvas: backCanvas, widthMm: sheetW, heightMm: sheetH },
      ];
    }
    const side = duplexMode === 'single_back' ? 'back' : 'front';
    const single = await renderSheetToCanvas(effectiveDpi, side);
    return [{ canvas: single, widthMm: sheetW, heightMm: sheetH }];
  };

  const handleExport = async (format: ExportFormat) => {
    setExporting(format);
    try {
      const pages = await buildExportPages();
      const watermark = settings.requireWatermarkOnExport ? settings.watermarkText : undefined;
      await exportPages(
        pages,
        format,
        `PVC_${sheetMode === 'a4_sheet' ? 'A4_AutoFit' : 'CR80'}_${dpi}dpi`,
        dpi,
        watermark
      );
      logPrintJob({
        jobName: `PVC_${sheetMode === 'a4_sheet' ? 'A4_AutoFit' : 'CR80'}`,
        studio: 'PVC Studio',
        paperSize: sheetMode === 'a4_sheet' ? `A4 (${orientation})` : `CR80 (${cardWidthMm}×${cardHeightMm}mm)`,
        printerName: printer.name,
        format,
        colorMode,
        dpi,
        copies: 1,
      });
      pushToast('success', `Exported ${format.toUpperCase()}`, `${pages.length} page(s) ready at ${dpi} DPI.`);
    } catch (e) {
      pushToast('error', 'Export failed', String(e));
    } finally {
      setExporting(null);
    }
  };

  const handlePrint = async () => {
    try {
      const pages = await buildExportPages();
      const watermark = settings.requireWatermarkOnExport ? settings.watermarkText : undefined;
      printPages(pages, 'PVC Card Print Job', watermark);
      logPrintJob({
        jobName: `PVC_Print_${sheetMode}`,
        studio: 'PVC Studio',
        paperSize: sheetMode === 'a4_sheet' ? 'A4' : 'CR80 PVC',
        printerName: printer.name,
        format: 'PRINT',
        colorMode,
        dpi,
        copies: 1,
      });
      pushToast('info', 'Print dialog opened', `Target printer: ${printer.name}`);
    } catch {
      pushToast('error', 'Failed to prepare print sheet');
    }
  };

  const gridInfo = computeGrid();
  const outPxW = mmToPx(sheetW, dpi);
  const outPxH = mmToPx(sheetH, dpi);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Main Studio Body */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
        {/* LEFT PANEL — Card Uploads & Layout */}
        <aside className="w-full lg:w-72 xl:w-80 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col overflow-y-auto shrink-0">
          {/* 1-Click Auto Fit & Aadhaar Password PDF Upload */}
          <div className="p-4 border-b border-slate-100 bg-gradient-to-br from-blue-50 to-indigo-50/70 space-y-2">
            <button
              onClick={() => aadhaarInputRef.current?.click()}
              disabled={aadhaarLoading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm transition-all cursor-pointer disabled:opacity-60"
            >
              <FileKey2 className="w-4 h-4 text-amber-400" />
              <span>{aadhaarLoading ? 'Extracting Aadhaar…' : 'Upload Aadhaar PDF / Full Card'}</span>
            </button>
            <input
              ref={aadhaarInputRef}
              type="file"
              accept="application/pdf,image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                handleAadhaarUpload(f);
              }}
            />

            <button
              onClick={handleOneClickAutoFitA4}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white text-xs font-bold shadow-md shadow-blue-600/25 transition-all cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>One-Click Auto Fit PVC to A4</span>
            </button>
            <p className="text-[10px] text-blue-900/80 text-center leading-snug">
              Supports password-protected e-Aadhaar PDFs — auto-crops Front &amp; Back with full bottom footer intact.
            </p>
          </div>

          {/* Card Queue */}
          <div className="p-4 border-b border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-blue-600" />
                PVC Card Queue ({cards.length})
              </h3>
              <button
                onClick={addNewCard}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add Card
              </button>
            </div>

            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
              {cards.map((c) => (
                <div
                  key={c.id}
                  onClick={() => setSelectedCardId(c.id)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-xs cursor-pointer transition-all ${
                    c.id === selectedCardId
                      ? 'border-blue-400 bg-blue-50/60 text-blue-900'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CreditCard className="w-3.5 h-3.5 shrink-0 text-blue-600" />
                    <span className="truncate font-semibold">{c.label}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={c.copies}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        setCards((prev) =>
                          prev.map((item) =>
                            item.id === c.id ? { ...item, copies: Math.max(1, Number(e.target.value)) } : item
                          )
                        )
                      }
                      className="w-11 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-[11px] text-center"
                      title="Copies"
                    />
                    {cards.length > 1 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          removeCard(c.id);
                        }}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Front & Back Side Upload */}
          {selectedCard && (
            <div className="p-4 border-b border-slate-100 space-y-3">
              <h3 className="text-xs font-bold text-slate-800">Active Card Sides</h3>

              {/* Front Side */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-600">Front Side</span>
                  <div className="flex items-center gap-2">
                    {selectedCard.frontSrc && (
                      <button
                        onClick={() => handleAutoStraightenSide('front')}
                        className="inline-flex items-center gap-1 text-emerald-600 hover:text-emerald-700 font-semibold cursor-pointer"
                        title="Auto detect edges, remove unwanted border & straighten tilt"
                      >
                        <ScanLine className="w-3 h-3" /> Auto Crop
                      </button>
                    )}
                    {canUseEraser && selectedCard.frontSrc && (
                      <button
                        onClick={() =>
                          sendToStudio({
                            src: selectedCard.frontSrc!,
                            target: 'eraser',
                            label: `${selectedCard.label} (Front)`,
                            returnTo: 'pvc',
                          })
                        }
                        className="inline-flex items-center gap-1 text-violet-600 hover:text-violet-700 font-semibold cursor-pointer"
                      >
                        <Wand2 className="w-3 h-3" /> Erase
                      </button>
                    )}
                  </div>
                </div>
                <div className="relative group rounded-xl border border-slate-200 overflow-hidden bg-slate-50 h-28 flex items-center justify-center">
                  {selectedCard.frontSrc ? (
                    <img
                      src={selectedCard.frontSrc}
                      alt="Card Front"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-400">No front image</span>
                  )}
                  <button
                    onClick={() => frontInputRef.current?.click()}
                    className="absolute inset-0 bg-slate-900/50 opacity-0 group-hover:opacity-100 flex items-center justify-center gap-1.5 text-white text-xs font-semibold transition-opacity cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" /> Upload Front
                  </button>
                </div>
                <input
                  ref={frontInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleUploadSide('front', e.target.files?.[0])}
                />
              </div>

              {/* Back Side */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-600">Back Side</span>
                  <div className="flex items-center gap-2">
                    {selectedCard.backSrc && (
                      <button
                        onClick={() => handleAutoStraightenSide('back')}
                        className="inline-flex items-center gap-1 text-emerald-600 hover:text-emerald-700 font-semibold cursor-pointer"
                        title="Auto detect edges, remove unwanted border & straighten tilt"
                      >
                        <ScanLine className="w-3 h-3" /> Auto Crop
                      </button>
                    )}
                    {canUseEraser && selectedCard.backSrc && (
                      <button
                        onClick={() =>
                          sendToStudio({
                            src: selectedCard.backSrc!,
                            target: 'eraser',
                            label: `${selectedCard.label} (Back)`,
                            returnTo: 'pvc',
                          })
                        }
                        className="inline-flex items-center gap-1 text-violet-600 hover:text-violet-700 font-semibold cursor-pointer"
                      >
                        <Wand2 className="w-3 h-3" /> Erase
                      </button>
                    )}
                  </div>
                </div>
                <div className="relative group rounded-xl border border-slate-200 overflow-hidden bg-slate-50 h-28 flex items-center justify-center">
                  {selectedCard.backSrc ? (
                    <img
                      src={selectedCard.backSrc}
                      alt="Card Back"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-400">No back image</span>
                  )}
                  <button
                    onClick={() => backInputRef.current?.click()}
                    className="absolute inset-0 bg-slate-900/50 opacity-0 group-hover:opacity-100 flex items-center justify-center gap-1.5 text-white text-xs font-semibold transition-opacity cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" /> Upload Back
                  </button>
                </div>
                <input
                  ref={backInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleUploadSide('back', e.target.files?.[0])}
                />
              </div>
            </div>
          )}

          {/* Layout & Auto-Fill Controls */}
          <div className="p-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-800">Sheet Layout &amp; Alignment</h3>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => setSheetMode('a4_sheet')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  sheetMode === 'a4_sheet'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                A4 Sheet Grid
              </button>
              <button
                onClick={() => setSheetMode('single_cr80')}
                className={`py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  sheetMode === 'single_cr80'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                Direct PVC Card
              </button>
            </div>

            {sheetMode === 'a4_sheet' && (
              <>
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

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoFitMode}
                    onChange={(e) => setAutoFitMode(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Auto-fill sheet capacity ({gridInfo.capacity} slots)</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showCropMarks}
                    onChange={(e) => setShowCropMarks(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <Scissors className="w-3.5 h-3.5 text-slate-500" />
                  <span>Show cut / crop marks</span>
                </label>
              </>
            )}

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs font-semibold text-blue-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={edgeToEdge}
                  onChange={(e) => setEdgeToEdge(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <Maximize2 className="w-3.5 h-3.5 text-blue-600" />
                <span>Edge-to-Edge (Borderless) Print</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preserveProportions}
                  onChange={(e) => setPreserveProportions(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Preserve Original Proportions</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer flex-1">
                <input
                  type="checkbox"
                  checked={roundedCorners}
                  onChange={(e) => setRoundedCorners(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>CR80 Rounded Corners</span>
              </label>
              <button
                onClick={() => setCardRotated((r) => !r)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                title="Rotate Card 90°"
              >
                <RotateCw className="w-3 h-3" /> 90°
              </button>
            </div>
          </div>
        </aside>

        {/* CENTER CANVAS PREVIEW */}
        <main className="flex-1 bg-studio-grid flex flex-col min-w-0 overflow-hidden">
          {/* Top Preview Strip */}
          <div className="px-4 py-2 bg-white/80 backdrop-blur-xs border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-slate-800">Live Print Preview</span>
              <span className="font-mono text-[11px] bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-md">
                {sheetW.toFixed(1)} × {sheetH.toFixed(1)} mm
              </span>
              {sheetMode === 'a4_sheet' && (
                <span className="font-mono text-[11px] bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded-md">
                  {duplexMode === 'side_by_side'
                    ? `${gridInfo.capacity} pairs (${gridInfo.capacity * 2} sides)`
                    : `${gridInfo.cols} × ${gridInfo.rows} = ${gridInfo.capacity} cards`}
                </span>
              )}
            </div>

            {(duplexMode === 'duplex_long' ||
              duplexMode === 'duplex_short' ||
              (sheetMode === 'single_cr80' && duplexMode === 'side_by_side')) && (
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                <button
                  onClick={() => setPreviewPage('front')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    previewPage === 'front' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Page 1: Front
                </button>
                <button
                  onClick={() => setPreviewPage('back')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                    previewPage === 'back' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <FlipHorizontal2 className="w-3 h-3" /> Page 2: Back
                </button>
              </div>
            )}
          </div>

          {/* Paper Canvas Container */}
          <div className="flex-1 overflow-auto p-6 flex items-center justify-center">
            <div className="relative bg-white shadow-2xl shadow-slate-400/35 ring-1 ring-slate-300/70 rounded-sm overflow-hidden max-w-full max-h-full">
              <canvas
                ref={previewCanvasRef}
                className="block max-w-full max-h-[calc(100vh-235px)] w-auto h-auto object-contain"
              />
            </div>
          </div>
        </main>

        {/* RIGHT PANEL — PVC Printer, Margin, Duplex, Quality, Color & DPI Settings */}
        <aside className="w-full lg:w-72 xl:w-80 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col overflow-y-auto shrink-0">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900">PVC Printer &amp; Quality Settings</h3>
            {!canModifyPrinter && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                <Lock className="w-2.5 h-2.5" /> Locked
              </span>
            )}
          </div>

          <fieldset disabled={!canModifyPrinter} className="p-4 space-y-4 disabled:opacity-65">
            {/* Printer Profile (Auto-Detects Local OS Printers) */}
            <PrinterSelect
              value={printerId}
              onChange={(id, profile) => {
                setPrinterId(id);
                setPaperType(profile.recommendedPaper);
              }}
            />

            {/* Front & Back Side Printing */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Front &amp; Back Side Printing
              </label>
              <select
                value={duplexMode}
                onChange={(e) => {
                  const val = e.target.value as DuplexMode;
                  setDuplexMode(val);
                  if (val === 'single_back') setPreviewPage('back');
                  else setPreviewPage('front');
                }}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="side_by_side">Both Sides — Side by Side on A4</option>
                <option value="duplex_long">Both Sides — Duplex (Flip Long Edge)</option>
                <option value="duplex_short">Both Sides — Duplex (Flip Short Edge)</option>
                <option value="single_front">Front Side Only</option>
                <option value="single_back">Back Side Only</option>
              </select>
            </div>

            {/* Print Quality & Paper Type */}
            <div className="grid grid-cols-1 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  PVC Card Print Quality
                </label>
                <select
                  value={quality}
                  onChange={(e) => {
                    const q = e.target.value as PrintQuality;
                    setQuality(q);
                    const found = PRINT_QUALITIES.find((x) => x.key === q);
                    if (found && !customDpiMode) setDpi(found.dpiHint);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  {PRINT_QUALITIES.map((q) => (
                    <option key={q.key} value={q.key}>
                      {q.label} — {q.speed}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Paper / PVC Media Type
                </label>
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
            </div>

            {/* Color Mode */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                Color Mode
              </label>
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
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Resolution Mode & Custom DPI */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-700">Resolution Mode (DPI)</label>
                <label className="inline-flex items-center gap-1 text-[10.5px] text-blue-600 font-semibold cursor-pointer">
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
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              )}
              <p className="font-mono text-[10.5px] text-slate-500">
                Output: {outPxW} × {outPxH} px @ {dpi} DPI
              </p>
            </div>

            {/* Customize Margin Settings */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-700">
                  Custom Margin Settings (mm)
                </label>
                <button
                  type="button"
                  onClick={() => setMargins((m) => ({ ...m, linked: !m.linked }))}
                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-blue-600 cursor-pointer"
                  title="Link/unlink all margins"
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
                      max={40}
                      step={0.5}
                      value={margins[side]}
                      onChange={(e) => updateMargin(side, Number(e.target.value))}
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="block text-[10px] uppercase font-semibold text-slate-500 mb-0.5">
                    Gap X (mm)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    value={gapX}
                    onChange={(e) => setGapX(Math.max(0, Number(e.target.value)))}
                    className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <span className="block text-[10px] uppercase font-semibold text-slate-500 mb-0.5">
                    Gap Y (mm)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    value={gapY}
                    onChange={(e) => setGapY(Math.max(0, Number(e.target.value)))}
                    className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                </div>
              </div>

              {sheetMode === 'single_cr80' && (
                <div>
                  <span className="block text-[10px] uppercase font-semibold text-slate-500 mb-0.5">
                    PVC Bleed (mm)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={6}
                    step={0.5}
                    value={bleedMm}
                    onChange={(e) => setBleedMm(Math.max(0, Number(e.target.value)))}
                    className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                </div>
              )}

              <div>
                <span className="block text-[10px] uppercase font-semibold text-slate-500 mb-1">
                  Sheet Background Color
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={sheetBg}
                    onChange={(e) => setSheetBg(e.target.value)}
                    className="w-8 h-7 rounded border border-slate-300 p-0.5 cursor-pointer"
                  />
                  <span className="font-mono text-[11px] text-slate-600">{sheetBg.toUpperCase()}</span>
                </div>
              </div>
            </div>
          </fieldset>
        </aside>
      </div>

      {/* Bottom Export Bar */}
      <ExportBar
        onExport={handleExport}
        onPrint={handlePrint}
        exporting={exporting}
        summaryText={`${printer.name} • ${sheetMode === 'a4_sheet' ? `A4 ${orientation}` : 'CR80'}${edgeToEdge ? ' • Borderless' : ''} • ${dpi} DPI`}
      />

      {/* AADHAAR PASSWORD-PROTECTED PDF MODAL */}
      {aadhaarPwModalOpen && aadhaarFile && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAadhaarUpload(aadhaarFile, aadhaarPassword);
            }}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4 animate-fade-in"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-50 text-amber-600 border border-amber-200">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Unlock Aadhaar PDF</h3>
                  <p className="text-[11px] text-slate-500 truncate max-w-64">{aadhaarFile.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAadhaarPwModalOpen(false);
                  setAadhaarFile(null);
                  setAadhaarPassword('');
                  setAadhaarPwError(null);
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-[11px] text-blue-900 leading-relaxed">
              <b>e-Aadhaar Password Format:</b> First <b>4 letters of your name in CAPITALS</b> +{' '}
              <b>Year of Birth (YYYY)</b>. Example: <span className="font-mono font-bold">RAVI1995</span>
            </div>

            {aadhaarPwError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {aadhaarPwError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                PDF Password
              </label>
              <div className="relative">
                <input
                  type={showAadhaarPw ? 'text' : 'password'}
                  autoFocus
                  required
                  value={aadhaarPassword}
                  onChange={(e) => setAadhaarPassword(e.target.value)}
                  placeholder="Enter PDF password (e.g. RAVI1995)"
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                <button
                  type="button"
                  onClick={() => setShowAadhaarPw((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showAadhaarPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setAadhaarPwModalOpen(false);
                  setAadhaarFile(null);
                  setAadhaarPassword('');
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={aadhaarLoading}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer"
              >
                {aadhaarLoading ? 'Unlocking & Cropping…' : 'Unlock & Extract PVC Card'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
