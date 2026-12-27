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
  Fingerprint,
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

type NeetMode = 'photo' | 'signature' | 'thumb';
type PhotoSizePreset = 'passport' | 'postcard' | 'custom';
type JpegExtension = 'jpg' | 'jpeg';

function getTodayFormatted(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

const PHOTO_PRESETS: Record<
  Exclude<PhotoSizePreset, 'custom'>,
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
const THUMB_WIDTH = 300;
const THUMB_HEIGHT = 225;

function createSampleThumbDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = 400;
  c.height = 300;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#1E3A8A';
  ctx.lineWidth = 2.5;
  for (let r = 12; r <= 78; r += 8) {
    ctx.beginPath();
    ctx.ellipse(200, 150, r * 0.72, r * 1.08, -0.08, 0.25, Math.PI * 1.9);
    ctx.stroke();
  }
  return c.toDataURL('image/png');
}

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
  const [customPhotoW, setCustomPhotoW] = useState<number>(600);
  const [customPhotoH, setCustomPhotoH] = useState<number>(800);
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
  const [sigUseCustomSize, setSigUseCustomSize] = useState<boolean>(false);
  const [customSigW, setCustomSigW] = useState<number>(SIG_WIDTH);
  const [customSigH, setCustomSigH] = useState<number>(SIG_HEIGHT);
  const [sigZoom, setSigZoom] = useState<number>(1.0);
  const [sigOffsetX, setSigOffsetX] = useState<number>(0);
  const [sigOffsetY, setSigOffsetY] = useState<number>(0);
  const [sigCleanBg, setSigCleanBg] = useState<boolean>(true);
  const [sigContrast, setSigContrast] = useState<number>(45);
  const [sigTargetKb, setSigTargetKb] = useState<number>(35);
  const [sigResult, setSigResult] = useState<JpegEncodeResult | null>(null);

  // --- Thumb Impression state ---
  const [thumbSrc, setThumbSrc] = useState<string>(() => createSampleThumbDataUrl());
  const [thumbUseCustomSize, setThumbUseCustomSize] = useState<boolean>(false);
  const [customThumbW, setCustomThumbW] = useState<number>(THUMB_WIDTH);
  const [customThumbH, setCustomThumbH] = useState<number>(THUMB_HEIGHT);
  const [thumbZoom, setThumbZoom] = useState<number>(1.0);
  const [thumbOffsetX, setThumbOffsetX] = useState<number>(0);
  const [thumbOffsetY, setThumbOffsetY] = useState<number>(0);
  const [thumbCleanBg, setThumbCleanBg] = useState<boolean>(true);
  const [thumbContrast, setThumbContrast] = useState<number>(40);
  const [thumbTargetKb, setThumbTargetKb] = useState<number>(50);
  const [thumbResult, setThumbResult] = useState<JpegEncodeResult | null>(null);

  const photoInputRef = useRef<HTMLInputElement>(null);
  const sigInputRef = useRef<HTMLInputElement>(null);
  const thumbInputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  // Render & encode NEET Photo
  const renderPhotoOutput = useCallback(async () => {
    try {
      const img = await loadImageElement(photoWorkingSrc);
      const dpiScale = highResDpi === 600 ? 2 : 1;
      const outW =
        photoPreset === 'custom'
          ? Math.max(100, Math.min(4000, Math.round(customPhotoW || 600)))
          : PHOTO_PRESETS[photoPreset].width * dpiScale;
      const outH =
        photoPreset === 'custom'
          ? Math.max(100, Math.min(4000, Math.round(customPhotoH || 800)))
          : PHOTO_PRESETS[photoPreset].height * dpiScale;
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
    customPhotoW,
    customPhotoH,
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
      const w = sigUseCustomSize
        ? Math.max(80, Math.min(2000, Math.round(customSigW || SIG_WIDTH)))
        : SIG_WIDTH;
      const h = sigUseCustomSize
        ? Math.max(40, Math.min(2000, Math.round(customSigH || SIG_HEIGHT)))
        : SIG_HEIGHT;
      const canvas = enhanceSignatureCanvas(img, w, h, {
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
  }, [
    sigSrc,
    sigUseCustomSize,
    customSigW,
    customSigH,
    sigZoom,
    sigOffsetX,
    sigOffsetY,
    sigContrast,
    sigCleanBg,
    sigTargetKb,
  ]);

  useEffect(() => {
    const t = setTimeout(() => {
      void renderSigOutput();
    }, 90);
    return () => clearTimeout(t);
  }, [renderSigOutput]);

  // Render & encode NEET Thumb Impression
  const renderThumbOutput = useCallback(async () => {
    try {
      const img = await loadImageElement(thumbSrc);
      const w = thumbUseCustomSize
        ? Math.max(80, Math.min(2000, Math.round(customThumbW || THUMB_WIDTH)))
        : THUMB_WIDTH;
      const h = thumbUseCustomSize
        ? Math.max(80, Math.min(2000, Math.round(customThumbH || THUMB_HEIGHT)))
        : THUMB_HEIGHT;
      const canvas = enhanceSignatureCanvas(img, w, h, {
        zoom: thumbZoom,
        offsetX: thumbOffsetX,
        offsetY: thumbOffsetY,
        contrastBoost: thumbContrast,
        cleanWhiteBg: thumbCleanBg,
      });
      const encoded = await encodeJpegWithinSizeRange(canvas, {
        minKb: 10,
        maxKb: 200,
        targetKb: thumbTargetKb,
      });
      setThumbResult(encoded);
    } catch {
      // Ignore transient decode errors
    }
  }, [
    thumbSrc,
    thumbUseCustomSize,
    customThumbW,
    customThumbH,
    thumbZoom,
    thumbOffsetX,
    thumbOffsetY,
    thumbContrast,
    thumbCleanBg,
    thumbTargetKb,
  ]);

  useEffect(() => {
    const t = setTimeout(() => {
      void renderThumbOutput();
    }, 90);
    return () => clearTimeout(t);
  }, [renderThumbOutput]);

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

  const handleThumbUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await fileToDataUrl(file);
      setThumbSrc(url);
      setThumbZoom(1.0);
      setThumbOffsetX(0);
      setThumbOffsetY(0);
      pushToast(
        'success',
        'Thumb Impression Loaded',
        `${file.name} fitted to ${THUMB_WIDTH}×${THUMB_HEIGHT} px.`
      );
    } catch {
      pushToast('error', 'Upload Failed', 'Could not read the selected thumb impression image.');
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

  const activeResult =
    mode === 'photo' ? photoResult : mode === 'signature' ? sigResult : thumbResult;

  const triggerDownload = (ext: JpegExtension) => {
    if (!activeResult) return;
    const jobLabel =
      mode === 'photo'
        ? 'NEET Photograph'
        : mode === 'signature'
        ? 'NEET Signature'
        : 'NEET Thumb Impression';
    if (!consumeAccessUse(`NEET Export: ${jobLabel}`)) return;

    const filename =
      mode === 'photo'
        ? `NEET_Photo_${photoPreset}_${activeResult.width}x${activeResult.height}_${activeResult.sizeKb}KB.${ext}`
        : mode === 'signature'
        ? `NEET_Signature_${activeResult.width}x${activeResult.height}_${activeResult.sizeKb}KB.${ext}`
        : `NEET_Thumb_${activeResult.width}x${activeResult.height}_${activeResult.sizeKb}KB.${ext}`;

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

    const wMm =
      mode === 'photo'
        ? photoPreset === 'postcard'
          ? 101.6
          : 35
        : mode === 'signature'
        ? 50
        : 45;
    const hMm =
      mode === 'photo'
        ? photoPreset === 'postcard'
          ? 152.4
          : 45
        : mode === 'signature'
        ? 21.5
        : 33.75;

    printPages(
      [{ canvas: c, widthMm: wMm, heightMm: hMm }],
      mode === 'photo'
        ? 'NEET Photo'
        : mode === 'signature'
        ? 'NEET Signature'
        : 'NEET Thumb Impression'
    );
    logPrintJob({
      jobName:
        mode === 'photo'
          ? `NEET_Photo_${photoPreset}`
          : mode === 'signature'
          ? 'NEET_Signature'
          : 'NEET_Thumb',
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
      origX: mode === 'photo' ? photoOffsetX : mode === 'signature' ? sigOffsetX : thumbOffsetX,
      origY: mode === 'photo' ? photoOffsetY : mode === 'signature' ? sigOffsetY : thumbOffsetY,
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
    } else if (mode === 'signature') {
      setSigOffsetX(Number(nextX.toFixed(3)));
      setSigOffsetY(Number(nextY.toFixed(3)));
    } else {
      setThumbOffsetX(Number(nextX.toFixed(3)));
      setThumbOffsetY(Number(nextY.toFixed(3)));
    }
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const summaryText = activeResult
    ? mode === 'photo'
      ? `NEET Photo (${photoPreset === 'custom' ? 'Custom' : PHOTO_PRESETS[photoPreset].label}) • ${activeResult.width}×${activeResult.height} px • ${activeResult.sizeKb} KB`
      : mode === 'signature'
      ? `NEET Signature • ${activeResult.width}×${activeResult.height} px • ${activeResult.sizeKb} KB`
      : `NEET Thumb Impression • ${activeResult.width}×${activeResult.height} px • ${activeResult.sizeKb} KB`
    : 'Preparing NEET preview…';

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[#F4F6FA]">
      {/* 3-Column Studio Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left Controls Panel */}
        <div className="w-full lg:w-[320px] xl:w-[340px] bg-white border-r border-slate-200 overflow-y-auto shrink-0 p-4 space-y-4">
          {/* Mode Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100">
            <button
              type="button"
              onClick={() => setMode('photo')}
              className={`flex items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                mode === 'photo'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserRound className="w-3.5 h-3.5" />
              Photo
            </button>
            <button
              type="button"
              onClick={() => setMode('signature')}
              className={`flex items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                mode === 'signature'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              Signature
            </button>
            <button
              type="button"
              onClick={() => setMode('thumb')}
              className={`flex items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                mode === 'thumb'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Fingerprint className="w-3.5 h-3.5" />
              Thumb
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
                <div className="grid grid-cols-3 gap-1.5">
                  {(['passport', 'postcard'] as const).map((key) => {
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
                        <p className="text-[11px] font-semibold leading-tight">
                          {key === 'passport' ? 'Passport' : 'Postcard'}
                        </p>
                        <p className="text-[9px] text-slate-500 mt-0.5">
                          {p.width * scale}×{p.height * scale}
                        </p>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setPhotoPreset('custom')}
                    className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                      photoPreset === 'custom'
                        ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <p className="text-[11px] font-semibold leading-tight">Custom</p>
                    <p className="text-[9px] text-slate-500 mt-0.5">
                      {customPhotoW}×{customPhotoH}
                    </p>
                  </button>
                </div>

                {photoPreset === 'custom' ? (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Width (px)
                      </label>
                      <input
                        type="number"
                        min={100}
                        max={4000}
                        value={customPhotoW}
                        onChange={(e) => setCustomPhotoW(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Height (px)
                      </label>
                      <input
                        type="number"
                        min={100}
                        max={4000}
                        value={customPhotoH}
                        onChange={(e) => setCustomPhotoH(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-900"
                      />
                    </div>
                  </div>
                ) : (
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
                )}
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
          ) : mode === 'signature' ? (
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

              {/* Signature Size Preset / Custom */}
              <div className="space-y-2 pt-3 border-t border-slate-100">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  2. Dimensions (px)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSigUseCustomSize(false)}
                    className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                      !sigUseCustomSize
                        ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <p className="text-[11px] font-semibold">NEET Default</p>
                    <p className="text-[10px] text-slate-500">275 × 118 px</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSigUseCustomSize(true)}
                    className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                      sigUseCustomSize
                        ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <p className="text-[11px] font-semibold">Custom Size</p>
                    <p className="text-[10px] text-slate-500">
                      {customSigW} × {customSigH} px
                    </p>
                  </button>
                </div>
                {sigUseCustomSize && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Width (px)
                      </label>
                      <input
                        type="number"
                        min={80}
                        max={2000}
                        value={customSigW}
                        onChange={(e) => setCustomSigW(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Height (px)
                      </label>
                      <input
                        type="number"
                        min={40}
                        max={2000}
                        value={customSigH}
                        onChange={(e) => setCustomSigH(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-900"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Signature Adjustments */}
              <div className="space-y-3 pt-3 border-t border-slate-100">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  3. Clean &amp; Fit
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
          ) : (
            <>
              {/* Thumb Impression Upload */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  1. Upload Thumb Impression
                </p>
                <input
                  ref={thumbInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleThumbUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => thumbInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border-2 border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/40 text-xs font-semibold text-slate-700 transition-all cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-blue-600" />
                  Upload Thumb Impression
                </button>
              </div>

              {/* Thumb Size Preset / Custom */}
              <div className="space-y-2 pt-3 border-t border-slate-100">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  2. Dimensions (px)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setThumbUseCustomSize(false)}
                    className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                      !thumbUseCustomSize
                        ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <p className="text-[11px] font-semibold">NEET Default</p>
                    <p className="text-[10px] text-slate-500">300 × 225 px</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setThumbUseCustomSize(true)}
                    className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                      thumbUseCustomSize
                        ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <p className="text-[11px] font-semibold">Custom Size</p>
                    <p className="text-[10px] text-slate-500">
                      {customThumbW} × {customThumbH} px
                    </p>
                  </button>
                </div>
                {thumbUseCustomSize && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Width (px)
                      </label>
                      <input
                        type="number"
                        min={80}
                        max={2000}
                        value={customThumbW}
                        onChange={(e) => setCustomThumbW(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Height (px)
                      </label>
                      <input
                        type="number"
                        min={80}
                        max={2000}
                        value={customThumbH}
                        onChange={(e) => setCustomThumbH(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-900"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Thumb Adjustments */}
              <div className="space-y-3 pt-3 border-t border-slate-100">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  3. Clean &amp; Fit
                </p>
                <label className="flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer">
                  <span>Clean White Background</span>
                  <input
                    type="checkbox"
                    checked={thumbCleanBg}
                    onChange={(e) => setThumbCleanBg(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                </label>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                    <span>Ridge / Ink Contrast</span>
                    <span className="font-mono font-semibold">{thumbContrast}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={thumbContrast}
                    onChange={(e) => setThumbContrast(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                    <span>Thumb Zoom</span>
                    <span className="font-mono font-semibold">{thumbZoom.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.4}
                    step={0.05}
                    value={thumbZoom}
                    onChange={(e) => setThumbZoom(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                      <span>Pan X</span>
                      <span className="font-mono">{Math.round(thumbOffsetX * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={-0.35}
                      max={0.35}
                      step={0.01}
                      value={thumbOffsetX}
                      onChange={(e) => setThumbOffsetX(Number(e.target.value))}
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                      <span>Pan Y</span>
                      <span className="font-mono">{Math.round(thumbOffsetY * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={-0.35}
                      max={0.35}
                      step={0.01}
                      value={thumbOffsetY}
                      onChange={(e) => setThumbOffsetY(Number(e.target.value))}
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
                  width:
                    photoPreset === 'custom'
                      ? Math.min(340, Math.max(180, Math.round(340 * (customPhotoW / Math.max(1, customPhotoH)))))
                      : photoPreset === 'passport'
                      ? 270
                      : 250,
                  height:
                    photoPreset === 'custom'
                      ? Math.min(360, Math.max(180, Math.round(340 * (customPhotoH / Math.max(1, customPhotoW)))))
                      : photoPreset === 'passport'
                      ? 347
                      : 375,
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
          ) : mode === 'signature' ? (
            <div className="flex flex-col items-center">
              <div className="flex items-center gap-2 mb-2.5 px-3 py-1 rounded-full bg-white/90 border border-slate-200 shadow-sm text-[11px] font-medium text-slate-600">
                <Move className="w-3.5 h-3.5 text-blue-600" />
                <span>
                  Drag signature to center inside {sigUseCustomSize ? `${customSigW}×${customSigH}` : '275×118'} frame
                </span>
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
          ) : (
            <div className="flex flex-col items-center">
              <div className="flex items-center gap-2 mb-2.5 px-3 py-1 rounded-full bg-white/90 border border-slate-200 shadow-sm text-[11px] font-medium text-slate-600">
                <Move className="w-3.5 h-3.5 text-blue-600" />
                <span>
                  Drag thumb impression to center inside{' '}
                  {thumbUseCustomSize ? `${customThumbW}×${customThumbH}` : '300×225'} frame
                </span>
              </div>

              <div
                onPointerDown={startDrag}
                onPointerMove={onDragMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                className="relative bg-white rounded-xl shadow-2xl border border-slate-300 overflow-hidden select-none cursor-grab active:cursor-grabbing flex items-center justify-center p-4"
                style={{ width: 340, height: 255 }}
              >
                {thumbResult && (
                  <img
                    src={thumbResult.dataUrl}
                    alt="NEET Thumb Impression Preview"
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
          ) : mode === 'signature' ? (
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
          ) : (
            <>
              <div className="p-3 rounded-xl bg-violet-50/70 border border-violet-200/80 space-y-2">
                <p className="text-[11px] font-bold text-violet-900 uppercase tracking-wider">
                  Thumb Impression Guidelines
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="bg-white rounded-lg p-2 border border-violet-100">
                    <p className="text-[9px] text-violet-500 font-semibold">Dimensions</p>
                    <p className="text-[11px] font-bold text-slate-900 mt-0.5">300×225</p>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-violet-100">
                    <p className="text-[9px] text-violet-500 font-semibold">Size</p>
                    <p className="text-[11px] font-bold text-slate-900 mt-0.5">10–200 KB</p>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-violet-100">
                    <p className="text-[9px] text-violet-500 font-semibold">Format</p>
                    <p className="text-[11px] font-bold text-slate-900 mt-0.5">JPG/JPEG</p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Target File Size (10–200 KB)
                  </label>
                  <span className="font-mono text-xs font-bold text-blue-700">
                    {thumbTargetKb} KB
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={200}
                  step={5}
                  value={thumbTargetKb}
                  onChange={(e) => setThumbTargetKb(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[20, 50, 100, 150, 200].map((kb) => (
                    <button
                      key={kb}
                      type="button"
                      onClick={() => setThumbTargetKb(kb)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                        thumbTargetKb === kb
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
