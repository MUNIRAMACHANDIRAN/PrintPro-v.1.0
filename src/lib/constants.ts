import {
  PaperSizeDef,
  PaperType,
  PermissionDef,
  PrintQuality,
  PrinterProfile,
  Role,
  SystemSettings,
} from '../types/app';

export const PAPER_SIZES: PaperSizeDef[] = [
  {
    key: 'a4',
    label: 'A4 Size (210 × 297 mm)',
    shortLabel: 'A4',
    widthMm: 210,
    heightMm: 297,
    description: 'Standard ISO document & PVC card sheet',
  },
  {
    key: 'legal',
    label: 'Legal Size (215.9 × 355.6 mm)',
    shortLabel: 'Legal',
    widthMm: 215.9,
    heightMm: 355.6,
    description: 'US Legal (8.5 × 14 in)',
  },
  {
    key: '4x6',
    label: '4×6 Photo Size (101.6 × 152.4 mm)',
    shortLabel: '4×6',
    widthMm: 101.6,
    heightMm: 152.4,
    description: 'Standard 4R photo / passport sheet',
  },
  {
    key: 'id_card',
    label: 'ID Card / CR80 (85.6 × 53.98 mm)',
    shortLabel: 'ID Card',
    widthMm: 85.6,
    heightMm: 53.98,
    description: 'ISO/IEC 7810 standard PVC card',
  },
  {
    key: 'passport_intl',
    label: 'Passport Size (35 × 45 mm)',
    shortLabel: 'Passport',
    widthMm: 35,
    heightMm: 45,
    description: 'India / UK / EU standard passport photo',
  },
  {
    key: 'passport_us',
    label: 'Passport US (50.8 × 50.8 mm)',
    shortLabel: 'US 2×2"',
    widthMm: 50.8,
    heightMm: 50.8,
    description: 'US 2 × 2 inch square passport photo',
  },
  {
    key: 'letter',
    label: 'US Letter (215.9 × 279.4 mm)',
    shortLabel: 'Letter',
    widthMm: 215.9,
    heightMm: 279.4,
    description: 'North American standard (8.5 × 11 in)',
  },
  {
    key: 'a5',
    label: 'A5 Size (148 × 210 mm)',
    shortLabel: 'A5',
    widthMm: 148,
    heightMm: 210,
    description: 'Half A4 booklet / flyer size',
  },
  {
    key: 'custom',
    label: 'Custom Size Settings',
    shortLabel: 'Custom',
    widthMm: 210,
    heightMm: 297,
    description: 'Specify custom width, height & units',
  },
];

export const PASSPORT_PHOTO_PRESETS = [
  { key: 'intl_35x45', label: 'India / UK / EU Passport (35 × 45 mm)', widthMm: 35, heightMm: 45 },
  { key: 'stamp_20x25', label: 'Stamp Size (20 × 25 mm)', widthMm: 20, heightMm: 25 },
  { key: 'us_51x51', label: 'US / OCI / Visa (2 × 2 in / 50.8 mm)', widthMm: 50.8, heightMm: 50.8 },
  { key: 'pan_25x35', label: 'PAN Card Photo (25 × 35 mm)', widthMm: 25, heightMm: 35 },
  { key: 'custom', label: 'Custom Photo Size', widthMm: 35, heightMm: 45 },
];

export const CR80_WIDTH_MM = 85.6;
export const CR80_HEIGHT_MM = 53.98;
export const CR80_RADIUS_MM = 3.18;

export const PAPER_TYPES: { key: PaperType; label: string; gsm: string }[] = [
  { key: 'pvc_glossy', label: 'PVC Card — Glossy White', gsm: '760μm / 30mil' },
  { key: 'pvc_matte', label: 'PVC Card — Matte Finish', gsm: '760μm / 30mil' },
  { key: 'pvc_inkjet', label: 'Inkjet Printable PVC Sheet', gsm: 'A4 Tray' },
  { key: 'photo_glossy', label: 'Glossy Photo Paper', gsm: '260 gsm' },
  { key: 'photo_matte', label: 'Matte Photo Paper', gsm: '230 gsm' },
  { key: 'plain_a4', label: 'Plain A4 Paper', gsm: '80 gsm' },
  { key: 'cardstock_300', label: 'Heavy Cardstock', gsm: '300 gsm' },
  { key: 'legal_bond', label: 'Legal Bond Paper', gsm: '100 gsm' },
];

