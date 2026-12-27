import React, { useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Shield,
  ScrollText,
  Settings,
  Plus,
  Pencil,
  Trash2,
  Search,
  Printer,
  CheckCircle2,
  XCircle,
  Download,
  RotateCcw,
  CreditCard,
  FileText,
  Wand2,
  X,
  Lock,
  Activity,
  UserRound,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  ALL_PERMISSIONS,
  DEFAULT_SYSTEM_SETTINGS,
  DPI_PRESETS,
  PAPER_SIZES,
  PAPER_TYPES,
  PRINTER_PROFILES,
  PRINT_QUALITIES,
} from '../lib/constants';
import { PermissionKey, Role, ServiceType, User } from '../types/app';

const SERVICE_OPTIONS: { key: ServiceType; label: string }[] = [
  { key: 'pvc_studio', label: 'PVC Card Studio' },
  { key: 'passport_studio', label: 'Passport Photo Print' },
  { key: 'neet_studio', label: 'NEET Image Generator' },
  { key: 'document_studio', label: 'Document Studio' },
  { key: 'file_converter', label: 'File Converter & PDF Merger' },
  { key: 'magic_eraser', label: 'Magic Eraser' },
  { key: 'export_files', label: 'Export / Print' },
];

type AdminSection = 'overview' | 'users' | 'roles' | 'audit' | 'settings';

