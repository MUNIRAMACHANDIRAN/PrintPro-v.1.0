export type PermissionKey =
  | 'pvc_studio'
  | 'document_studio'
  | 'neet_studio'
  | 'file_converter'
  | 'magic_eraser'
  | 'export_files'
  | 'printer_settings'
  | 'admin_dashboard'
  | 'manage_users'
  | 'manage_roles'
  | 'view_audit';

export interface PermissionDef {
  key: PermissionKey;
  label: string;
  description: string;
  category: 'Studio' | 'Output' | 'Administration';
}

export interface Role {
  id: string;
  name: string;
  description: string;
  color: string;
  permissions: PermissionKey[];
  isSystem?: boolean;
  createdAt: string;
}

export type ServiceType =
  | 'pvc_studio'
  | 'passport_studio'
  | 'neet_studio'
  | 'document_studio'
  | 'file_converter'
  | 'magic_eraser'
  | 'export_files';

export interface User {
  id: string;
  fullName: string;
  username: string;
  email: string;
  department: string;
  roleId: string;
  status: 'active' | 'suspended';
  passwordHash: string;
  salt: string;
  lastLoginAt?: string;
  createdAt: string;
  /** null or undefined = unlimited access; number = max allowed uses (Demo / Limited User) */
  accessLimit: number | null;
  accessUsed: number;
  /** Enabled service types for this user (selected before creation & editable by Admin) */
  allowedServices: ServiceType[];
  isDemoUser?: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  username: string;
  action: string;
  module: 'Auth' | 'Admin' | 'PVC Studio' | 'Passport Studio' | 'Document Studio' | 'Magic Eraser' | 'Export' | 'System';
  details: string;
  severity: 'info' | 'warning' | 'security';
}

export interface PrintJobLog {
  id: string;
  timestamp: string;
  userId: string;
  username: string;
  jobName: string;
  studio: 'PVC Studio' | 'Passport Studio' | 'Document Studio' | 'Magic Eraser';
  paperSize: string;
  printerName: string;
  format: ExportFormat | 'PRINT';
  colorMode: ColorMode;
  dpi: number;
  copies: number;
}

export interface SystemSettings {
  companyName: string;
  defaultPaperSize: PaperSizeKey;
  defaultDpi: number;
  defaultPrinterId: string;
  defaultQuality: PrintQuality;
  defaultColorMode: ColorMode;
  defaultPaperType: PaperType;
  requireWatermarkOnExport: boolean;
  watermarkText: string;
  sessionTimeoutMinutes: number;
}

export type PaperSizeKey =
  | 'a4'
  | 'legal'
  | 'letter'
  | '4x6'
  | 'id_card'
  | 'passport_intl'
  | 'passport_us'
  | 'a5'
  | 'custom';

export interface PaperSizeDef {
  key: PaperSizeKey;
  label: string;
  shortLabel: string;
  widthMm: number;
  heightMm: number;
  description: string;
}

export type UnitType = 'mm' | 'cm' | 'in' | 'px';
export type Orientation = 'portrait' | 'landscape';
export type FitMode = 'auto_resize' | 'fit' | 'stretch' | 'fill';
export type ColorMode = 'color' | 'grayscale' | 'bw';
export type PrintQuality = 'draft' | 'standard' | 'high' | 'ultra';
export type PaperType =
  | 'pvc_glossy'
  | 'pvc_matte'
  | 'pvc_inkjet'
  | 'photo_glossy'
  | 'photo_matte'
  | 'plain_a4'
  | 'cardstock_300'
  | 'legal_bond';
export type DuplexMode = 'single_front' | 'single_back' | 'duplex_long' | 'duplex_short' | 'side_by_side';
export type ExportFormat = 'pdf' | 'docx' | 'jpg' | 'png' | 'tiff';
export type PvcLayoutMode = 'auto_fit_a4' | 'single_card' | 'side_by_side' | 'duplex_a4';

export interface PrinterProfile {
  id: string;
  name: string;
  vendor: string;
  type: 'pvc' | 'inkjet' | 'laser' | 'virtual';
  maxDpi: number;
  supportsDuplex: boolean;
  status: 'online' | 'idle' | 'busy' | 'offline';
  recommendedPaper: PaperType;
  description: string;
  isLocal?: boolean;
  isDefault?: boolean;
  driverName?: string;
  portName?: string;
  shared?: boolean;
}

export interface MarginSettings {
  top: number;
  right: number;
  bottom: number;
  left: number;
  linked: boolean;
}

export interface PvcCardItem {
  id: string;
  label: string;
  frontSrc: string | null;
  backSrc: string | null;
  copies: number;
  mobileNumber?: string;
}

export type ActiveTab = 'pvc' | 'passport' | 'neet' | 'documents' | 'converter' | 'eraser' | 'admin';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  message?: string;
}