export const PRINT_QUALITIES: { key: PrintQuality; label: string; dpiHint: number; speed: string }[] = [
  { key: 'draft', label: 'Draft (Fast)', dpiHint: 150, speed: 'High Speed' },
  { key: 'standard', label: 'Standard (Normal)', dpiHint: 300, speed: 'Balanced' },
  { key: 'high', label: 'High (Photo)', dpiHint: 600, speed: 'Sharp Detail' },
  { key: 'ultra', label: 'Ultra Photo (Best)', dpiHint: 1200, speed: 'Max Fidelity' },
];

export const DPI_PRESETS = [150, 300, 600, 1200];

export const PRINTER_PROFILES: PrinterProfile[] = [
  {
    id: 'evolis_primacy_2',
    name: 'Evolis Primacy 2 Duplex',
    vendor: 'Evolis',
    type: 'pvc',
    maxDpi: 600,
    supportsDuplex: true,
    status: 'online',
    recommendedPaper: 'pvc_glossy',
    description: 'Dedicated thermal edge-to-edge PVC ID card printer',
  },
  {
    id: 'zebra_zc300',
    name: 'Zebra ZC300 Card Printer',
    vendor: 'Zebra',
    type: 'pvc',
    maxDpi: 300,
    supportsDuplex: true,
    status: 'online',
    recommendedPaper: 'pvc_matte',
    description: 'Dual-sided corporate PVC badge printer',
  },
  {
    id: 'fargo_dtc1250e',
    name: 'HID Fargo DTC1250e',
    vendor: 'HID Global',
    type: 'pvc',
    maxDpi: 300,
    supportsDuplex: true,
    status: 'idle',
    recommendedPaper: 'pvc_glossy',
    description: 'High-volume direct-to-card printer',
  },
  {
    id: 'epson_l8050_pvc',
    name: 'Epson L8050 (A4 & PVC Tray)',
    vendor: 'Epson',
    type: 'inkjet',
    maxDpi: 1200,
    supportsDuplex: false,
    status: 'online',
    recommendedPaper: 'pvc_inkjet',
    description: '6-color photo & printable PVC card tray',
  },
  {
    id: 'canon_g3020',
    name: 'Canon PIXMA G-Series Photo',
    vendor: 'Canon',
    type: 'inkjet',
    maxDpi: 1200,
    supportsDuplex: false,
    status: 'online',
    recommendedPaper: 'photo_glossy',
    description: 'A4 / 4×6 / Legal borderless photo printing',
  },
  {
    id: 'hp_laserjet_m404',
    name: 'HP LaserJet Pro Duplex',
    vendor: 'HP',
    type: 'laser',
    maxDpi: 600,
    supportsDuplex: true,
    status: 'online',
    recommendedPaper: 'plain_a4',
    description: 'Fast office A4 & Legal duplex laser printer',
  },
  {
    id: 'system_default',
    name: 'Browser / OS System Printer',
    vendor: 'System',
    type: 'virtual',
    maxDpi: 1200,
    supportsDuplex: true,
    status: 'online',
    recommendedPaper: 'plain_a4',
    description: 'Routes directly to your connected OS print dialog',
  },
];

export const BACKGROUND_SWATCHES = [
  { label: 'Pure White', value: '#FFFFFF' },
  { label: 'Passport Blue', value: '#1D63B8' },
  { label: 'Sky Blue', value: '#5CA9E6' },
  { label: 'Studio Gray', value: '#E5E7EB' },
  { label: 'Soft Cream', value: '#FEF9E7' },
  { label: 'Passport Red', value: '#C81E1E' },
  { label: 'Dark Slate', value: '#1E293B' },
  { label: 'Transparent', value: 'transparent' },
];