export const AdminDashboard: React.FC = () => {
  const {
    users,
    roles,
    auditLogs,
    printJobs,
    settings,
    currentUser,
    hasPermission,
    createUser,
    updateUser,
    deleteUser,
    createRole,
    updateRole,
    deleteRole,
    updateSettings,
    resetDemoData,
    setActiveTab,
    pushToast,
    printers,
    printersSource,
    printersScanning,
    refreshPrinters,
    extendUserLimit,
  } = useApp();

  const [section, setSection] = useState<AdminSection>('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [auditFilter, setAuditFilter] = useState<'all' | 'info' | 'warning' | 'security'>('all');
  const [logView, setLogView] = useState<'audit' | 'jobs'>('audit');

  // User Modal State
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [userForm, setUserForm] = useState({
    fullName: '',
    username: '',
    email: '',
    department: 'Print Operations',
    roleId: 'role_operator',
    password: '',
    status: 'active' as 'active' | 'suspended',
    limitType: 'unlimited' as 'unlimited' | 'limited',
    accessLimitCount: 5,
    resetUsageCount: false,
    allowedServices: [
      'pvc_studio',
      'passport_studio',
      'document_studio',
      'magic_eraser',
      'export_files',
    ] as ServiceType[],
  });
  const [userError, setUserError] = useState<string | null>(null);

  // Role Modal State
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [roleForm, setRoleForm] = useState({
    name: '',
    description: '',
    color: '#0284C7',
    permissions: ['pvc_studio', 'document_studio'] as PermissionKey[],
  });
  const [roleError, setRoleError] = useState<string | null>(null);

  // Confirm Delete Modal
  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'user' | 'role';
    id: string;
    label: string;
  } | null>(null);

  const canManageUsers = hasPermission('manage_users');
  const canManageRoles = hasPermission('manage_roles');
  const canViewAudit = hasPermission('view_audit');

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.department.toLowerCase().includes(q)
    );
  }, [users, searchQuery]);

  const filteredAudit = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (auditFilter !== 'all' && entry.severity !== auditFilter) return false;
      if (!q) return true;
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.details.toLowerCase().includes(q) ||
        entry.username.toLowerCase().includes(q) ||
        entry.module.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditFilter, searchQuery]);

  const openCreateUser = () => {
    setEditingUser(null);
    setUserError(null);
    setUserForm({
      fullName: '',
      username: '',
      email: '',
      department: 'Print Operations',
      roleId: roles[1]?.id ?? roles[0]?.id ?? 'role_operator',
      password: '',
      status: 'active',
      limitType: 'limited',
      accessLimitCount: 5,
      resetUsageCount: false,
      allowedServices: [
        'pvc_studio',
        'passport_studio',
        'document_studio',
        'magic_eraser',
        'export_files',
      ],
    });
    setUserModalOpen(true);
  };

  const openEditUser = (u: User) => {
    setEditingUser(u);
    setUserError(null);
    setUserForm({
      fullName: u.fullName,
      username: u.username,
      email: u.email,
      department: u.department,
      roleId: u.roleId,
      password: '',
      status: u.status,
      limitType: u.accessLimit !== null ? 'limited' : 'unlimited',
      accessLimitCount: u.accessLimit ?? 10,
      resetUsageCount: false,
      allowedServices: [...u.allowedServices],
    });
    setUserModalOpen(true);
  };

  const toggleUserService = (svc: ServiceType) => {
    setUserForm((f) => ({
      ...f,
      allowedServices: f.allowedServices.includes(svc)
        ? f.allowedServices.filter((s) => s !== svc)
        : [...f.allowedServices, svc],
    }));
  };

  const saveUserForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserError(null);
    if (userForm.allowedServices.length === 0) {
      setUserError('Please enable at least one service type before saving.');
      return;
    }
    const accessLimit =
      userForm.limitType === 'limited' ? Math.max(1, Number(userForm.accessLimitCount) || 5) : null;

    if (editingUser) {
      const res = await updateUser(editingUser.id, {
        fullName: userForm.fullName,
        username: userForm.username,
        email: userForm.email,
        department: userForm.department,
        roleId: userForm.roleId,
        status: userForm.status,
        accessLimit,
        accessUsed: userForm.resetUsageCount ? 0 : editingUser.accessUsed,
        allowedServices: userForm.allowedServices,
        isDemoUser: accessLimit !== null,
        newPassword: userForm.password || undefined,
      });
      if (!res.ok) setUserError(res.error ?? 'Update failed');
      else setUserModalOpen(false);
    } else {
      const res = await createUser({
        fullName: userForm.fullName,
        username: userForm.username,
        email: userForm.email,
        department: userForm.department,
        roleId: userForm.roleId,
        password: userForm.password,
        status: userForm.status,
        accessLimit,
        allowedServices: userForm.allowedServices,
        isDemoUser: accessLimit !== null,
      });
      if (!res.ok) setUserError(res.error ?? 'Creation failed');
      else setUserModalOpen(false);
    }
  };

  const openCreateRole = () => {
    setEditingRole(null);
    setRoleError(null);
    setRoleForm({
      name: '',
      description: '',
      color: '#0284C7',
      permissions: ['pvc_studio', 'document_studio', 'export_files'],
    });
    setRoleModalOpen(true);
  };

  const openEditRole = (r: Role) => {
    setEditingRole(r);
    setRoleError(null);
    setRoleForm({
      name: r.name,
      description: r.description,
      color: r.color,
      permissions: [...r.permissions],
    });
    setRoleModalOpen(true);
  };

  const toggleRolePermission = (key: PermissionKey) => {
    setRoleForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(key)
        ? prev.permissions.filter((p) => p !== key)
        : [...prev.permissions, key],
    }));
  };

  const saveRoleForm = (e: React.FormEvent) => {
    e.preventDefault();
    setRoleError(null);
    const res = editingRole
      ? updateRole(editingRole.id, roleForm)
      : createRole(roleForm);
    if (!res.ok) setRoleError(res.error ?? 'Failed to save role');
    else setRoleModalOpen(false);
  };

  const togglePermissionInline = (role: Role, key: PermissionKey) => {
    if (!canManageRoles) return;
    if (role.isSystem && ['admin_dashboard', 'manage_roles', 'manage_users'].includes(key)) {
      pushToast('warning', 'Protected Permission', 'Super Admin must retain core control permissions.');
      return;
    }
    const nextPerms = role.permissions.includes(key)
      ? role.permissions.filter((p) => p !== key)
      : [...role.permissions, key];
    updateRole(role.id, { permissions: nextPerms });
  };

  const handleConfirmDelete = () => {
    if (!confirmDelete) return;
    if (confirmDelete.type === 'user') {
      const res = deleteUser(confirmDelete.id);
      if (!res.ok) pushToast('error', 'Delete blocked', res.error);
    } else {
      const res = deleteRole(confirmDelete.id);
      if (!res.ok) pushToast('error', 'Delete blocked', res.error);
    }
    setConfirmDelete(null);
  };

  const exportAuditCSV = () => {
    const header = ['Timestamp', 'User', 'Module', 'Action', 'Severity', 'Details'];
    const rows = auditLogs.map((a) => [
      a.timestamp,
      a.username,
      a.module,
      a.action,
      a.severity,
      `"${a.details.replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `printflow_audit_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    pushToast('success', 'Audit log exported', 'Saved as CSV report.');
  };

  const activeUsersCount = users.filter((u) => u.status === 'active').length;
  const pvcJobsCount = printJobs.filter((j) => j.studio === 'PVC Studio').length;
  const passportJobsCount = printJobs.filter((j) => j.studio === 'Passport Studio').length;
  const docJobsCount = printJobs.filter((j) => j.studio === 'Document Studio').length;
  const eraserJobsCount = printJobs.filter((j) => j.studio === 'Magic Eraser').length;

  const navItems: { key: AdminSection; label: string; icon: React.ReactNode; disabled?: boolean }[] = [
    { key: 'overview', label: 'Control Center', icon: <LayoutDashboard className="w-4 h-4" /> },
    { key: 'users', label: `Users (${users.length})`, icon: <Users className="w-4 h-4" /> },
    { key: 'roles', label: `Roles & Access (${roles.length})`, icon: <Shield className="w-4 h-4" /> },
    { key: 'audit', label: 'Audit & Print Logs', icon: <ScrollText className="w-4 h-4" />, disabled: !canViewAudit },
    { key: 'settings', label: 'System Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="flex flex-col h-full bg-[#F4F6FA] overflow-hidden">
      {/* Sub-navigation bar */}
      <div className="bg-white border-b border-slate-200 px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {navItems.map((n) => (
            <button
              key={n.key}
              disabled={n.disabled}
              onClick={() => {
                setSection(n.key);
                setSearchQuery('');
              }}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                section === n.key
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {n.icon}
              <span>{n.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {section === 'users' && canManageUsers && (
            <button
              onClick={openCreateUser}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Authorized User
            </button>
          )}
          {section === 'roles' && canManageRoles && (
            <button
              onClick={openCreateRole}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Create Role
            </button>
          )}
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-5 lg:p-6 space-y-6">
        {/* OVERVIEW */}
        {section === 'overview' && (
          <div className="space-y-6 animate-fade-in">
            {/* KPI Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {[
                {
                  label: 'Authorized Users',
                  value: `${activeUsersCount} / ${users.length}`,
                  sub: 'Active accounts',
                  icon: <Users className="w-5 h-5 text-blue-600" />,
                  bg: 'bg-blue-50',
                },
                {
                  label: 'Access Roles',
                  value: roles.length,
                  sub: 'RBAC policy profiles',
                  icon: <Shield className="w-5 h-5 text-emerald-600" />,
                  bg: 'bg-emerald-50',
                },
                {
                  label: 'Total Print / Export Jobs',
                  value: printJobs.length,
                  sub: `${pvcJobsCount} PVC • ${docJobsCount} Docs`,
                  icon: <Printer className="w-5 h-5 text-violet-600" />,
                  bg: 'bg-violet-50',
                },
                {
                  label: 'Security Events',
                  value: auditLogs.filter((a) => a.severity === 'security').length,
                  sub: `${auditLogs.length} total audited logs`,
                  icon: <Activity className="w-5 h-5 text-amber-600" />,
                  bg: 'bg-amber-50',
                },
              ].map((card) => (
                <div
                  key={card.label}
                  className="bg-white rounded-2xl border border-slate-200 p-5 flex items-start justify-between shadow-xs"
                >
                  <div>
                    <p className="text-xs font-medium text-slate-500">{card.label}</p>
                    <p className="text-2xl font-bold text-slate-900 mt-1.5 tracking-tight">
                      {card.value}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">{card.sub}</p>
                  </div>
                  <div className={`p-2.5 rounded-xl ${card.bg}`}>{card.icon}</div>
                </div>
              ))}
            </div>

            {/* Quick Launch + Printer Fleet */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* Studio Quick Actions & Activity Bars */}
              <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Quick Studio Actions</h3>
                    <p className="text-xs text-slate-500">Jump directly into printing &amp; editing workflows</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <button
                    onClick={() => setActiveTab('pvc')}
                    className="group p-4 rounded-xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 text-left transition-all cursor-pointer"
                  >
                    <CreditCard className="w-5 h-5 text-blue-600 mb-2" />
                    <p className="text-xs font-bold text-slate-900">PVC Card Auto-Fit</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">A4 grid, duplex &amp; PDF</p>
                  </button>
                  <button
                    onClick={() => setActiveTab('passport')}
                    className="group p-4 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-left transition-all cursor-pointer"
                  >
                    <UserRound className="w-5 h-5 text-indigo-600 mb-2" />
                    <p className="text-xs font-bold text-slate-900">Passport Photo</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">4×6 / A4 auto fill &amp; AI BG</p>
                  </button>
                  <button
                    onClick={() => setActiveTab('documents')}
                    className="group p-4 rounded-xl border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40 text-left transition-all cursor-pointer"
                  >
                    <FileText className="w-5 h-5 text-emerald-600 mb-2" />
                    <p className="text-xs font-bold text-slate-900">Print &amp; Auto Crop</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Any size → A4, Legal, 4×6</p>
                  </button>
                  <button
                    onClick={() => setActiveTab('eraser')}
                    className="group p-4 rounded-xl border border-slate-200 hover:border-violet-300 hover:bg-violet-50/40 text-left transition-all cursor-pointer"
                  >
                    <Wand2 className="w-5 h-5 text-violet-600 mb-2" />
                    <p className="text-xs font-bold text-slate-900">Magic Eraser</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">AI cutout &amp; object erase</p>
                  </button>
                </div>

                <div className="pt-3 border-t border-slate-100">
                  <h4 className="text-xs font-bold text-slate-700 mb-3">Workload Distribution by Studio</h4>
                  <div className="space-y-2.5">
                    {[
                      { label: 'PVC Card Studio', count: pvcJobsCount, color: 'bg-blue-600' },
                      { label: 'Passport Photo Studio', count: passportJobsCount, color: 'bg-indigo-600' },
                      { label: 'Document Studio', count: docJobsCount, color: 'bg-emerald-600' },
                      { label: 'Magic Eraser', count: eraserJobsCount, color: 'bg-violet-600' },
                    ].map((row) => {
                      const pct = printJobs.length > 0 ? Math.round((row.count / printJobs.length) * 100) : 0;
                      return (
                        <div key={row.label} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-medium text-slate-700">{row.label}</span>
                            <span className="font-mono text-slate-500">
                              {row.count} jobs ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${row.color} transition-all duration-500`}
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Configured & Auto-Detected Printers */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Printer Fleet Status</h3>
                    <p className="text-xs text-slate-500">
                      {printersSource === 'system'
                        ? `Auto-detected ${printers.filter((p) => p.isLocal).length} local OS printer(s)`
                        : 'Preset profiles (click Detect to scan OS)'}
                    </p>
                  </div>
                  <button
                    onClick={() => refreshPrinters(true)}
                    disabled={printersScanning}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-blue-600 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${printersScanning ? 'animate-spin' : ''}`} />
                    Detect
                  </button>
                </div>
                <div className="space-y-2 overflow-y-auto max-h-72 pr-1">
                  {printers.slice(0, 8).map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800 truncate">
                          {p.isDefault ? '★ ' : ''}
                          {p.name}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {p.isLocal ? 'Local • ' : 'Preset • '}
                          {p.driverName || p.vendor}
                          {p.portName ? ` • ${p.portName}` : ''}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          p.status === 'offline'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : p.status === 'online'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            p.status === 'offline'
                              ? 'bg-rose-500'
                              : p.status === 'online'
                              ? 'bg-emerald-500'
                              : 'bg-amber-500'
                          }`}
                        />
                        {p.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Recent Print Jobs Table */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Recent Print &amp; Export Activity</h3>
                <button
                  onClick={() => {
                    setLogView('jobs');
                    setSection('audit');
                  }}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                >
                  View all →
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                    <tr>
                      <th className="px-5 py-2.5">Job Name</th>
                      <th className="px-4 py-2.5">Studio</th>
                      <th className="px-4 py-2.5">Paper / Format</th>
                      <th className="px-4 py-2.5">Printer</th>
                      <th className="px-4 py-2.5">DPI / Color</th>
                      <th className="px-4 py-2.5">User</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {printJobs.slice(0, 6).map((j) => (
                      <tr key={j.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-2.5 font-semibold text-slate-800">{j.jobName}</td>
                        <td className="px-4 py-2.5 text-slate-600">{j.studio}</td>
                        <td className="px-4 py-2.5">
                          <span className="font-mono text-[11px] bg-slate-100 px-1.5 py-0.5 rounded uppercase mr-1.5">
                            {j.format}
                          </span>
                          <span className="text-slate-600">{j.paperSize}</span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{j.printerName}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                          {j.dpi} DPI • {j.colorMode}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{j.username}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* USERS MANAGEMENT */}
        {section === 'users' && (
          <div className="space-y-4 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search authorized users…"
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
              {!canManageUsers && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 bg-white px-3 py-1.5 rounded-lg border border-slate-200">
                  <Lock className="w-3.5 h-3.5" /> Read-only view
                </span>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                    <tr>
                      <th className="px-5 py-3">User</th>
                      <th className="px-4 py-3">Username / Dept</th>
                      <th className="px-4 py-3">Assigned Role</th>
                      <th className="px-4 py-3">Access Limit / Services</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Last Login</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((u) => {
                      const role = roles.find((r) => r.id === u.roleId);
                      const isSelf = u.id === currentUser?.id;
                      return (
                        <tr key={u.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-3">
                              <div
                                className="w-8 h-8 rounded-full flex items-center justify-center text-white font-bold text-xs shrink-0"
                                style={{ backgroundColor: role?.color ?? '#2563EB' }}
                              >
                                {u.fullName
                                  .split(' ')
                                  .map((p) => p[0])
                                  .join('')
                                  .slice(0, 2)
                                  .toUpperCase()}
                              </div>
                              <div>
                                <p className="font-semibold text-slate-900">
                                  {u.fullName}{' '}
                                  {isSelf && (
                                    <span className="text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 px-1.5 py-0.5 rounded ml-1">
                                      You
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-slate-500">{u.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-mono text-[11px] text-slate-800">@{u.username}</p>
                            <p className="text-[11px] text-slate-500">{u.department}</p>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border"
                              style={{
                                color: role?.color ?? '#334155',
                                backgroundColor: `${role?.color ?? '#334155'}14`,
                                borderColor: `${role?.color ?? '#334155'}33`,
                              }}
                            >
                              <Shield className="w-3 h-3" />
                              {role?.name ?? 'Unknown'}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            {u.accessLimit === null ? (
                              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                Unlimited
                              </span>
                            ) : (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                                      u.accessUsed >= u.accessLimit
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                  >
                                    {u.accessUsed} / {u.accessLimit} uses
                                  </span>
                                  {canManageUsers && (
                                    <button
                                      onClick={() => extendUserLimit(u.id, u.accessLimit! + 5, false)}
                                      className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 cursor-pointer"
                                      title="Extend limit by +5 uses"
                                    >
                                      +5 Extend
                                    </button>
                                  )}
                                </div>
                                <p className="text-[10px] text-slate-500">
                                  {u.allowedServices.length} service(s) enabled
                                </p>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                u.status === 'active'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border border-rose-200'
                              }`}
                            >
                              {u.status === 'active' ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <XCircle className="w-3 h-3" />
                              )}
                              {u.status === 'active' ? 'Active' : 'Suspended'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-500 text-[11px]">
                            {u.lastLoginAt
                              ? new Date(u.lastLoginAt).toLocaleString()
                              : 'Never logged in'}
                          </td>
                          <td className="px-5 py-3 text-right">
                            {canManageUsers && (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  onClick={() => openEditUser(u)}
                                  className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-200 cursor-pointer"
                                  title="Edit user"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  disabled={isSelf}
                                  onClick={() =>
                                    setConfirmDelete({
                                      type: 'user',
                                      id: u.id,
                                      label: `${u.fullName} (@${u.username})`,
                                    })
                                  }
                                  className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                                  title="Delete user"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ROLES & ACCESS CONTROL MATRIX */}
        {section === 'roles' && (
          <div className="space-y-5 animate-fade-in">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {roles.map((role) => {
                const count = users.filter((u) => u.roleId === role.id).length;
                return (
                  <div
                    key={role.id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between shadow-xs"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: role.color }}
                          />
                          <h4 className="text-sm font-bold text-slate-900">{role.name}</h4>
                          {role.isSystem && (
                            <span className="text-[10px] font-semibold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded border border-slate-200">
                              System
                            </span>
                          )}
                        </div>
                        {canManageRoles && (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => openEditRole(role)}
                              className="p-1 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                              title="Edit role"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {!role.isSystem && (
                              <button
                                onClick={() =>
                                  setConfirmDelete({
                                    type: 'role',
                                    id: role.id,
                                    label: role.name,
                                  })
                                }
                                className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Delete role"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-2">{role.description}</p>
                    </div>
                    <div className="flex items-center justify-between pt-4 mt-4 border-t border-slate-100 text-[11px]">
                      <span className="font-medium text-slate-600">
                        {role.permissions.length} / {ALL_PERMISSIONS.length} permissions
                      </span>
                      <span className="font-semibold text-slate-700">{count} user(s)</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Interactive RBAC Matrix */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Granular Access Control Matrix (Live RBAC)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Toggle any checkbox to grant or revoke module access instantly.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <tr>
                      <th className="px-5 py-3 w-80">Permission / Module</th>
                      <th className="px-4 py-3">Category</th>
                      {roles.map((r) => (
                        <th key={r.id} className="px-4 py-3 text-center whitespace-nowrap">
                          <span
                            className="inline-flex items-center gap-1.5"
                            style={{ color: r.color }}
                          >
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: r.color }}
                            />
                            {r.name}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ALL_PERMISSIONS.map((perm) => (
                      <tr key={perm.key} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <p className="font-semibold text-slate-800">{perm.label}</p>
                          <p className="text-[11px] text-slate-500">{perm.description}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                            {perm.category}
                          </span>
                        </td>
                        {roles.map((r) => {
                          const checked = r.permissions.includes(perm.key);
                          return (
                            <td key={r.id} className="px-4 py-3 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!canManageRoles}
                                onChange={() => togglePermissionInline(r, perm.key)}
                                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer disabled:opacity-50"
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* AUDIT & PRINT LOGS */}
        {section === 'audit' && (
          <div className="space-y-4 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setLogView('audit')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    logView === 'audit'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  Security Audit Trail ({auditLogs.length})
                </button>
                <button
                  onClick={() => setLogView('jobs')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    logView === 'jobs'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  Print &amp; Export History ({printJobs.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {logView === 'audit' && (
                  <select
                    value={auditFilter}
                    onChange={(e) => setAuditFilter(e.target.value as typeof auditFilter)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700"
                  >
                    <option value="all">All Severities</option>
                    <option value="info">Info</option>
                    <option value="warning">Warning</option>
                    <option value="security">Security</option>
                  </select>
                )}
                <button
                  onClick={exportAuditCSV}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
              </div>
            </div>

            {logView === 'audit' ? (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                      <tr>
                        <th className="px-5 py-3">Timestamp</th>
                        <th className="px-4 py-3">Actor</th>
                        <th className="px-4 py-3">Module</th>
                        <th className="px-4 py-3">Action</th>
                        <th className="px-4 py-3">Severity</th>
                        <th className="px-5 py-3">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAudit.map((entry) => (
                        <tr key={entry.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                            {new Date(entry.timestamp).toLocaleString()}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-slate-800">{entry.username}</td>
                          <td className="px-4 py-2.5 text-slate-600">{entry.module}</td>
                          <td className="px-4 py-2.5 font-semibold text-slate-900">{entry.action}</td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                entry.severity === 'security'
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : entry.severity === 'warning'
                                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                  : 'bg-blue-50 text-blue-700 border border-blue-200'
                              }`}
                            >
                              {entry.severity}
                            </span>
                          </td>
                          <td className="px-5 py-2.5 text-slate-600">{entry.details}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                      <tr>
                        <th className="px-5 py-3">Timestamp</th>
                        <th className="px-4 py-3">Job Name</th>
                        <th className="px-4 py-3">Studio</th>
                        <th className="px-4 py-3">Format</th>
                        <th className="px-4 py-3">Size</th>
                        <th className="px-4 py-3">Printer</th>
                        <th className="px-4 py-3">DPI / Mode</th>
                        <th className="px-4 py-3">User</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {printJobs.map((j) => (
                        <tr key={j.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                            {new Date(j.timestamp).toLocaleString()}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-slate-900">{j.jobName}</td>
                          <td className="px-4 py-2.5 text-slate-600">{j.studio}</td>
                          <td className="px-4 py-2.5">
                            <span className="font-mono text-[10px] font-bold bg-slate-100 px-2 py-0.5 rounded uppercase">
                              {j.format}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">{j.paperSize}</td>
                          <td className="px-4 py-2.5 text-slate-600">{j.printerName}</td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                            {j.dpi} DPI • {j.colorMode}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">{j.username}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* SYSTEM SETTINGS */}
        {section === 'settings' && (
          <div className="max-w-3xl space-y-5 animate-fade-in">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-xs">
              <div>
                <h3 className="text-base font-bold text-slate-900">Global Control Center Defaults</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure baseline paper, printer, quality, resolution, and watermark policy.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Organization / Studio Name
                  </label>
                  <input
                    value={settings.companyName}
                    onChange={(e) => updateSettings({ companyName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default Printer Profile
                  </label>
                  <select
                    value={settings.defaultPrinterId}
                    onChange={(e) => updateSettings({ defaultPrinterId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {printers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.isLocal ? (p.isDefault ? '★ [Local Default] ' : '[Local] ') : ''}
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default Paper Size
                  </label>
                  <select
                    value={settings.defaultPaperSize}
                    onChange={(e) =>
                      updateSettings({ defaultPaperSize: e.target.value as typeof settings.defaultPaperSize })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {PAPER_SIZES.filter((s) => s.key !== 'custom').map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default Paper Type
                  </label>
                  <select
                    value={settings.defaultPaperType}
                    onChange={(e) =>
                      updateSettings({ defaultPaperType: e.target.value as typeof settings.defaultPaperType })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {PAPER_TYPES.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default Resolution (DPI)
                  </label>
                  <select
                    value={settings.defaultDpi}
                    onChange={(e) => updateSettings({ defaultDpi: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {DPI_PRESETS.map((d) => (
                      <option key={d} value={d}>
                        {d} DPI
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default Print Quality
                  </label>
                  <select
                    value={settings.defaultQuality}
                    onChange={(e) =>
                      updateSettings({ defaultQuality: e.target.value as typeof settings.defaultQuality })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {PRINT_QUALITIES.map((q) => (
                      <option key={q.key} value={q.key}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.requireWatermarkOnExport}
                    onChange={(e) => updateSettings({ requireWatermarkOnExport: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  <span className="text-xs font-semibold text-slate-800">
                    Stamp security watermark on exported &amp; printed sheets
                  </span>
                </label>

                {settings.requireWatermarkOnExport && (
                  <input
                    value={settings.watermarkText}
                    onChange={(e) => updateSettings({ watermarkText: e.target.value })}
                    placeholder="Watermark text"
                    className="w-full sm:w-80 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <button
                  onClick={() => updateSettings(DEFAULT_SYSTEM_SETTINGS)}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Restore default print preferences
                </button>
                <button
                  onClick={() => {
                    if (confirm('Reset all users, roles, logs, and settings to factory demo state?')) {
                      resetDemoData();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset All Demo Data
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* CREATE / EDIT USER MODAL */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={saveUserForm}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg p-6 space-y-4 max-h-[92vh] overflow-y-auto animate-fade-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingUser ? 'Update Authorized User' : 'Create Authorized User'}
              </h3>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {userError && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {userError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                <input
                  required
                  value={userForm.fullName}
                  onChange={(e) => setUserForm((f) => ({ ...f, fullName: e.target.value }))}
                  placeholder="e.g. Suresh Kumar"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
                <input
                  required
                  value={userForm.username}
                  onChange={(e) => setUserForm((f) => ({ ...f, username: e.target.value }))}
                  placeholder="suresh"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
                <input
                  value={userForm.department}
                  onChange={(e) => setUserForm((f) => ({ ...f, department: e.target.value }))}
                  placeholder="Print Desk"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={userForm.email}
                  onChange={(e) => setUserForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="suresh@printstudio.local"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
                <select
                  value={userForm.roleId}
                  onChange={(e) => setUserForm((f) => ({ ...f, roleId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                <select
                  value={userForm.status}
                  onChange={(e) =>
                    setUserForm((f) => ({ ...f, status: e.target.value as 'active' | 'suspended' }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {editingUser ? 'New Password (leave blank to keep current)' : 'Password (min 6 chars)'}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  value={userForm.password}
                  onChange={(e) => setUserForm((f) => ({ ...f, password: e.target.value }))}
                  placeholder={editingUser ? '••••••••' : 'Create strong password'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              {/* Service Type Enablement (Required before creation) */}
              <div className="sm:col-span-2 pt-2 border-t border-slate-100 space-y-2">
                <label className="block text-xs font-bold text-slate-800">
                  Enable Service Types
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {SERVICE_OPTIONS.map((svc) => {
                    const checked = userForm.allowedServices.includes(svc.key);
                    return (
                      <label
                        key={svc.key}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer ${
                          checked
                            ? 'border-blue-300 bg-blue-50/70 text-blue-900 font-semibold'
                            : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleUserService(svc.key)}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <span>{svc.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* No. of Limit Access (Demo / Limited Users vs Unlimited) */}
              <div className="sm:col-span-2 pt-2 border-t border-slate-100 space-y-2">
                <label className="block text-xs font-bold text-slate-800">
                  Access Limit (Demo / Restricted Quota)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setUserForm((f) => ({ ...f, limitType: 'unlimited' }))}
                    className={`py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      userForm.limitType === 'unlimited'
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    Unlimited Access
                  </button>
                  <button
                    type="button"
                    onClick={() => setUserForm((f) => ({ ...f, limitType: 'limited' }))}
                    className={`py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      userForm.limitType === 'limited'
                        ? 'bg-amber-600 border-amber-600 text-white'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    Limited (N Times)
                  </button>
                </div>

                {userForm.limitType === 'limited' && (
                  <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                    <div className="flex-1 min-w-32">
                      <span className="block text-[10.5px] font-semibold text-amber-900 mb-0.5">
                        Max Allowed Uses
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        value={userForm.accessLimitCount}
                        onChange={(e) =>
                          setUserForm((f) => ({
                            ...f,
                            accessLimitCount: Math.max(1, Number(e.target.value)),
                          }))
                        }
                        className="w-full px-2.5 py-1 rounded-lg border border-amber-300 bg-white text-xs font-mono"
                      />
                    </div>
                    {editingUser && (
                      <div className="text-[11px] text-amber-900 space-y-1">
                        <p>
                          Used so far: <b>{editingUser.accessUsed}</b>
                        </p>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                          <input
                            type="checkbox"
                            checked={userForm.resetUsageCount}
                            onChange={(e) =>
                              setUserForm((f) => ({ ...f, resetUsageCount: e.target.checked }))
                            }
                            className="rounded border-amber-400"
                          />
                          Reset used to 0
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
              >
                {editingUser ? 'Save Changes' : 'Create User'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CREATE / EDIT ROLE MODAL */}
      {roleModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={saveRoleForm}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto animate-fade-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingRole ? `Edit Role: ${editingRole.name}` : 'Create Custom Role'}
              </h3>
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {roleError && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {roleError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Role Name</label>
                <input
                  required
                  disabled={editingRole?.isSystem}
                  value={roleForm.name}
                  onChange={(e) => setRoleForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. PVC Card Specialist"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Badge Color</label>
                <input
                  type="color"
                  value={roleForm.color}
                  onChange={(e) => setRoleForm((f) => ({ ...f, color: e.target.value }))}
                  className="w-full h-9 rounded-xl border border-slate-300 p-1 cursor-pointer"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <input
                  value={roleForm.description}
                  onChange={(e) => setRoleForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Brief summary of responsibilities"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-800">Module &amp; Feature Permissions</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ALL_PERMISSIONS.map((perm) => {
                  const checked = roleForm.permissions.includes(perm.key);
                  return (
                    <label
                      key={perm.key}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                        checked
                          ? 'border-blue-300 bg-blue-50/50'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRolePermission(perm.key)}
                        className="mt-0.5 rounded border-slate-300 text-blue-600"
                      />
                      <div>
                        <p className="text-xs font-semibold text-slate-800">{perm.label}</p>
                        <p className="text-[10px] text-slate-500">{perm.category}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
              >
                {editingRole ? 'Update Role' : 'Create Role'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-6 space-y-4 animate-fade-in">
            <h3 className="text-base font-bold text-slate-900">Confirm Deletion</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to permanently remove{' '}
              <span className="font-semibold text-slate-900">{confirmDelete.label}</span>? This action
              is recorded in the security audit trail.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white cursor-pointer"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
