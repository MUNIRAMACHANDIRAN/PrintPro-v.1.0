import {
  AuditLogEntry,
  PrintJobLog,
  Role,
  SystemSettings,
  User,
} from '../types/app';
import { DEFAULT_ROLES, DEFAULT_SYSTEM_SETTINGS } from './constants';
import { generateId, generateSalt, hashPassword } from './crypto';

const KEYS = {
  USERS: 'printflow_users_v1',
  ROLES: 'printflow_roles_v1',
  AUDIT: 'printflow_audit_v1',
  JOBS: 'printflow_jobs_v1',
  SETTINGS: 'printflow_settings_v1',
  SESSION: 'printflow_session_v1',
  INIT: 'printflow_initialized_v1',
};

export interface StoredSession {
  userId: string;
  token: string;
  createdAt: string;
  expiresAt: string;
  rememberMe: boolean;
}

export async function ensureSeededData(): Promise<void> {
  if (localStorage.getItem(KEYS.INIT) === 'true' && localStorage.getItem(KEYS.USERS)) {
    return;
  }

  const adminSalt = generateSalt();
  const opSalt = generateSalt();
  const viewerSalt = generateSalt();
  const demoSalt = generateSalt();

  const [adminHash, opHash, viewerHash, demoHash] = await Promise.all([
    hashPassword('Admin@123', adminSalt),
    hashPassword('Operator@123', opSalt),
    hashPassword('Viewer@123', viewerSalt),
    hashPassword('Demo@123', demoSalt),
  ]);

  const seedUsers: User[] = [
    {
      id: 'user_admin',
      fullName: 'Arjun Menon',
      username: 'admin',
      email: 'admin@printstudio.local',
      department: 'IT & Administration',
      roleId: 'role_super_admin',
      status: 'active',
      passwordHash: adminHash,
      salt: adminSalt,
      lastLoginAt: new Date(Date.now() - 3600 * 1000 * 4).toISOString(),
      createdAt: '2026-01-01T09:00:00.000Z',
      accessLimit: null,
      accessUsed: 0,
      allowedServices: [
        'pvc_studio',
        'passport_studio',
        'neet_studio',
        'document_studio',
        'file_converter',
        'magic_eraser',
        'export_files',
      ],
    },
    {
      id: 'user_operator',
      fullName: 'Priya Nair',
      username: 'operator',
      email: 'operator@printstudio.local',
      department: 'Card & Print Operations',
      roleId: 'role_operator',
      status: 'active',
      passwordHash: opHash,
      salt: opSalt,
      lastLoginAt: new Date(Date.now() - 3600 * 1000 * 9).toISOString(),
      createdAt: '2026-01-06T10:15:00.000Z',
      accessLimit: null,
      accessUsed: 0,
      allowedServices: ['pvc_studio', 'passport_studio', 'document_studio', 'magic_eraser', 'export_files'],
    },
    {
      id: 'user_viewer',
      fullName: 'Karthik Raj',
      username: 'viewer',
      email: 'viewer@printstudio.local',
      department: 'Front Desk',
      roleId: 'role_viewer',
      status: 'active',
      passwordHash: viewerHash,
      salt: viewerSalt,
      lastLoginAt: new Date(Date.now() - 3600 * 1000 * 26).toISOString(),
      createdAt: '2026-01-12T14:20:00.000Z',
      accessLimit: null,
      accessUsed: 0,
      allowedServices: ['pvc_studio', 'document_studio'],
    },
    {
      id: 'user_demo',
      fullName: 'Demo Trial User',
      username: 'demo',
      email: 'demo@printstudio.local',
      department: 'Demo Access (5 Uses)',
      roleId: 'role_operator',
      status: 'active',
      passwordHash: demoHash,
      salt: demoSalt,
      lastLoginAt: undefined,
      createdAt: '2026-01-15T10:00:00.000Z',
      accessLimit: 5,
      accessUsed: 0,
      allowedServices: ['pvc_studio', 'passport_studio', 'document_studio', 'magic_eraser', 'export_files'],
      isDemoUser: true,
    },
  ];

  const seedAudit: AuditLogEntry[] = [
    {
      id: generateId('aud'),
      timestamp: new Date(Date.now() - 3600 * 1000 * 2).toISOString(),
      userId: 'user_admin',
      username: 'admin',
      action: 'System Initialized',
      module: 'System',
      details: 'Default authorized roles and security policy initialized.',
      severity: 'info',
    },
    {
      id: generateId('aud'),
      timestamp: new Date(Date.now() - 3600 * 1000 * 1.5).toISOString(),
      userId: 'user_operator',
      username: 'operator',
      action: 'PVC Batch Exported',
      module: 'PVC Studio',
      details: 'Auto-fit 8 CR80 cards onto A4 sheet (300 DPI PDF).',
      severity: 'info',
    },
    {
      id: generateId('aud'),
      timestamp: new Date(Date.now() - 3600 * 1000 * 0.8).toISOString(),
      userId: 'user_admin',
      username: 'admin',
      action: 'Role Matrix Updated',
      module: 'Admin',
      details: 'Verified Print Operator access to Magic Eraser and Export modules.',
      severity: 'security',
    },
  ];

  const seedJobs: PrintJobLog[] = [
    {
      id: generateId('job'),
      timestamp: new Date(Date.now() - 3600 * 1000 * 1.2).toISOString(),
      userId: 'user_operator',
      username: 'operator',
      jobName: 'Staff_ID_Batch_A4_AutoFit',
      studio: 'PVC Studio',
      paperSize: 'A4 (210×297 mm)',
      printerName: 'Evolis Primacy 2 Duplex',
      format: 'pdf',
      colorMode: 'color',
      dpi: 300,
      copies: 1,
    },
    {
      id: generateId('job'),
      timestamp: new Date(Date.now() - 3600 * 1000 * 3.5).toISOString(),
      userId: 'user_operator',
      username: 'operator',
      jobName: 'Passport_Photo_Sheet_4x6',
      studio: 'Document Studio',
      paperSize: '4×6 Photo',
      printerName: 'Canon PIXMA G-Series Photo',
      format: 'jpg',
      colorMode: 'color',
      dpi: 600,
      copies: 2,
    },
    {
      id: generateId('job'),
      timestamp: new Date(Date.now() - 3600 * 1000 * 5).toISOString(),
      userId: 'user_admin',
      username: 'admin',
      jobName: 'Agreement_Scan_Cropped_A4',
      studio: 'Document Studio',
      paperSize: 'A4 (210×297 mm)',
      printerName: 'HP LaserJet Pro Duplex',
      format: 'PRINT',
      colorMode: 'grayscale',
      dpi: 300,
      copies: 1,
    },
  ];

  localStorage.setItem(KEYS.ROLES, JSON.stringify(DEFAULT_ROLES));
  localStorage.setItem(KEYS.USERS, JSON.stringify(seedUsers));
  localStorage.setItem(KEYS.AUDIT, JSON.stringify(seedAudit));
  localStorage.setItem(KEYS.JOBS, JSON.stringify(seedJobs));
  localStorage.setItem(KEYS.SETTINGS, JSON.stringify(DEFAULT_SYSTEM_SETTINGS));
  localStorage.setItem(KEYS.INIT, 'true');
}

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadUsers(): User[] {
  const raw = readJSON<User[]>(KEYS.USERS, []);
  return raw.map((u) => ({
    ...u,
    accessLimit: u.accessLimit === undefined ? null : u.accessLimit,
    accessUsed: typeof u.accessUsed === 'number' ? u.accessUsed : 0,
    allowedServices: Array.isArray(u.allowedServices)
      ? u.allowedServices
      : ['pvc_studio', 'passport_studio', 'document_studio', 'magic_eraser', 'export_files'],
  }));
}