export const ALL_PERMISSIONS: PermissionDef[] = [
  {
    key: 'pvc_studio',
    label: 'PVC Card Studio',
    description: 'Access PVC card printing, A4 auto-fit, duplex alignment & card presets',
    category: 'Studio',
  },
  {
    key: 'document_studio',
    label: 'Document Studio',
    description: 'Upload documents/PDFs, auto-crop, resize, background color & print',
    category: 'Studio',
  },
  {
    key: 'neet_studio',
    label: 'NEET Image Generator',
    description: '80% Face Coverage photo, signature & thumb impression generator',
    category: 'Studio',
  },
  {
    key: 'file_converter',
    label: 'File Converter & PDF Merger',
    description: 'Merge multiple files into PDF/Word or convert formats with target size',
    category: 'Studio',
  },
  {
    key: 'magic_eraser',
    label: 'Magic Eraser',
    description: 'Use object-click auto eraser, background removal & restoration brushes',
    category: 'Studio',
  },
  {
    key: 'export_files',
    label: 'Export Files',
    description: 'Export designs as PDF, Word (.docx), JPG, PNG, and TIFF',
    category: 'Output',
  },
  {
    key: 'printer_settings',
    label: 'Printer & Margin Settings',
    description: 'Customize printer profiles, margins, quality, paper type & custom DPI',
    category: 'Output',
  },
  {
    key: 'admin_dashboard',
    label: 'Admin Dashboard',
    description: 'View Control Center metrics, printer status & system overview',
    category: 'Administration',
  },
  {
    key: 'manage_users',
    label: 'Manage Users',
    description: 'Create, update, suspend, reset passwords & delete authorized users',
    category: 'Administration',
  },
  {
    key: 'manage_roles',
    label: 'Manage Roles & Access',
    description: 'Create, modify, delete roles and configure granular access matrix',
    category: 'Administration',
  },
  {
    key: 'view_audit',
    label: 'View Audit Logs',
    description: 'Inspect security events, login activity, and print job history',
    category: 'Administration',
  },
];

export const DEFAULT_ROLES: Role[] = [
  {
    id: 'role_super_admin',
    name: 'Super Admin',
    description: 'Full unrestricted access to Control Center, RBAC, users, and all print studios.',
    color: '#2563EB',
    permissions: ALL_PERMISSIONS.map((p) => p.key),
    isSystem: true,
    createdAt: '2026-01-01T09:00:00.000Z',
  },
  {
    id: 'role_operator',
    name: 'Print Operator',
    description: 'Full access to PVC Card Studio, Document Studio, Magic Eraser, and exports.',
    color: '#059669',
    permissions: [
      'pvc_studio',
      'document_studio',
      'magic_eraser',
      'export_files',
      'printer_settings',
    ],
    isSystem: false,
    createdAt: '2026-01-05T10:30:00.000Z',
  },
  {
    id: 'role_viewer',
    name: 'Staff Viewer',
    description: 'Basic document preview and PVC card viewing without export or admin privileges.',
    color: '#64748B',
    permissions: ['pvc_studio', 'document_studio'],
    isSystem: false,
    createdAt: '2026-01-10T11:00:00.000Z',
  },
];

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  companyName: 'PrintFlow Pro Studio',
  defaultPaperSize: 'a4',
  defaultDpi: 300,
  defaultPrinterId: 'evolis_primacy_2',
  defaultQuality: 'high',
  defaultColorMode: 'color',
  defaultPaperType: 'pvc_glossy',
  requireWatermarkOnExport: false,
  watermarkText: 'AUTHORIZED PRINT COPY',
  sessionTimeoutMinutes: 5,
};

export function mmToPx(mm: number, dpi: number): number {
  return Math.round((mm / 25.4) * dpi);
}

export function pxToMm(px: number, dpi: number): number {
  return (px / dpi) * 25.4;
}

export function unitToMm(value: number, unit: 'mm' | 'cm' | 'in' | 'px', dpi: number): number {
  switch (unit) {
    case 'mm':
      return value;
    case 'cm':
      return value * 10;
    case 'in':
      return value * 25.4;
    case 'px':
      return (value / dpi) * 25.4;
  }
}

export function mmToUnit(mm: number, unit: 'mm' | 'cm' | 'in' | 'px', dpi: number): number {
  switch (unit) {
    case 'mm':
      return Number(mm.toFixed(2));
    case 'cm':
      return Number((mm / 10).toFixed(2));
    case 'in':
      return Number((mm / 25.4).toFixed(3));
    case 'px':
      return Math.round((mm / 25.4) * dpi);
  }
}
