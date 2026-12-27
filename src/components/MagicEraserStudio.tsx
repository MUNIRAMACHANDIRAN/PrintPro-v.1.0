import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Wand2,
  MousePointerClick,
  Sparkles,
  Eraser,
  Paintbrush,
  Undo2,
  Redo2,
  RotateCcw,
  Upload,
  ZoomIn,
  ZoomOut,
  Eye,
  Send,
  CreditCard,
  Globe,
  ScanLine,
  Trash2,
  Loader2,
  UserRound,
} from 'lucide-react';
import { ExportFormat } from '../types/app';
import { BACKGROUND_SWATCHES } from '../lib/constants';
import {
  applyBrushEraseOrRestore,
  autoRemoveBackground,
  fileToDataUrl,
  loadImageElement,
  magicEraseFloodFill,
} from '../lib/imageProcessing';
import {
  autoDetectDocumentQuad,
  enhanceCleanScan,
  removeStrayIslands,
  warpPerspectiveQuad,
} from '../lib/documentScanner';
import {
  AIProgressUpdate,
  removeBackgroundAI,
  removePortraitBackgroundSmart,
} from '../lib/portraitCutout';
import { generateSampleEraserPortrait } from '../lib/sampleAssets';
import { exportPages, printPages } from '../lib/exportEngine';
import { useApp } from '../context/AppContext';
import { ExportBar } from './ui/ExportBar';

type EraserTool = 'object_wand' | 'global_color' | 'brush_erase' | 'brush_restore';

