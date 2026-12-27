import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  ActiveTab,
  AuditLogEntry,
  PermissionKey,
  PrinterProfile,
  PrintJobLog,
  Role,
  ServiceType,
  SystemSettings,
  ToastMessage,
  User,
} from '../types/app';
import {
  clearSession,
  ensureSeededData,
  loadAuditLogs,
  loadPrintJobs,
  loadRoles,
  loadSession,
  loadSettings,
  loadUsers,
  resetAllData,
  saveAuditLogs,
  savePrintJobs,
  saveRoles,
  saveSession,
  saveSettings,
  saveUsers,
} from '../lib/storage';
import { generateId, generateSalt, hashPassword } from '../lib/crypto';
import { DEFAULT_SYSTEM_SETTINGS, PRINTER_PROFILES } from '../lib/constants';

export interface CrossStudioTransfer {
  src: string;
  target: 'documents' | 'passport' | 'pvc_front' | 'pvc_back' | 'eraser';
  label?: string;
  returnTo?: ActiveTab;
}

interface AppContextValue {
  ready: boolean;
  currentUser: User | null;
  currentRole: Role | null;
  users: User[];
  roles: Role[];
  auditLogs: AuditLogEntry[];
  printJobs: PrintJobLog[];
  settings: SystemSettings;
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  hasPermission: (perm: PermissionKey) => boolean;
  hasServiceAccess: (service: ServiceType) => boolean;
  isLimitReached: boolean;
  remainingUses: number | null;
  consumeAccessUse: (reason?: string) => boolean;
  extendUserLimit: (userId: string, newLimit: number | null, resetUsed?: boolean) => { ok: boolean; error?: string };
  login: (identifier: string, password: string, rememberMe: boolean) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  sessionWarningSeconds: number | null;
  continueSession: () => void;
  createUser: (data: {
    fullName: string;
    username: string;
    email: string;
    department: string;
    roleId: string;
    password: string;
    status: 'active' | 'suspended';
    accessLimit: number | null;
    allowedServices: ServiceType[];
    isDemoUser?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateUser: (
    userId: string,
    patch: Partial<
      Pick<
        User,
        'fullName' | 'username' | 'email' | 'department' | 'roleId' | 'status' | 'accessLimit' | 'accessUsed' | 'allowedServices' | 'isDemoUser'
      >
    > & {
      newPassword?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteUser: (userId: string) => { ok: boolean; error?: string };
  createRole: (data: { name: string; description: string; color: string; permissions: PermissionKey[] }) => {
    ok: boolean;
    error?: string;
  };
  updateRole: (
    roleId: string,
    patch: Partial<Pick<Role, 'name' | 'description' | 'color' | 'permissions'>>
  ) => { ok: boolean; error?: string };
  deleteRole: (roleId: string) => { ok: boolean; error?: string };
  updateSettings: (patch: Partial<SystemSettings>) => void;
  logAudit: (
    action: string,
    module: AuditLogEntry['module'],
    details: string,
    severity?: AuditLogEntry['severity']
  ) => void;
  logPrintJob: (job: Omit<PrintJobLog, 'id' | 'timestamp' | 'userId' | 'username'>) => void;
  resetDemoData: () => Promise<void>;
  toasts: ToastMessage[];
  pushToast: (type: ToastMessage['type'], title: string, message?: string) => void;
  dismissToast: (id: string) => void;
  transfer: CrossStudioTransfer | null;
  sendToStudio: (payload: CrossStudioTransfer) => void;
  consumeTransfer: () => void;
  printers: PrinterProfile[];
  printersSource: 'system' | 'fallback';
  printersScanning: boolean;
  defaultLocalPrinterId: string | null;
  refreshPrinters: (notify?: boolean) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [printJobs, setPrintJobs] = useState<PrintJobLog[]>([]);
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SYSTEM_SETTINGS);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('pvc');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [transfer, setTransfer] = useState<CrossStudioTransfer | null>(null);
  const [printers, setPrinters] = useState<PrinterProfile[]>(PRINTER_PROFILES);
  const [printersSource, setPrintersSource] = useState<'system' | 'fallback'>('fallback');
  const [printersScanning, setPrintersScanning] = useState(false);
  const [defaultLocalPrinterId, setDefaultLocalPrinterId] = useState<string | null>(null);
  const [sessionWarningSeconds, setSessionWarningSeconds] = useState<number | null>(null);
  const [sessionRevision, setSessionRevision] = useState<number>(0);

  const pushToast = useCallback((type: ToastMessage['type'], title: string, message?: string) => {
    const id = generateId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshPrinters = useCallback(
    async (notify = false) => {
      setPrintersScanning(true);
      try {
        const res = await fetch('/api/printers/refresh', { cache: 'no-store' });
        if (!res.ok) throw new Error('Printer API unavailable');
        const data = (await res.json()) as {
          ok: boolean;
          printers?: PrinterProfile[];
        };
        if (data.ok && Array.isArray(data.printers) && data.printers.length > 0) {
          // Put real detected local printers FIRST, followed by specialty preset profiles
          const combined: PrinterProfile[] = [...data.printers, ...PRINTER_PROFILES];
          setPrinters(combined);
          setPrintersSource('system');
          const def = data.printers.find((p) => p.isDefault) ?? data.printers[0];
          setDefaultLocalPrinterId(def.id);
          if (notify) {
            pushToast(
              'success',
              `Detected ${data.printers.length} Local Printer(s)`,
              `Default: ${def.name}`
            );
          }
          return;
        }
        setPrinters(PRINTER_PROFILES);
        setPrintersSource('fallback');
        if (notify) {
          pushToast('info', 'No local printers returned', 'Showing standard printer presets.');
        }
      } catch {
        setPrinters(PRINTER_PROFILES);
        setPrintersSource('fallback');
        if (notify) {
          pushToast(
            'warning',
            'Auto-detect unavailable',
            'Run with npm run dev to query installed OS printers.'
          );
        }
      } finally {
        setPrintersScanning(false);
      }
    },
    [pushToast]
  );

  // Automatically detect installed local Windows/OS printers on app startup
  useEffect(() => {
    refreshPrinters(false);
  }, [refreshPrinters]);

  useEffect(() => {
    (async () => {
      await ensureSeededData();
      const loadedUsers = loadUsers();
      const loadedRoles = loadRoles();
      const loadedAudit = loadAuditLogs();
      const loadedJobs = loadPrintJobs();
      const loadedSettings = loadSettings();
      const session = loadSession();

      setUsers(loadedUsers);
      setRoles(loadedRoles);
      setAuditLogs(loadedAudit);
      setPrintJobs(loadedJobs);
      setSettings(loadedSettings);

      if (session) {
        const user = loadedUsers.find((u) => u.id === session.userId && u.status === 'active');
        if (user) {
          setCurrentUserId(user.id);
          const role = loadedRoles.find((r) => r.id === user.roleId);
          if (role?.permissions.includes('admin_dashboard')) setActiveTab('admin');
          else if (role?.permissions.includes('pvc_studio')) setActiveTab('pvc');
          else if (role?.permissions.includes('document_studio')) setActiveTab('documents');
          else if (role?.permissions.includes('magic_eraser')) setActiveTab('eraser');
        } else {
          clearSession();
        }
      }
      setReady(true);
    })();
  }, []);

  const currentUser = users.find((u) => u.id === currentUserId) ?? null;
  const currentRole = currentUser ? roles.find((r) => r.id === currentUser.roleId) ?? null : null;

  const isLimitReached = Boolean(
    currentUser &&
      currentUser.accessLimit !== null &&
      currentUser.accessUsed >= currentUser.accessLimit
  );
  const remainingUses =
    currentUser && currentUser.accessLimit !== null
      ? Math.max(0, currentUser.accessLimit - currentUser.accessUsed)
      : null;

  const hasPermission = useCallback(
    (perm: PermissionKey): boolean => {
      if (!currentRole || !currentUser) return false;
      if (!currentRole.permissions.includes(perm)) return false;
      // If user has reached their demo/limited access quota, block all studio/export permissions
      if (isLimitReached && perm !== 'admin_dashboard') return false;
      // Enforce per-user enabled service types
      if (
        (perm === 'pvc_studio' ||
          perm === 'document_studio' ||
          perm === 'magic_eraser' ||
          perm === 'export_files') &&
        !currentUser.allowedServices.includes(perm as ServiceType)
      ) {
        return false;
      }
      return true;
    },
    [currentRole, currentUser, isLimitReached]
  );

  const hasServiceAccess = useCallback(
    (service: ServiceType): boolean => {
      if (!currentRole || !currentUser || isLimitReached) return false;
      // Admin users always have access to NEET Image Generator & File Converter
      if (
        currentRole.permissions.includes('admin_dashboard') &&
        (service === 'neet_studio' || service === 'file_converter')
      ) {
        return true;
      }
      // For NEET & File Converter: disabled by default for non-admin; enabled if granted via Role RBAC Matrix OR per-user allowedServices
      if (service === 'neet_studio' || service === 'file_converter') {
        return (
          currentRole.permissions.includes(service as PermissionKey) ||
          currentUser.allowedServices.includes(service)
        );
      }
      if (!currentUser.allowedServices.includes(service)) return false;
      if (service === 'passport_studio') {
        return currentRole.permissions.includes('document_studio') || currentRole.permissions.includes('pvc_studio');
      }
      return currentRole.permissions.includes(service as PermissionKey);
    },
    [currentRole, currentUser, isLimitReached]
  );

  const appendAudit = useCallback(
    (
      action: string,
      module: AuditLogEntry['module'],
      details: string,
      severity: AuditLogEntry['severity'] = 'info',
      actorOverride?: { id: string; username: string }
    ) => {
      const entry: AuditLogEntry = {
        id: generateId('aud'),
        timestamp: new Date().toISOString(),
        userId: actorOverride?.id ?? currentUser?.id ?? 'anonymous',
        username: actorOverride?.username ?? currentUser?.username ?? 'system',
        action,
        module,
        details,
        severity,
      };
      setAuditLogs((prev) => {
        const next = [entry, ...prev].slice(0, 250);
        saveAuditLogs(next);
        return next;
      });
    },
    [currentUser]
  );

  const consumeAccessUse = useCallback(
    (reason = 'Print / Export Action'): boolean => {
      if (!currentUser) return false;
      if (currentUser.accessLimit === null) return true;
      if (currentUser.accessUsed >= currentUser.accessLimit) {
        pushToast(
          'error',
          'Access Limit Reached',
          'Your demo/limited access quota has ended. Ask Admin to extend your limit.'
        );
        return false;
      }
      const nextUsed = currentUser.accessUsed + 1;
      const updated = users.map((u) =>
        u.id === currentUser.id ? { ...u, accessUsed: nextUsed } : u
      );
      setUsers(updated);
      saveUsers(updated);
      const left = Math.max(0, currentUser.accessLimit - nextUsed);
      appendAudit(
        'Demo Quota Used',
        'Auth',
        `${currentUser.username} used 1 access (${nextUsed}/${currentUser.accessLimit}) for ${reason}.`,
        left === 0 ? 'warning' : 'info'
      );
      if (left === 0) {
        pushToast('warning', 'Final Use Consumed', 'Access limit reached. Contact Admin to extend.');
      } else if (left <= 2) {
        pushToast('info', `${left} access use(s) remaining`, `${nextUsed} / ${currentUser.accessLimit} used.`);
      }
      return true;
    },
    [currentUser, users, appendAudit, pushToast]
  );

  const extendUserLimit = useCallback(
    (userId: string, newLimit: number | null, resetUsed = false) => {
      if (!hasPermission('manage_users')) {
        return { ok: false, error: 'Insufficient permission to extend user limits.' };
      }
      const target = users.find((u) => u.id === userId);
      if (!target) return { ok: false, error: 'User not found.' };
      const updated: User = {
        ...target,
        accessLimit: newLimit,
        accessUsed: resetUsed ? 0 : target.accessUsed,
      };
      const next = users.map((u) => (u.id === userId ? updated : u));
      setUsers(next);
      saveUsers(next);
      appendAudit(
        'Access Limit Extended',
        'Admin',
        `Updated limit for "${target.username}" to ${newLimit === null ? 'Unlimited' : `${newLimit} uses`}${resetUsed ? ' (usage reset to 0)' : ''}.`,
        'security'
      );
      pushToast(
        'success',
        'User Access Extended',
        `${target.fullName}: ${newLimit === null ? 'Unlimited access' : `${newLimit} total uses`}.`
      );
      return { ok: true };
    },
    [hasPermission, users, appendAudit, pushToast]
  );

  const logPrintJob = useCallback(
    (job: Omit<PrintJobLog, 'id' | 'timestamp' | 'userId' | 'username'>) => {
      consumeAccessUse(`${job.studio} (${job.format})`);
      const entry: PrintJobLog = {
        ...job,
        id: generateId('job'),
        timestamp: new Date().toISOString(),
        userId: currentUser?.id ?? 'system',
        username: currentUser?.username ?? 'system',
      };
      setPrintJobs((prev) => {
        const next = [entry, ...prev].slice(0, 250);
        savePrintJobs(next);
        return next;
      });
    },
    [currentUser, consumeAccessUse]
  );

  const login = useCallback(
    async (
      identifier: string,
      password: string,
      rememberMe: boolean
    ): Promise<{ ok: boolean; error?: string }> => {
      const cleanId = identifier.trim().toLowerCase();
      const target = users.find(
        (u) => u.email.toLowerCase() === cleanId || u.username.toLowerCase() === cleanId
      );

      if (!target) {
        appendAudit(
          'Unauthorized Login Attempt',
          'Auth',
          `Unknown account tried to sign in: "${identifier.trim()}"`,
          'security',
          { id: 'unauth', username: identifier.trim() || 'unknown' }
        );
        return { ok: false, error: 'Access denied. Invalid credentials or unauthorized account.' };
      }

      if (target.status !== 'active') {
        appendAudit(
          'Blocked Suspended Account',
          'Auth',
          `Suspended user "${target.username}" attempted to sign in.`,
          'security',
          { id: target.id, username: target.username }
        );
        return {
          ok: false,
          error: 'Account suspended. Contact your system administrator.',
        };
      }

      const computedHash = await hashPassword(password, target.salt);
      if (computedHash !== target.passwordHash) {
        appendAudit(
          'Failed Password Attempt',
          'Auth',
          `Incorrect password for user "${target.username}".`,
          'warning',
          { id: target.id, username: target.username }
        );
        return { ok: false, error: 'Access denied. Incorrect password.' };
      }

      const now = new Date();
      const expires = new Date(now.getTime() + 5 * 60 * 1000);

      saveSession({
        userId: target.id,
        token: generateId('tok'),
        createdAt: now.toISOString(),
        expiresAt: expires.toISOString(),
        rememberMe,
      });

      const updatedUsers = users.map((u) =>
        u.id === target.id ? { ...u, lastLoginAt: now.toISOString() } : u
      );
      setUsers(updatedUsers);
      saveUsers(updatedUsers);
      setCurrentUserId(target.id);
      setSessionWarningSeconds(null);
      setSessionRevision((r) => r + 1);

      const role = roles.find((r) => r.id === target.roleId);
      if (role?.permissions.includes('admin_dashboard')) setActiveTab('admin');
      else if (role?.permissions.includes('pvc_studio')) setActiveTab('pvc');
      else if (role?.permissions.includes('document_studio')) setActiveTab('documents');
      else setActiveTab('eraser');

      appendAudit(
        'User Sign-In',
        'Auth',
        `${target.fullName} signed in as ${role?.name ?? 'User'}.`,
        'info',
        { id: target.id, username: target.username }
      );
      pushToast('success', `Welcome back, ${target.fullName}`, `Signed in with ${role?.name ?? 'Authorized'} access`);
      return { ok: true };
    },
    [users, roles, settings.sessionTimeoutMinutes, appendAudit, pushToast]
  );

  const logout = useCallback(() => {
    if (currentUser) {
      appendAudit('User Sign-Out', 'Auth', `${currentUser.fullName} ended session.`, 'info');
    }
    clearSession();
    setSessionWarningSeconds(null);
    setCurrentUserId(null);
    pushToast('info', 'Signed out securely');
  }, [currentUser, appendAudit, pushToast]);

  const continueSession = useCallback(() => {
    const session = loadSession();
    if (!currentUserId || !session) return;
    const now = new Date();
    const expires = new Date(now.getTime() + 5 * 60 * 1000);
    saveSession({
      ...session,
      expiresAt: expires.toISOString(),
    });
    setSessionWarningSeconds(null);
    setSessionRevision((r) => r + 1);
    pushToast('success', 'Session Extended', 'Active session extended for 5 more minutes.');
  }, [currentUserId, pushToast]);

  // Enforce 5-minute active session limit with 40-second warning countdown popup
  useEffect(() => {
    if (!currentUserId) {
      setSessionWarningSeconds(null);
      return;
    }

    const FIVE_MIN_MS = 5 * 60 * 1000;
    const WARN_MS = 40 * 1000;
    const session = loadSession();
    const rawRemaining = session
      ? new Date(session.expiresAt).getTime() - Date.now()
      : FIVE_MIN_MS;
    const timeoutMs = Math.max(0, Math.min(FIVE_MIN_MS, rawRemaining));
    const deadline = Date.now() + timeoutMs;

    const expireSession = () => {
      appendAudit(
        'Session Timeout',
        'Auth',
        'Active session reached 5-minute limit and was automatically signed out.',
        'info'
      );
      clearSession();
      setSessionWarningSeconds(null);
      setCurrentUserId(null);
      pushToast('warning', 'Session Expired', 'Active session ended after 5 minutes. Please sign in again.');
    };

    const tick = () => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        expireSession();
        return;
      }
      if (remaining <= WARN_MS) {
        setSessionWarningSeconds(Math.ceil(remaining / 1000));
      } else {
        setSessionWarningSeconds(null);
      }
    };

    tick();
    const interval = window.setInterval(tick, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [currentUserId, sessionRevision, appendAudit, pushToast]);

  const createUser: AppContextValue['createUser'] = async (data) => {
    if (!hasPermission('manage_users')) {
      return { ok: false, error: 'Insufficient permission to create users.' };
    }
    const emailClean = data.email.trim().toLowerCase();
    const userClean = data.username.trim().toLowerCase();
    if (!data.fullName.trim() || !emailClean || !userClean || data.password.length < 6) {
      return { ok: false, error: 'Fill all fields. Password must be at least 6 characters.' };
    }
    if (users.some((u) => u.email.toLowerCase() === emailClean || u.username.toLowerCase() === userClean)) {
      return { ok: false, error: 'Username or email already exists.' };
    }

    const salt = generateSalt();
    const passwordHash = await hashPassword(data.password, salt);
    const newUser: User = {
      id: generateId('usr'),
      fullName: data.fullName.trim(),
      username: userClean,
      email: emailClean,
      department: data.department.trim() || 'Operations',
      roleId: data.roleId,
      status: data.status,
      passwordHash,
      salt,
      createdAt: new Date().toISOString(),
      accessLimit: data.accessLimit,
      accessUsed: 0,
      allowedServices: data.allowedServices,
      isDemoUser: Boolean(data.isDemoUser || data.accessLimit !== null),
    };

    const next = [...users, newUser];
    setUsers(next);
    saveUsers(next);
    appendAudit('User Created', 'Admin', `Created authorized user "${newUser.username}" (${newUser.email}).`, 'info');
    pushToast('success', 'User created', `${newUser.fullName} can now sign in.`);
    return { ok: true };
  };

  const updateUser: AppContextValue['updateUser'] = async (userId, patch) => {
    if (!hasPermission('manage_users')) {
      return { ok: false, error: 'Insufficient permission to update users.' };
    }
    const target = users.find((u) => u.id === userId);
    if (!target) return { ok: false, error: 'User not found.' };

    if (patch.email && users.some((u) => u.id !== userId && u.email.toLowerCase() === patch.email!.toLowerCase())) {
      return { ok: false, error: 'Another user already uses that email.' };
    }
    if (
      patch.username &&
      users.some((u) => u.id !== userId && u.username.toLowerCase() === patch.username!.toLowerCase())
    ) {
      return { ok: false, error: 'Another user already uses that username.' };
    }

    let passwordHash = target.passwordHash;
    let salt = target.salt;
    if (patch.newPassword && patch.newPassword.trim().length > 0) {
      if (patch.newPassword.length < 6) {
        return { ok: false, error: 'New password must be at least 6 characters.' };
      }
      salt = generateSalt();
      passwordHash = await hashPassword(patch.newPassword, salt);
    }

    const updated: User = {
      ...target,
      fullName: patch.fullName?.trim() ?? target.fullName,
      username: patch.username?.trim().toLowerCase() ?? target.username,
      email: patch.email?.trim().toLowerCase() ?? target.email,
      department: patch.department?.trim() ?? target.department,
      roleId: patch.roleId ?? target.roleId,
      status: patch.status ?? target.status,
      accessLimit: patch.accessLimit !== undefined ? patch.accessLimit : target.accessLimit,
      accessUsed: patch.accessUsed !== undefined ? patch.accessUsed : target.accessUsed,
      allowedServices: patch.allowedServices ?? target.allowedServices,
      isDemoUser: patch.isDemoUser !== undefined ? patch.isDemoUser : target.isDemoUser,
      passwordHash,
      salt,
    };

    const next = users.map((u) => (u.id === userId ? updated : u));
    setUsers(next);
    saveUsers(next);
    appendAudit('User Updated', 'Admin', `Updated user profile/access for "${updated.username}".`, 'info');
    pushToast('success', 'User updated', `${updated.fullName} saved.`);
    return { ok: true };
  };

  const deleteUser: AppContextValue['deleteUser'] = (userId) => {
    if (!hasPermission('manage_users')) {
      return { ok: false, error: 'Insufficient permission to delete users.' };
    }
    if (userId === currentUser?.id) {
      return { ok: false, error: 'You cannot delete the currently signed-in account.' };
    }
    const target = users.find((u) => u.id === userId);
    if (!target) return { ok: false, error: 'User not found.' };

    const adminUsers = users.filter((u) => u.roleId === 'role_super_admin' && u.status === 'active');
    if (target.roleId === 'role_super_admin' && adminUsers.length <= 1) {
      return { ok: false, error: 'Cannot delete the last active Super Admin.' };
    }

    const next = users.filter((u) => u.id !== userId);
    setUsers(next);
    saveUsers(next);
    appendAudit('User Deleted', 'Admin', `Deleted user "${target.username}" (${target.email}).`, 'security');
    pushToast('warning', 'User deleted', `${target.fullName} removed from authorized list.`);
    return { ok: true };
  };

  const createRole: AppContextValue['createRole'] = (data) => {
    if (!hasPermission('manage_roles')) {
      return { ok: false, error: 'Insufficient permission to create roles.' };
    }
    if (!data.name.trim()) return { ok: false, error: 'Role name is required.' };
    if (roles.some((r) => r.name.toLowerCase() === data.name.trim().toLowerCase())) {
      return { ok: false, error: 'A role with that name already exists.' };
    }
    const newRole: Role = {
      id: generateId('role'),
      name: data.name.trim(),
      description: data.description.trim() || 'Custom access role',
      color: data.color || '#0284C7',
      permissions: data.permissions,
      isSystem: false,
      createdAt: new Date().toISOString(),
    };
    const next = [...roles, newRole];
    setRoles(next);
    saveRoles(next);
    appendAudit('Role Created', 'Admin', `Created role "${newRole.name}" with ${newRole.permissions.length} permissions.`, 'security');
    pushToast('success', 'Role created', `"${newRole.name}" is now ready to assign.`);
    return { ok: true };
  };

  const updateRole: AppContextValue['updateRole'] = (roleId, patch) => {
    if (!hasPermission('manage_roles')) {
      return { ok: false, error: 'Insufficient permission to update roles.' };
    }
    const target = roles.find((r) => r.id === roleId);
    if (!target) return { ok: false, error: 'Role not found.' };

    const updated: Role = {
      ...target,
      name: target.isSystem ? target.name : patch.name?.trim() || target.name,
      description: patch.description?.trim() ?? target.description,
      color: patch.color ?? target.color,
      permissions: target.isSystem
        ? Array.from(new Set([...(patch.permissions ?? target.permissions), 'admin_dashboard', 'manage_roles', 'manage_users']))
        : patch.permissions ?? target.permissions,
    };
    const next = roles.map((r) => (r.id === roleId ? updated : r));
    setRoles(next);
    saveRoles(next);
    appendAudit('Role Access Updated', 'Admin', `Updated permissions for role "${updated.name}".`, 'security');
    pushToast('success', 'Role updated', `Access matrix saved for "${updated.name}".`);
    return { ok: true };
  };

  const deleteRole: AppContextValue['deleteRole'] = (roleId) => {
    if (!hasPermission('manage_roles')) {
      return { ok: false, error: 'Insufficient permission to delete roles.' };
    }
    const target = roles.find((r) => r.id === roleId);
    if (!target) return { ok: false, error: 'Role not found.' };
    if (target.isSystem) return { ok: false, error: 'System Super Admin role cannot be deleted.' };
    if (users.some((u) => u.roleId === roleId)) {
      return { ok: false, error: 'Reassign users holding this role before deleting it.' };
    }
    const next = roles.filter((r) => r.id !== roleId);
    setRoles(next);
    saveRoles(next);
    appendAudit('Role Deleted', 'Admin', `Deleted custom role "${target.name}".`, 'security');
    pushToast('warning', 'Role deleted', `"${target.name}" removed.`);
    return { ok: true };
  };

  const updateSettings = useCallback(
    (patch: Partial<SystemSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        saveSettings(next);
        return next;
      });
      appendAudit('System Settings Updated', 'System', 'Modified global print studio defaults.', 'info');
      pushToast('success', 'Settings saved', 'Control center defaults updated.');
    },
    [appendAudit, pushToast]
  );

  const resetDemoData = useCallback(async () => {
    await resetAllData();
    setUsers(loadUsers());
    setRoles(loadRoles());
    setAuditLogs(loadAuditLogs());
    setPrintJobs(loadPrintJobs());
    setSettings(loadSettings());
    setCurrentUserId(null);
    pushToast('info', 'Demo data restored', 'Please sign in again with authorized credentials.');
  }, [pushToast]);

  const sendToStudio = useCallback((payload: CrossStudioTransfer) => {
    setTransfer(payload);
    if (payload.target === 'documents') setActiveTab('documents');
    else if (payload.target === 'passport') setActiveTab('passport');
    else if (payload.target === 'pvc_front' || payload.target === 'pvc_back') setActiveTab('pvc');
    else setActiveTab('eraser');
  }, []);

  const consumeTransfer = useCallback(() => setTransfer(null), []);

  return (
    <AppContext.Provider
      value={{
        ready,
        currentUser,
        currentRole,
        users,
        roles,
        auditLogs,
        printJobs,
        settings,
        activeTab,
        setActiveTab,
        hasPermission,
        hasServiceAccess,
        isLimitReached,
        remainingUses,
        consumeAccessUse,
        extendUserLimit,
        login,
        logout,
        sessionWarningSeconds,
        continueSession,
        createUser,
        updateUser,
        deleteUser,
        createRole,
        updateRole,
        deleteRole,
        updateSettings,
        logAudit: appendAudit,
        logPrintJob,
        resetDemoData,
        toasts,
        pushToast,
        dismissToast,
        transfer,
        sendToStudio,
        consumeTransfer,
        printers,
        printersSource,
        printersScanning,
        defaultLocalPrinterId,
        refreshPrinters,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
