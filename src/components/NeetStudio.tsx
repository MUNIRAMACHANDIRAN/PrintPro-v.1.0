import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Upload,
  Sparkles,
  Scissors,
  RotateCcw,
  Eye,
  EyeOff,
  CheckCircle2,
  Loader2,
  UserRound,
  PenTool,
  Move,
  SlidersHorizontal,
  Calendar,
  Image as ImageIcon,
  Printer,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fileToDataUrl, loadImageElement } from '../lib/imageProcessing';
import {
  AIProgressUpdate,
  removeBackgroundAI,
  removePortraitBackgroundSmart,
} from '../lib/portraitCutout';
import { generateSampleEraserPortrait } from '../lib/sampleAssets';
import {
  applySharpness,
  compositeOnWhiteWithDefringe,
  encodeJpegWithinSizeRange,
  enhanceSignatureCanvas,
  JpegEncodeResult,
} from '../lib/neetGenerator';
import { printPages } from '../lib/exportEngine';

type NeetMode = 'photo' | 'signature';
type PhotoSizePreset = 'passport' | 'postcard';
type JpegExtension = 'jpg' | 'jpeg';

function getTodayFormatted(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

const PHOTO_PRESETS: Record<
  PhotoSizePreset,
  { label: string; width: number; height: number; desc: string }
> = {
  passport: {
    label: 'Passport (35×45 mm)',
    width: 413,
    height: 531,
    desc: '413 × 531 px (300 DPI)',
  },
  postcard: {
    label: 'Postcard (4×6 in)',
    width: 1200,
    height: 1800,
    desc: '1200 × 1800 px (300 DPI)',
  },
};

const SIG_WIDTH = 275;
const SIG_HEIGHT = 118;

function createSampleSignatureDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = 550;
  c.height = 236;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(95, 145);
  ctx.bezierCurveTo(120, 60, 155, 65, 145, 140);
  ctx.bezierCurveTo(165, 105, 195, 100, 210, 138);
  ctx.bezierCurveTo(235, 95, 265, 100, 285, 135);
  ctx.bezierCurveTo(315, 75, 345, 85, 360, 132);
  ctx.bezierCurveTo(395, 125, 430, 120, 460, 126);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(110, 172);
  ctx.quadraticCurveTo(270, 158, 445, 168);
  ctx.stroke();
  return c.toDataURL('image/png');
}