export function saveUsers(users: User[]): void {
  localStorage.setItem(KEYS.USERS, JSON.stringify(users));
}

export function loadRoles(): Role[] {
  return readJSON<Role[]>(KEYS.ROLES, DEFAULT_ROLES);
}

export function saveRoles(roles: Role[]): void {
  localStorage.setItem(KEYS.ROLES, JSON.stringify(roles));
}

export function loadAuditLogs(): AuditLogEntry[] {
  return readJSON<AuditLogEntry[]>(KEYS.AUDIT, []);
}

export function saveAuditLogs(logs: AuditLogEntry[]): void {
  localStorage.setItem(KEYS.AUDIT, JSON.stringify(logs.slice(0, 250)));
}

export function loadPrintJobs(): PrintJobLog[] {
  return readJSON<PrintJobLog[]>(KEYS.JOBS, []);
}

export function savePrintJobs(jobs: PrintJobLog[]): void {
  localStorage.setItem(KEYS.JOBS, JSON.stringify(jobs.slice(0, 250)));
}

export function loadSettings(): SystemSettings {
  return { ...DEFAULT_SYSTEM_SETTINGS, ...readJSON<Partial<SystemSettings>>(KEYS.SETTINGS, {}) };
}

export function saveSettings(settings: SystemSettings): void {
  localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
}

export function loadSession(): StoredSession | null {
  const fromLocal = readJSON<StoredSession | null>(KEYS.SESSION, null);
  const fromSession = (() => {
    try {
      const raw = sessionStorage.getItem(KEYS.SESSION);
      return raw ? (JSON.parse(raw) as StoredSession) : null;
    } catch {
      return null;
    }
  })();
  const session = fromLocal ?? fromSession;
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    clearSession();
    return null;
  }
  return session;
}

export function saveSession(session: StoredSession): void {
  if (session.rememberMe) {
    localStorage.setItem(KEYS.SESSION, JSON.stringify(session));
    sessionStorage.removeItem(KEYS.SESSION);
  } else {
    sessionStorage.setItem(KEYS.SESSION, JSON.stringify(session));
    localStorage.removeItem(KEYS.SESSION);
  }
}

export function clearSession(): void {
  localStorage.removeItem(KEYS.SESSION);
  sessionStorage.removeItem(KEYS.SESSION);
}

export async function resetAllData(): Promise<void> {
  Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
  sessionStorage.removeItem(KEYS.SESSION);
  await ensureSeededData();
}
