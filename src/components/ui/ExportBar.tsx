import React from 'react';
import {
  FileText,
  FileType2,
  Image as ImageIcon,
  Printer,
  Loader2,
  Lock,
} from 'lucide-react';
import { ExportFormat } from '../../types/app';
import { useApp } from '../../context/AppContext';

interface ExportBarProps {
  onExport: (format: ExportFormat) => void;
  onPrint: () => void;
  exporting: ExportFormat | null;
  disabled?: boolean;
  summaryText?: string;
}

const FORMATS: { key: ExportFormat; label: string; badge: string; icon: React.ReactNode; cls: string }[] = [
  {
    key: 'pdf',
    label: 'PDF',
    badge: 'Exact Scale',
    icon: <FileText className="w-3.5 h-3.5" />,
    cls: 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100',
  },
  {
    key: 'docx',
    label: 'Word',
    badge: '.docx',
    icon: <FileType2 className="w-3.5 h-3.5" />,
    cls: 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100',
  },
  {
    key: 'jpg',
    label: 'JPG',
    badge: 'Photo',
    icon: <ImageIcon className="w-3.5 h-3.5" />,
    cls: 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100',
  },
  {
    key: 'png',
    label: 'PNG',
    badge: 'Lossless',
    icon: <ImageIcon className="w-3.5 h-3.5" />,
    cls: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
  },
  {
    key: 'tiff',
    label: 'TIFF',
    badge: 'Print DPI',
    icon: <ImageIcon className="w-3.5 h-3.5" />,
    cls: 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100',
  },
];

export const ExportBar: React.FC<ExportBarProps> = ({
  onExport,
  onPrint,
  exporting,
  disabled = false,
  summaryText,
}) => {
  const { hasPermission } = useApp();
  const canExport = hasPermission('export_files');

  return (
    <div className="bg-white border-t border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
      <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0">
        {summaryText ? (
          <span className="font-mono text-[11px] bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md text-slate-700 truncate">
            {summaryText}
          </span>
        ) : (
          <span>Ready to export or print</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {canExport ? (
          FORMATS.map((f) => (
            <button
              key={f.key}
              disabled={disabled || exporting !== null}
              onClick={() => onExport(f.key)}
              title={`Export as ${f.label} (${f.badge})`}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${f.cls}`}
            >
              {exporting === f.key ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                f.icon
              )}
              <span>{f.label}</span>
            </button>
          ))
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 bg-slate-100 px-2.5 py-1.5 rounded-lg border border-slate-200">
            <Lock className="w-3 h-3" /> Export locked by role
          </span>
        )}

        <div className="h-5 w-px bg-slate-200 mx-0.5 hidden sm:block" />

        <button
          disabled={disabled || exporting !== null}
          onClick={onPrint}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>Print Now</span>
        </button>
      </div>
    </div>
  );
};