export const NeetStudio: React.FC = () => {
  const { pushToast, consumeAccessUse, logPrintJob, logAudit, hasPermission } = useApp();
  const canExport = hasPermission('export_files');

  const [mode, setMode] = useState<NeetMode>('photo');

  // --- Photo state ---
  const [photoOriginalSrc, setPhotoOriginalSrc] = useState<string>(() =>
    generateSampleEraserPortrait()
  );
  const [photoWorkingSrc, setPhotoWorkingSrc] = useState<string>(() =>
    generateSampleEraserPortrait()
  );
  const [photoPreset, setPhotoPreset] = useState<PhotoSizePreset>('passport');
  const [highResDpi, setHighResDpi] = useState<300 | 600>(600);
  const [photoSharpness, setPhotoSharpness] = useState<number>(25);
  const [photoZoom, setPhotoZoom] = useState<number>(1.2);
  const [photoOffsetX, setPhotoOffsetX] = useState<number>(0);
  const [photoOffsetY, setPhotoOffsetY] = useState<number>(-0.02);
  const [showFaceGuide, setShowFaceGuide] = useState<boolean>(true);
  const [showNameDate, setShowNameDate] = useState<boolean>(false);
  const [candidateName, setCandidateName] = useState<string>('');
  const [printDate, setPrintDate] = useState<string>(() => getTodayFormatted());
  const [photoTargetKb, setPhotoTargetKb] = useState<number>(100);
  const [photoResult, setPhotoResult] = useState<JpegEncodeResult | null>(null);
  const [aiProgress, setAiProgress] = useState<AIProgressUpdate | null>(null);
  const [processingBg, setProcessingBg] = useState<boolean>(false);

  // --- Signature state ---
  const [sigSrc, setSigSrc] = useState<string>(() => createSampleSignatureDataUrl());
  const [sigZoom, setSigZoom] = useState<number>(1.0);
  const [sigOffsetX, setSigOffsetX] = useState<number>(0);
  const [sigOffsetY, setSigOffsetY] = useState<number>(0);
  const [sigCleanBg, setSigCleanBg] = useState<boolean>(true);
  const [sigContrast, setSigContrast] = useState<number>(45);
  const [sigTargetKb, setSigTargetKb] = useState<number>(35);
  const [sigResult, setSigResult] = useState<JpegEncodeResult | null>(null);

  const photoInputRef = useRef<HTMLInputElement>(null);
  const sigInputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  // Render & encode NEET Photo
  const renderPhotoOutput = useCallback(async () => {
    try {
      const img = await loadImageElement(photoWorkingSrc);
      const spec = PHOTO_PRESETS[photoPreset];
      const dpiScale = highResDpi === 600 ? 2 : 1;
      const outW = spec.width * dpiScale;
      const outH = spec.height * dpiScale;
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);

      const imgRatio = img.width / img.height;
      const boxRatio = outW / outH;
      let drawW = outW;
      let drawH = outH;
      if (imgRatio > boxRatio) {
        drawH = outH;
        drawW = drawH * imgRatio;
      } else {
        drawW = outW;
        drawH = drawW / imgRatio;
      }

      drawW *= photoZoom;
      drawH *= photoZoom;
      const dx = (outW - drawW) / 2 + photoOffsetX * outW;
      const dy = (outH - drawH) / 2 + photoOffsetY * outH;
      ctx.drawImage(img, dx, dy, drawW, drawH);

      if (photoSharpness > 0) {
        applySharpness(canvas, photoSharpness);
      }

      // Optional bottom strip with Candidate Name & Print Date
      if (showNameDate && (candidateName.trim() || printDate.trim())) {
        const stripH = Math.round(outH * 0.14);
        const stripY = outH - stripH;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, stripY, outW, stripH);

        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = Math.max(1, Math.round(outW * 0.0025));
        ctx.beginPath();
        ctx.moveTo(0, stripY);
        ctx.lineTo(outW, stripY);
        ctx.stroke();

        ctx.fillStyle = '#0F172A';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const nameText = candidateName.trim().toUpperCase();
        const dateText = printDate.trim();
        const nameFontPx = Math.max(14, Math.round(stripH * 0.34));
        const dateFontPx = Math.max(12, Math.round(stripH * 0.28));

        if (nameText && dateText) {
          ctx.font = `700 ${nameFontPx}px Inter, Arial, sans-serif`;
          ctx.fillText(nameText, outW / 2, stripY + stripH * 0.34, outW * 0.92);
          ctx.font = `600 ${dateFontPx}px Inter, Arial, sans-serif`;
          ctx.fillText(dateText, outW / 2, stripY + stripH * 0.72, outW * 0.92);
        } else {
          const single = nameText || dateText;
          ctx.font = `700 ${nameFontPx}px Inter, Arial, sans-serif`;
          ctx.fillText(single, outW / 2, stripY + stripH * 0.5, outW * 0.92);
        }
      }

      const encoded = await encodeJpegWithinSizeRange(canvas, {
        minKb: 10,
        maxKb: 300,
        targetKb: photoTargetKb,
      });
      setPhotoResult(encoded);
    } catch {
      // Ignore transient image decode errors
    }
  }, [
    photoWorkingSrc,
    photoPreset,
    highResDpi,
    photoSharpness,
    photoZoom,
    photoOffsetX,
    photoOffsetY,
    photoTargetKb,
    showNameDate,
    candidateName,
    printDate,
  ]);

  useEffect(() => {
    const t = setTimeout(() => {
      void renderPhotoOutput();
    }, 90);
    return () => clearTimeout(t);
  }, [renderPhotoOutput]);

  // Render & encode NEET Signature
  const renderSigOutput = useCallback(async () => {
    try {
      const img = await loadImageElement(sigSrc);
      const canvas = enhanceSignatureCanvas(img, SIG_WIDTH, SIG_HEIGHT, {
        zoom: sigZoom,
        offsetX: sigOffsetX,
        offsetY: sigOffsetY,
        contrastBoost: sigContrast,
        cleanWhiteBg: sigCleanBg,
      });
      const encoded = await encodeJpegWithinSizeRange(canvas, {
        minKb: 10,
        maxKb: 100,
        targetKb: sigTargetKb,
      });
      setSigResult(encoded);
    } catch {
      // Ignore transient decode errors
    }
  }, [sigSrc, sigZoom, sigOffsetX, sigOffsetY, sigContrast, sigCleanBg, sigTargetKb]);

  useEffect(() => {
    const t = setTimeout(() => {
      void renderSigOutput();
    }, 90);
    return () => clearTimeout(t);
  }, [renderSigOutput]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await fileToDataUrl(file);
      setPhotoOriginalSrc(url);
      setPhotoWorkingSrc(url);
      setPhotoZoom(1.2);
      setPhotoOffsetX(0);
      setPhotoOffsetY(-0.02);
      pushToast('success', 'Photo Loaded', `${file.name} ready for NEET 80% face framing.`);
    } catch {
      pushToast('error', 'Upload Failed', 'Could not read the selected image.');
    }
    e.target.value = '';
  };

  const handleSigUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await fileToDataUrl(file);
      setSigSrc(url);
      setSigZoom(1.0);
      setSigOffsetX(0);
      setSigOffsetY(0);
      pushToast('success', 'Signature Loaded', `${file.name} fitted to ${SIG_WIDTH}×${SIG_HEIGHT} px.`);
    } catch {
      pushToast('error', 'Upload Failed', 'Could not read the selected signature image.');
    }
    e.target.value = '';
  };

  const applyWhiteBgAI = async () => {
    if (processingBg) return;
    setProcessingBg(true);
    try {
      const cutoutUrl = await removeBackgroundAI(photoOriginalSrc, (u) => setAiProgress(u));
      const img = await loadImageElement(cutoutUrl);
      const out = compositeOnWhiteWithDefringe(img);
      setPhotoWorkingSrc(out.toDataURL('image/png'));
      pushToast('success', 'Plain White Background Applied', 'AI cutout defringed onto pure #FFFFFF.');
    } catch (err) {
      pushToast(
        'error',
        'AI Background Removal Failed',
        err instanceof Error ? err.message : 'Try Fast White instead.'
      );
    } finally {
      setProcessingBg(false);
      setAiProgress(null);
    }
  };

  const applyWhiteBgFast = async () => {
    if (processingBg) return;
    setProcessingBg(true);
    try {
      const img = await loadImageElement(photoOriginalSrc);
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      removePortraitBackgroundSmart(c, 28, 20);
      const out = compositeOnWhiteWithDefringe(c);
      setPhotoWorkingSrc(out.toDataURL('image/png'));
      pushToast('success', 'Plain White Background Applied', 'Edge-aware cutout & defringe complete.');
    } catch {
      pushToast('error', 'Background Cutout Failed', 'Could not process image.');
    } finally {
      setProcessingBg(false);
    }
  };

  const activeResult = mode === 'photo' ? photoResult : sigResult;

  const triggerDownload = (ext: JpegExtension) => {
    if (!activeResult) return;
    const jobLabel = mode === 'photo' ? 'NEET Photograph' : 'NEET Signature';
    if (!consumeAccessUse(`NEET Export: ${jobLabel}`)) return;

    const filename =
      mode === 'photo'
        ? `NEET_Photo_${photoPreset}_${activeResult.sizeKb}KB.${ext}`
        : `NEET_Signature_275x118_${activeResult.sizeKb}KB.${ext}`;

    const a = document.createElement('a');
    a.href = activeResult.dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    logPrintJob({
      jobName: filename,
      studio: 'Passport Studio',
      paperSize: `${activeResult.width}x${activeResult.height} px`,
      printerName: `Local ${ext.toUpperCase()} Download`,
      format: 'jpg',
      colorMode: 'color',
      dpi: 300,
      copies: 1,
    });
    logAudit(
      'NEET Image Downloaded',
      'Passport Studio',
      `Exported ${filename} (${activeResult.width}×${activeResult.height} px, ${activeResult.sizeKb} KB, ${ext.toUpperCase()})`
    );
    pushToast(
      'success',
      `NEET ${ext.toUpperCase()} Downloaded`,
      `${filename} • ${activeResult.sizeKb} KB (${activeResult.width}×${activeResult.height} px)`
    );
  };

  const handlePrint = async () => {
    if (!activeResult) return;
    if (!consumeAccessUse('NEET Print')) return;

    const img = await loadImageElement(activeResult.dataUrl);
    const c = document.createElement('canvas');
    c.width = activeResult.width;
    c.height = activeResult.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);

    const wMm = mode === 'photo' ? (photoPreset === 'passport' ? 35 : 101.6) : 50;
    const hMm = mode === 'photo' ? (photoPreset === 'passport' ? 45 : 152.4) : 21.5;

    printPages(
      [{ canvas: c, widthMm: wMm, heightMm: hMm }],
      mode === 'photo' ? 'NEET Photo' : 'NEET Signature'
    );
    logPrintJob({
      jobName: mode === 'photo' ? `NEET_Photo_${photoPreset}` : 'NEET_Signature_275x118',
      studio: 'Passport Studio',
      paperSize: `${activeResult.width}x${activeResult.height} px`,
      printerName: 'System Print',
      format: 'PRINT',
      colorMode: 'color',
      dpi: 300,
      copies: 1,
    });
  };

  const startDrag = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: mode === 'photo' ? photoOffsetX : sigOffsetX,
      origY: mode === 'photo' ? photoOffsetY : sigOffsetY,
    };
  };

  const onDragMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = (e.clientX - dragRef.current.startX) / 260;
    const dy = (e.clientY - dragRef.current.startY) / 320;
    const nextX = Math.max(-0.45, Math.min(0.45, dragRef.current.origX + dx));
    const nextY = Math.max(-0.45, Math.min(0.45, dragRef.current.origY + dy));
    if (mode === 'photo') {
      setPhotoOffsetX(Number(nextX.toFixed(3)));
      setPhotoOffsetY(Number(nextY.toFixed(3)));
    } else {
      setSigOffsetX(Number(nextX.toFixed(3)));
      setSigOffsetY(Number(nextY.toFixed(3)));
    }
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const summaryText = activeResult
    ? mode === 'photo'
      ? `NEET Photo (${PHOTO_PRESETS[photoPreset].label}) • ${activeResult.width}×${activeResult.height} px • ${activeResult.sizeKb} KB • 80% Face`
      : `NEET Signature • ${activeResult.width}×${activeResult.height} px • ${activeResult.sizeKb} KB`
    : 'Preparing NEET preview…';

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[#F4F6FA]">
      {/* 3-Column Studio Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left Controls Panel */}
        <div className="w-full lg:w-[320px] xl:w-[340px] bg-white border-r border-slate-200 overflow-y-auto shrink-0 p-4 space-y-4">
          {/* Mode Switcher */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100">
            <button
              type="button"
              onClick={() => setMode('photo')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                mode === 'photo'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserRound className="w-3.5 h-3.5" />
              NEET Photo (80%)
            </button>
            <button
              type="button"
              onClick={() => setMode('signature')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                mode === 'signature'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              Signature
            </button>
          </div>

          {mode === 'photo' ? (
            <>
              {/* 1. Upload & White Background */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  1. Candidate Photo &amp; White BG
                </p>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border-2 border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/40 text-xs font-semibold text-slate-700 transition-all cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-blue-600" />
                  Upload Candidate Photo
                </button>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={processingBg}
                    onClick={applyWhiteBgAI}
                    className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold disabled:opacity-60 cursor-pointer"
                  >
                    {processingBg && aiProgress ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    AI White
                  </button>
                  <button
                    type="button"
                    disabled={processingBg}
                    onClick={applyWhiteBgFast}
                    className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold disabled:opacity-60 cursor-pointer"
                  >
                    <Scissors className="w-3 h-3" />
                    Fast White
                  </button>
                  <button
                    type="button"
                    disabled={processingBg}
                    onClick={() => setPhotoWorkingSrc(photoOriginalSrc)}
                    className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold disabled:opacity-60 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Original
                  </button>
                </div>

                {aiProgress && (
                  <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="flex items-center justify-between text-[10px] text-slate-600 mb-1">
                      <span>{aiProgress.stage}</span>
                      <span className="font-mono font-semibold">{aiProgress.percent}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 transition-all"
                        style={{ width: `${aiProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Output Photo Size */}
              <div className="space-y-2 pt-3 border-t border-slate-100">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  2. Output Photo Size
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(['passport', 'postcard'] as PhotoSizePreset[]).map((key) => {
                    const p = PHOTO_PRESETS[key];
                    const scale = highResDpi === 600 ? 2 : 1;
                    const active = photoPreset === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setPhotoPreset(key)}
                        className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                            : 'border-slate-200 hover:border-slate-300 text-slate-700'
                        }`}
                      >
                        <p className="text-[11px] font-semibold">{p.label}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {p.width * scale} × {p.height * scale} px
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] font-semibold text-slate-600">Resolution</span>
                  <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                    {([300, 600] as const).map((dpi) => (
                      <button
                        key={dpi}
                        type="button"
                        onClick={() => setHighResDpi(dpi)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                          highResDpi === dpi
                            ? 'bg-white text-blue-700 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {dpi} DPI {dpi === 600 ? '(HD)' : ''}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 3. 80% Face Framing */}
              <div className="space-y-2.5 pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1">
                    <SlidersHorizontal className="w-3 h-3 text-blue-600" />
                    3. 80% Face Framing
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowFaceGuide((s) => !s)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    {showFaceGuide ? (
                      <>
                        <Eye className="w-3 h-3" /> Guide On
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3 h-3" /> Guide Off
                      </>
                    )}
                  </button>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                    <span>Face Zoom</span>
                    <span className="font-mono font-semibold">{photoZoom.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.7}
                    max={2.5}
                    step={0.02}
                    value={photoZoom}
                    onChange={(e) => setPhotoZoom(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                    <span>Sharpness / Clarity</span>
                    <span className="font-mono font-semibold">{photoSharpness}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={photoSharpness}
                    onChange={(e) => setPhotoSharpness(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                      <span>Pan X</span>
                      <span className="font-mono">{Math.round(photoOffsetX * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={-0.35}
                      max={0.35}
                      step={0.01}
                      value={photoOffsetX}
                      onChange={(e) => setPhotoOffsetX(Number(e.target.value))}
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                      <span>Pan Y</span>
                      <span className="font-mono">{Math.round(photoOffsetY * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={-0.35}
                      max={0.35}
                      step={0.01}
                      value={photoOffsetY}
                      onChange={(e) => setPhotoOffsetY(Number(e.target.value))}
                      className="w-full accent-blue-600"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Name & Print Date (Bottom) */}
              <div className="space-y-2 pt-3 border-t border-slate-100">
                <label className="flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-blue-600" />
                    Name &amp; Print Date (Bottom)
                  </span>
                  <input
                    type="checkbox"
                    checked={showNameDate}
                    onChange={(e) => setShowNameDate(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                </label>

                {showNameDate && (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={candidateName}
                      onChange={(e) => setCandidateName(e.target.value)}
                      placeholder="Candidate Name"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={printDate}
                        onChange={(e) => setPrintDate(e.target.value)}
                        placeholder="DD-MM-YYYY"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setPrintDate(getTodayFormatted())}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
                      >
                        Today
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Signature Upload */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  1. Upload Signature
                </p>
                <input
                  ref={sigInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSigUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => sigInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border-2 border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/40 text-xs font-semibold text-slate-700 transition-all cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-blue-600" />
                  Upload Signature Image
                </button>
              </div>

              {/* Signature Adjustments */}
              <div className="space-y-3 pt-3 border-t border-slate-100">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  2. Clean &amp; Fit (275 × 118 px)
                </p>
                <label className="flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer">
                  <span>Clean White Background</span>
                  <input
                    type="checkbox"
                    checked={sigCleanBg}
                    onChange={(e) => setSigCleanBg(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                </label>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                    <span>Ink Contrast</span>
                    <span className="font-mono font-semibold">{sigContrast}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={sigContrast}
                    onChange={(e) => setSigContrast(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                    <span>Signature Zoom</span>
                    <span className="font-mono font-semibold">{sigZoom.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.4}
                    step={0.05}
                    value={sigZoom}
                    onChange={(e) => setSigZoom(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                    <span>Sharpness / Clarity</span>
                    <span className="font-mono font-semibold">{photoSharpness}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={photoSharpness}
                    onChange={(e) => setPhotoSharpness(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                      <span>Pan X</span>
                      <span className="font-mono">{Math.round(sigOffsetX * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={-0.35}
                      max={0.35}
                      step={0.01}
                      value={sigOffsetX}
                      onChange={(e) => setSigOffsetX(Number(e.target.value))}
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                      <span>Pan Y</span>
                      <span className="font-mono">{Math.round(sigOffsetY * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={-0.35}
                      max={0.35}
                      step={0.01}
                      value={sigOffsetY}
                      onChange={(e) => setSigOffsetY(Number(e.target.value))}
                      className="w-full accent-blue-600"
                    />
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Center Dotted Canvas Preview (Centered) */}
        <div
          className="flex-1 min-h-0 overflow-auto flex items-center justify-center p-4 sm:p-6"
          style={{
            backgroundColor: '#EEF2F7',
            backgroundImage: 'radial-gradient(#CBD5E1 1.25px, transparent 1.25px)',
            backgroundSize: '18px 18px',
          }}
        >
          {mode === 'photo' ? (
            <div className="flex flex-col items-center">
              <div className="flex items-center gap-2 mb-2.5 px-3 py-1 rounded-full bg-white/90 border border-slate-200 shadow-sm text-[11px] font-medium text-slate-600">
                <Move className="w-3.5 h-3.5 text-blue-600" />
                <span>Drag photo to center face inside 80% guide</span>
              </div>

              <div
                onPointerDown={startDrag}
                onPointerMove={onDragMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                className="relative bg-white rounded-xl shadow-2xl border border-slate-300 overflow-hidden select-none cursor-grab active:cursor-grabbing"
                style={{
                  width: photoPreset === 'passport' ? 270 : 250,
                  height: photoPreset === 'passport' ? 347 : 375,
                }}
              >
                {photoResult && (
                  <img
                    src={photoResult.dataUrl}
                    alt="NEET Photo Preview"
                    draggable={false}
                    className="w-full h-full object-contain pointer-events-none"
                  />
                )}

                {showFaceGuide && (
                  <div className="absolute inset-0 pointer-events-none">
                    <div
                      className="absolute border-2 border-dashed border-blue-600/85 rounded-lg"
                      style={{
                        top: '7%',
                        left: '10%',
                        right: '10%',
                        bottom: showNameDate ? '18%' : '13%',
                      }}
                    >
                      <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded bg-blue-600 text-white text-[9px] font-bold shadow">
                        80% Face Coverage (Incl. Ears)
                      </span>
                      <div
                        className="absolute left-0 right-0 border-t border-dotted border-blue-400/70"
                        style={{ top: '42%' }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center">
              <div className="flex items-center gap-2 mb-2.5 px-3 py-1 rounded-full bg-white/90 border border-slate-200 shadow-sm text-[11px] font-medium text-slate-600">
                <Move className="w-3.5 h-3.5 text-blue-600" />
                <span>Drag signature to center inside 275×118 frame</span>
              </div>

              <div
                onPointerDown={startDrag}
                onPointerMove={onDragMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                className="relative bg-white rounded-xl shadow-2xl border border-slate-300 overflow-hidden select-none cursor-grab active:cursor-grabbing flex items-center justify-center p-4"
                style={{ width: 380, height: 164 }}
              >
                {sigResult && (
                  <img
                    src={sigResult.dataUrl}
                    alt="NEET Signature Preview"
                    draggable={false}
                    className="w-full h-full object-contain pointer-events-none border border-dashed border-slate-300"
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right File Size & Requirements Panel */}
        <div className="w-full lg:w-[290px] xl:w-[310px] bg-white border-l border-slate-200 overflow-y-auto shrink-0 p-4 space-y-4">
          {mode === 'photo' ? (
            <>
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80 space-y-1.5">
                <p className="text-[11px] font-bold text-blue-900 uppercase tracking-wider">
                  NEET Photo Guidelines
                </p>
                <ul className="text-[11px] text-blue-800 space-y-1">
                  <li className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>80% Face Coverage:</strong> Face + ears visible, no mask.
                    </span>
                  </li>
                  <li className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>White Background:</strong> Plain #FFFFFF background.
                    </span>
                  </li>
                  <li className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>Format &amp; Size:</strong> JPG / JPEG, 10 KB – 300 KB.
                    </span>
                  </li>
                </ul>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Target File Size (10–300 KB)
                  </label>
                  <span className="font-mono text-xs font-bold text-blue-700">
                    {photoTargetKb} KB
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={300}
                  step={5}
                  value={photoTargetKb}
                  onChange={(e) => setPhotoTargetKb(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[20, 50, 100, 150, 200, 250, 300].map((kb) => (
                    <button
                      key={kb}
                      type="button"
                      onClick={() => setPhotoTargetKb(kb)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                        photoTargetKb === kb
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-300'
                      }`}
                    >
                      {kb} KB
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200/80 space-y-2">
                <p className="text-[11px] font-bold text-indigo-900 uppercase tracking-wider">
                  NEET Signature Guidelines
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="bg-white rounded-lg p-2 border border-indigo-100">
                    <p className="text-[9px] text-indigo-500 font-semibold">Dimensions</p>
                    <p className="text-[11px] font-bold text-slate-900 mt-0.5">275×118</p>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-indigo-100">
                    <p className="text-[9px] text-indigo-500 font-semibold">Size</p>
                    <p className="text-[11px] font-bold text-slate-900 mt-0.5">10–100 KB</p>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-indigo-100">
                    <p className="text-[9px] text-indigo-500 font-semibold">Format</p>
                    <p className="text-[11px] font-bold text-slate-900 mt-0.5">JPG/JPEG</p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Target File Size (10–100 KB)
                  </label>
                  <span className="font-mono text-xs font-bold text-blue-700">
                    {sigTargetKb} KB
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={sigTargetKb}
                  onChange={(e) => setSigTargetKb(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[15, 25, 40, 60, 80, 100].map((kb) => (
                    <button
                      key={kb}
                      type="button"
                      onClick={() => setSigTargetKb(kb)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                        sigTargetKb === kb
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-300'
                      }`}
                    >
                      {kb} KB
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Live Output Info */}
          {activeResult && (
            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                Ready Output
              </p>
              <div className="flex items-center justify-between text-xs text-emerald-900">
                <span>Dimensions</span>
                <span className="font-mono font-bold">
                  {activeResult.width} × {activeResult.height} px
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-emerald-900">
                <span>Exact File Size</span>
                <span className="font-mono font-bold">{activeResult.sizeKb} KB</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Export Bar (Matching PassportStudio style) */}
      <div className="bg-white border-t border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0">
          <span className="font-mono text-[11px] bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md text-slate-700 truncate">
            {summaryText}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canExport && (
            <>
              <button
                type="button"
                disabled={!activeResult}
                onClick={() => triggerDownload('jpg')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 text-xs font-semibold transition-all disabled:opacity-45 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>JPG</span>
              </button>
              <button
                type="button"
                disabled={!activeResult}
                onClick={() => triggerDownload('jpeg')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold transition-all disabled:opacity-45 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>JPEG</span>
              </button>
            </>
          )}

          <div className="h-5 w-px bg-slate-200 mx-0.5 hidden sm:block" />

          <button
            type="button"
            disabled={!activeResult}
            onClick={handlePrint}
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
