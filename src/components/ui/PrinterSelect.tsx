import React from 'react';
import { RefreshCw, CheckCircle2, WifiOff, Printer } from 'lucide-react';
import { PrinterProfile } from '../../types/app';
import { useApp } from '../../context/AppContext';

interface PrinterSelectProps {
  value: string;
  onChange: (printerId: string, profile: PrinterProfile) => void;
  label?: string;
  showDescription?: boolean;
}

export const PrinterSelect: React.FC<PrinterSelectProps> = ({
  value,
  onChange,
  label = 'Select Printer Option',
  showDescription = true,
}) => {
  const { printers, printersSource, printersScanning, refreshPrinters } = useApp();

  const localPrinters = printers.filter((p) => p.isLocal);
  const presetPrinters = printers.filter((p) => !p.isLocal);
  const active = printers.find((p) => p.id === value) ?? printers[0];

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
          <span>{label}</span>
          {printersSource === 'system' ? (
            <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded-full">
              <CheckCircle2 className="w-2.5 h-2.5" /> {localPrinters.length} Detected
            </span>
          ) : (
            <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold bg-slate-100 text-slate-500 border border-slate-200 px-1.5 py-0.5 rounded-full">
              <WifiOff className="w-2.5 h-2.5" /> Presets
            </span>
          )}
        </label>

        <button
          type="button"
          onClick={() => refreshPrinters(true)}
          disabled={printersScanning}
          title="Re-scan local connected printers"
          className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${printersScanning ? 'animate-spin' : ''}`} />
          <span>{printersScanning ? 'Scanning…' : 'Detect'}</span>
        </button>
      </div>

      <select
        value={active?.id ?? value}
        onChange={(e) => {
          const found = printers.find((p) => p.id === e.target.value);
          if (found) onChange(found.id, found);
        }}
        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
      >
        {localPrinters.length > 0 && (
          <optgroup label={`Installed Local Printers (${localPrinters.length})`}>
            {localPrinters.map((p) => (
              <option key={p.id} value={p.id}>
                {p.isDefault ? '★ ' : ''}
                {p.name}
                {p.status === 'offline' ? ' (Offline)' : ''}
              </option>
            ))}
          </optgroup>
        )}
        {presetPrinters.length > 0 && (
          <optgroup label="Standard Printer Profiles / Presets">
            {presetPrinters.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.type.toUpperCase()})
              </option>
            ))}
          </optgroup>
        )}
      </select>

      {showDescription && active && (
        <div className="flex items-start gap-1.5 text-[10.5px] text-slate-500">
          <Printer className="w-3 h-3 shrink-0 mt-0.5 text-slate-400" />
          <span className="min-w-0 leading-snug">
            <span
              className={`font-semibold mr-1 ${
                active.status === 'offline'
                  ? 'text-rose-600'
                  : active.status === 'busy'
                  ? 'text-amber-600'
                  : 'text-emerald-600'
              }`}
            >
              ● {active.status === 'offline' ? 'Offline' : active.status === 'busy' ? 'Busy' : 'Ready'}
            </span>
            {active.isDefault && <span className="font-semibold text-blue-600 mr-1">Default •</span>}
            {active.description}
          </span>
        </div>
      )}
    </div>
  );
};