export const MagicEraserStudio: React.FC = () => {
  const { settings, pushToast, logPrintJob, logAudit, sendToStudio, transfer, consumeTransfer } = useApp();

  const [tool, setTool] = useState<EraserTool>('object_wand');
  const [tolerance, setTolerance] = useState(34);
  const [feather, setFeather] = useState(2);
  const [brushSize, setBrushSize] = useState(28);
  const [previewBg, setPreviewBg] = useState<string>('transparent');
  const [zoom, setZoom] = useState(1);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [sourceLabel, setSourceLabel] = useState('Sample Portrait + Objects');
  const [returnTarget, setReturnTarget] = useState<'documents' | 'pvc' | 'passport' | null>(null);
  const [lastErasedCount, setLastErasedCount] = useState<number | null>(null);
  const [aiProgress, setAiProgress] = useState<AIProgressUpdate | null>(null);

  const [historyLen, setHistoryLen] = useState(0);
  const [redoLen, setRedoLen] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const originalDataRef = useRef<ImageData | null>(null);
  const undoStackRef = useRef<ImageData[]>([]);
  const redoStackRef = useRef<ImageData[]>([]);
  const isDrawingRef = useRef(false);
  const [originalPreviewUrl, setOriginalPreviewUrl] = useState<string | null>(null);

  const loadSourceIntoCanvas = useCallback(async (src: string, label: string) => {
    try {
      const img = await loadImageElement(src);
      const maxDim = 1400;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));

      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      const snapshot = ctx.getImageData(0, 0, w, h);
      originalDataRef.current = snapshot;
      undoStackRef.current = [];
      redoStackRef.current = [];
      setHistoryLen(0);
      setRedoLen(0);
      setLastErasedCount(null);
      setSourceLabel(label);
      setOriginalPreviewUrl(canvas.toDataURL('image/png'));
    } catch {
      pushToast('error', 'Failed to load image into Magic Eraser');
    }
  }, [pushToast]);

  // Seed initial demo image so user can immediately click objects to auto-erase!
  useEffect(() => {
    if (transfer && transfer.target === 'eraser') {
      loadSourceIntoCanvas(transfer.src, transfer.label ?? 'Transferred Image');
      if (transfer.returnTo === 'pvc') setReturnTarget('pvc');
      else if (transfer.returnTo === 'passport') setReturnTarget('passport');
      else if (transfer.returnTo === 'documents') setReturnTarget('documents');
      consumeTransfer();
    } else if (!originalDataRef.current) {
      loadSourceIntoCanvas(generateSampleEraserPortrait(), 'Sample Portrait + Objects');
    }
  }, [transfer, consumeTransfer, loadSourceIntoCanvas]);

  const pushUndoSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const snap = ctx.getImageData(0, 0, canvas.width, canvas.height);
    undoStackRef.current = [...undoStackRef.current.slice(-19), snap];
    redoStackRef.current = [];
    setHistoryLen(undoStackRef.current.length);
    setRedoLen(0);
  };

  const handleUndo = () => {
    const canvas = canvasRef.current;
    if (!canvas || undoStackRef.current.length === 0) return;
    const ctx = canvas.getContext('2d')!;
    const current = ctx.getImageData(0, 0, canvas.width, canvas.height);
    redoStackRef.current.push(current);
    const prev = undoStackRef.current.pop()!;
    ctx.putImageData(prev, 0, 0);
    setHistoryLen(undoStackRef.current.length);
    setRedoLen(redoStackRef.current.length);
  };

  const handleRedo = () => {
    const canvas = canvasRef.current;
    if (!canvas || redoStackRef.current.length === 0) return;
    const ctx = canvas.getContext('2d')!;
    const current = ctx.getImageData(0, 0, canvas.width, canvas.height);
    undoStackRef.current.push(current);
    const next = redoStackRef.current.pop()!;
    ctx.putImageData(next, 0, 0);
    setHistoryLen(undoStackRef.current.length);
    setRedoLen(redoStackRef.current.length);
  };

  const handleReset = () => {
    const canvas = canvasRef.current;
    if (!canvas || !originalDataRef.current) return;
    pushUndoSnapshot();
    const ctx = canvas.getContext('2d')!;
    ctx.putImageData(originalDataRef.current, 0, 0);
    setLastErasedCount(null);
    pushToast('info', 'Restored original image');
  };

  // Keyboard shortcuts Ctrl+Z / Ctrl+Y
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    return { x, y };
  };

  const handlePointerDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !originalDataRef.current || compareOriginal) return;
    const { x, y } = getCanvasCoords(e);

    if (tool === 'object_wand' || tool === 'global_color') {
      pushUndoSnapshot();
      const erased = magicEraseFloodFill(
        canvas,
        x,
        y,
        tolerance,
        feather,
        tool === 'object_wand'
      );
      setLastErasedCount(erased);
      if (erased > 0) {
        pushToast(
          'success',
          tool === 'object_wand' ? 'Object Magic Erased!' : 'Matching Color Erased!',
          `Removed ${erased.toLocaleString()} pixels cleanly.`
        );
      } else {
        pushToast('info', 'Area already transparent', 'Try clicking a visible object or increasing tolerance.');
      }
      return;
    }

    pushUndoSnapshot();
    isDrawingRef.current = true;
    applyBrushEraseOrRestore(
      canvas,
      originalDataRef.current,
      x,
      y,
      brushSize,
      tool === 'brush_erase' ? 'erase' : 'restore'
    );
  };

  const handlePointerMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !canvasRef.current || !originalDataRef.current) return;
    if (tool !== 'brush_erase' && tool !== 'brush_restore') return;
    const { x, y } = getCanvasCoords(e);
    applyBrushEraseOrRestore(
      canvasRef.current,
      originalDataRef.current,
      x,
      y,
      brushSize,
      tool === 'brush_erase' ? 'erase' : 'restore'
    );
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
  };

  const handleAIPortraitCutout = async () => {
    const canvas = canvasRef.current;
    if (!canvas || aiProgress) return;
    pushUndoSnapshot();
    setAiProgress({ stage: 'Starting AI Portrait Cutout…', percent: 4 });
    try {
      const outUrl = await removeBackgroundAI(canvas, setAiProgress);
      const img = await loadImageElement(outUrl);
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      setLastErasedCount(null);
      logAudit('AI Portrait Cutout', 'Magic Eraser', `Clean neural background removal on ${sourceLabel}.`);
      pushToast(
        'success',
        'AI Cutout Complete!',
        'Hair, ears & white shirt kept cleanly! Pick any background color below.'
      );
    } catch {
      // Automatic shirt-safe offline fallback
      setAiProgress({ stage: 'Applying offline shirt-safe cutout…', percent: 75 });
      const removed = removePortraitBackgroundSmart(canvas, Math.min(tolerance, 30), 20);
      setLastErasedCount(removed);
      pushToast(
        'warning',
        'Used Offline Shirt-Safe Cutout',
        'AI model unavailable right now. White shirt & lower torso were protected.'
      );
    } finally {
      setAiProgress(null);
    }
  };

  const handleAutoBgRemove = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pushUndoSnapshot();
    // Use smart edge-aware cutout that protects white shirts on portraits
    const removed = removePortraitBackgroundSmart(canvas, Math.min(tolerance, 32), 20);
    setLastErasedCount(removed);
    logAudit('Auto Background Erase', 'Magic Eraser', `Removed ${removed} background pixels from ${sourceLabel}.`);
    pushToast('success', 'Smart Background Removed!', `Erased ${removed.toLocaleString()} outer pixels while protecting subject.`);
  };

  const handleCleanSpeckles = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pushUndoSnapshot();
    const removed = removeStrayIslands(canvas, 0.025);
    setLastErasedCount(removed);
    if (removed > 0) {
      pushToast('success', 'Stray Patches Cleaned!', `Removed ${removed.toLocaleString()} leftover orphan pixels.`);
    } else {
      pushToast('info', 'No stray patches detected', 'Edges are already clean.');
    }
  };

  const handleSmartExtractDocument = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pushUndoSnapshot();
    const detected = autoDetectDocumentQuad(canvas);
    if (detected.confidence < 0.05) {
      pushToast('warning', 'Document edge not clear', 'Try clicking the background or use Manual 4-Corner Crop in Document Studio.');
      return;
    }
    const straightened = warpPerspectiveQuad(canvas, detected.quad);
    const cleaned = enhanceCleanScan(straightened, 0.45);
    canvas.width = cleaned.width;
    canvas.height = cleaned.height;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(cleaned, 0, 0);
    originalDataRef.current = ctx.getImageData(0, 0, canvas.width, canvas.height);
    setOriginalPreviewUrl(canvas.toDataURL('image/png'));
    setLastErasedCount(null);
    logAudit(
      'Smart Extract Document',
      'Magic Eraser',
      `Straightened (${detected.angleDeg}°) and removed ${detected.removedAreaPct}% unwanted border/background.`
    );
    pushToast(
      'success',
      'Document Straightened & Border Removed!',
      `Auto-rotated ${Math.abs(detected.angleDeg)}° and cropped ${detected.removedAreaPct}% unwanted background cleanly.`
    );
  };

  const buildComposedCanvas = (): HTMLCanvasElement => {
    const src = canvasRef.current!;
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext('2d')!;
    if (previewBg !== 'transparent') {
      ctx.fillStyle = previewBg;
      ctx.fillRect(0, 0, out.width, out.height);
    }
    ctx.drawImage(src, 0, 0);
    return out;
  };

  const handleExport = async (format: ExportFormat) => {
    if (!canvasRef.current) return;
    setExporting(format);
    try {
      const composed = format === 'png' && previewBg === 'transparent' ? canvasRef.current : buildComposedCanvas();
      const dpi = 300;
      const wMm = (composed.width / dpi) * 25.4;
      const hMm = (composed.height / dpi) * 25.4;
      const watermark = settings.requireWatermarkOnExport ? settings.watermarkText : undefined;
      await exportPages([{ canvas: composed, widthMm: wMm, heightMm: hMm }], format, 'MagicEraser_Result', dpi, watermark);
      logPrintJob({
        jobName: 'MagicEraser_Export',
        studio: 'Magic Eraser',
        paperSize: `${composed.width}×${composed.height} px`,
        printerName: 'Direct Export',
        format,
        colorMode: 'color',
        dpi,
        copies: 1,
      });
      pushToast('success', `Exported ${format.toUpperCase()}`, 'Saved with Magic Eraser edits.');
    } catch {
      pushToast('error', 'Export failed');
    } finally {
      setExporting(null);
    }
  };

  const handlePrint = () => {
    if (!canvasRef.current) return;
    const composed = buildComposedCanvas();
    const wMm = (composed.width / 300) * 25.4;
    const hMm = (composed.height / 300) * 25.4;
    printPages([{ canvas: composed, widthMm: wMm, heightMm: hMm }], 'Magic Eraser Print');
  };

  const sendResult = (target: 'documents' | 'passport' | 'pvc_front' | 'pvc_back') => {
    if (!canvasRef.current) return;
    const composed = buildComposedCanvas();
    sendToStudio({
      src: composed.toDataURL('image/png'),
      target,
      label: `${sourceLabel} (Erased)`,
    });
  };

  const handleUpload = async (file?: File) => {
    if (!file) return;
    const src = await fileToDataUrl(file);
    await loadSourceIntoCanvas(src, file.name);
    pushToast('success', 'Image loaded', 'Select Object Wand and click any object to auto-erase!');
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
        {/* LEFT TOOL PANEL */}
        <aside className="w-full lg:w-76 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 overflow-y-auto shrink-0 p-4 space-y-5">
          {/* Upload / Demo */}
          <div className="space-y-2">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Upload className="w-4 h-4" /> Upload Image for Magic Erase
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleUpload(e.target.files?.[0])}
            />
            <button
              onClick={() => loadSourceIntoCanvas(generateSampleEraserPortrait(), 'Sample Portrait + Objects')}
              className="w-full py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-600 cursor-pointer"
            >
              Load Sample Portrait &amp; Objects
            </button>
          </div>

          {/* AI Portrait Cutout & Document Extract */}
          <div className="p-3.5 rounded-xl bg-gradient-to-br from-violet-50 to-indigo-50 border border-violet-200/80 space-y-2">
            <button
              disabled={aiProgress !== null}
              onClick={handleAIPortraitCutout}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-sm shadow-violet-600/25 disabled:opacity-75 cursor-pointer"
            >
              {aiProgress ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserRound className="w-4 h-4" />
              )}
              <span>
                {aiProgress ? aiProgress.stage : 'AI Portrait Cutout (Keep Shirt!)'}
              </span>
            </button>
            {aiProgress && (
              <div className="h-1.5 rounded-full bg-violet-200 overflow-hidden">
                <div
                  className="h-full bg-violet-600 transition-all duration-300"
                  style={{ width: `${aiProgress.percent}%` }}
                />
              </div>
            )}
            <button
              onClick={handleSmartExtractDocument}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm shadow-emerald-600/20 cursor-pointer"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Clean Border &amp; Auto Straighten</span>
            </button>
            <button
              onClick={handleAutoBgRemove}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-white hover:bg-slate-50 border border-violet-200 text-violet-800 text-[11px] font-semibold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Quick Edge-Safe BG Remove</span>
            </button>
            <button
              onClick={handleCleanSpeckles}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove Stray Leftover Patches</span>
            </button>
            <p className="text-[10px] text-violet-900/80 text-center leading-snug">
              For passport photos with white shirts: click <b>AI Portrait Cutout</b> — do not use Global Color Eraser.
            </p>
          </div>

          {/* Tool Selector */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-800">Select Eraser Mode</h3>
            <div className="space-y-1.5">
              {[
                {
                  key: 'object_wand' as const,
                  icon: <MousePointerClick className="w-4 h-4" />,
                  title: 'Object Click Auto-Erase',
                  desc: 'Click any object or area to remove it instantly',
                },
                {
                  key: 'global_color' as const,
                  icon: <Globe className="w-4 h-4" />,
                  title: 'Global Color Eraser (Logos)',
                  desc: 'Erases ALL matching pixels — avoid on white-shirt portraits',
                },
                {
                  key: 'brush_erase' as const,
                  icon: <Eraser className="w-4 h-4" />,
                  title: 'Manual Erase Brush',
                  desc: 'Paint to fine-tune and remove edges',
                },
                {
                  key: 'brush_restore' as const,
                  icon: <Paintbrush className="w-4 h-4" />,
                  title: 'Restore Brush',
                  desc: 'Paint to recover erased pixels',
                },
              ].map((item) => (
                <button
                  key={item.key}
                  onClick={() => setTool(item.key)}
                  className={`w-full flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    tool === item.key
                      ? 'border-violet-500 bg-violet-50 text-violet-900 ring-1 ring-violet-500/30'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className={`mt-0.5 ${tool === item.key ? 'text-violet-600' : 'text-slate-500'}`}>
                    {item.icon}
                  </div>
                  <div>
                    <p className="text-xs font-bold">{item.title}</p>
                    <p className="text-[10.5px] text-slate-500 mt-0.5">{item.desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Sliders */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-slate-700">Object Tolerance</span>
                <span className="font-mono text-slate-500">{tolerance}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={95}
                value={tolerance}
                onChange={(e) => setTolerance(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-slate-700">Edge Feather (Smooth)</span>
                <span className="font-mono text-slate-500">{feather} px</span>
              </div>
              <input
                type="range"
                min={0}
                max={10}
                value={feather}
                onChange={(e) => setFeather(Number(e.target.value))}
                className="w-full"
              />
            </div>

            {(tool === 'brush_erase' || tool === 'brush_restore') && (
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-semibold text-slate-700">Brush Size</span>
                  <span className="font-mono text-slate-500">{brushSize} px</span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={100}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            )}
          </div>

          {/* Background Color Replacement */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-800">Replace Background Color</h3>
            <div className="grid grid-cols-4 gap-1.5">
              {BACKGROUND_SWATCHES.map((sw) => (
                <button
                  key={sw.value}
                  onClick={() => setPreviewBg(sw.value)}
                  title={sw.label}
                  className={`h-8 rounded-lg border transition-all cursor-pointer ${
                    sw.value === 'transparent' ? 'bg-checkerboard' : ''
                  } ${
                    previewBg === sw.value
                      ? 'ring-2 ring-blue-600 border-blue-600 scale-105'
                      : 'border-slate-300 hover:scale-105'
                  }`}
                  style={sw.value !== 'transparent' ? { backgroundColor: sw.value } : undefined}
                />
              ))}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <input
                type="color"
                value={previewBg === 'transparent' ? '#FFFFFF' : previewBg}
                onChange={(e) => setPreviewBg(e.target.value)}
                className="w-8 h-7 rounded border border-slate-300 p-0.5 cursor-pointer"
              />
              <span className="font-mono text-[11px] text-slate-600">
                {previewBg === 'transparent' ? 'Transparent (PNG)' : previewBg.toUpperCase()}
              </span>
            </div>
          </div>

          {/* Send back to Print Studio */}
          <div className="space-y-1.5 pt-3 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-800">Send Erased Image To Print</h3>
            <button
              onClick={() => sendResult('passport')}
              className={`w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                returnTarget === 'passport'
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
              }`}
            >
              <UserRound className="w-3.5 h-3.5" /> Passport Photo (4×6 / A4)
            </button>
            <button
              onClick={() => sendResult('documents')}
              className={`w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                returnTarget === 'documents'
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
              }`}
            >
              <Send className="w-3.5 h-3.5" /> Apply to Document Studio
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => sendResult('pvc_front')}
                className="flex items-center justify-center gap-1 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-[11px] font-semibold cursor-pointer"
              >
                <CreditCard className="w-3 h-3" /> PVC Front
              </button>
              <button
                onClick={() => sendResult('pvc_back')}
                className="flex items-center justify-center gap-1 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-[11px] font-semibold cursor-pointer"
              >
                <CreditCard className="w-3 h-3" /> PVC Back
              </button>
            </div>
          </div>
        </aside>

        {/* CENTER INTERACTIVE CANVAS */}
        <main className="flex-1 bg-studio-grid flex flex-col min-w-0 overflow-hidden">
          {/* Action Strip */}
          <div className="bg-white/90 backdrop-blur-xs border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Wand2 className="w-4 h-4 text-violet-600" />
                {tool === 'object_wand'
                  ? 'Click any object to auto-erase'
                  : tool === 'global_color'
                  ? 'Click a color to erase everywhere'
                  : tool === 'brush_erase'
                  ? 'Drag to erase manually'
                  : 'Drag to restore erased area'}
              </span>
              {lastErasedCount !== null && (
                <span className="font-mono text-[10.5px] bg-violet-50 text-violet-700 border border-violet-200 px-2 py-0.5 rounded-md">
                  -{lastErasedCount.toLocaleString()} px
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={handleUndo}
                disabled={historyLen === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
                title="Undo (Ctrl+Z)"
              >
                <Undo2 className="w-3.5 h-3.5" /> Undo
              </button>
              <button
                onClick={handleRedo}
                disabled={redoLen === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
                title="Redo (Ctrl+Y)"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={handleReset}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                title="Restore Original"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
              <div className="h-4 w-px bg-slate-200 mx-0.5" />
              <button
                onMouseDown={() => setCompareOriginal(true)}
                onMouseUp={() => setCompareOriginal(false)}
                onMouseLeave={() => setCompareOriginal(false)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer select-none"
                title="Hold to view original"
              >
                <Eye className="w-3.5 h-3.5" /> Hold Original
              </button>
              <div className="flex items-center gap-1 ml-1">
                <button
                  onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
                  className="p-1 rounded border border-slate-200 bg-white text-slate-600 cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-[11px] w-11 text-center text-slate-600">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
                  className="p-1 rounded border border-slate-200 bg-white text-slate-600 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Canvas Viewport */}
          <div className="flex-1 overflow-auto p-6 flex items-center justify-center">
            <div
              className={`relative rounded-xl shadow-2xl shadow-slate-400/35 ring-1 ring-slate-300 overflow-hidden transition-transform origin-center ${
                previewBg === 'transparent' ? 'bg-checkerboard' : ''
              }`}
              style={{
                transform: `scale(${zoom})`,
                backgroundColor: previewBg !== 'transparent' ? previewBg : undefined,
              }}
            >
              <canvas
                ref={canvasRef}
                onMouseDown={handlePointerDown}
                onMouseMove={handlePointerMove}
                onMouseUp={handlePointerUp}
                onMouseLeave={handlePointerUp}
                className={`block max-w-full max-h-[calc(100vh-250px)] w-auto h-auto ${
                  tool === 'object_wand' || tool === 'global_color'
                    ? 'cursor-crosshair'
                    : 'cursor-cell'
                }`}
              />
              {compareOriginal && originalPreviewUrl && (
                <img
                  src={originalPreviewUrl}
                  alt="Original Comparison"
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                />
              )}
            </div>
          </div>
        </main>
      </div>

      <ExportBar
        onExport={handleExport}
        onPrint={handlePrint}
        exporting={exporting}
        summaryText={`Magic Eraser • ${sourceLabel} • Background: ${previewBg === 'transparent' ? 'Transparent' : previewBg.toUpperCase()}`}
      />
    </div>
  );
};
