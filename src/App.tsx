import React, { useState } from 'react';
import {
  Printer,
  CreditCard,
  FileText,
  Wand2,
  ShieldCheck,
  LogOut,
  Lock,
  Menu,
  X,
  UserRound,
  ScanFace,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { LoginScreen } from './components/LoginScreen';
import { AdminDashboard } from './components/AdminDashboard';
import { PvcCardStudio } from './components/PvcCardStudio';
import { PassportStudio } from './components/PassportStudio';
import { NeetStudio } from './components/NeetStudio';
import { DocumentStudio } from './components/DocumentStudio';
import { FileConverterStudio } from './components/FileConverterStudio';
import { MagicEraserStudio } from './components/MagicEraserStudio';
import { ToastContainer } from './components/ui/ToastContainer';
import { ActiveTab, PermissionKey, ServiceType } from './types/app';

const LimitReachedView: React.FC<{
  used: number;
  limit: number;
  onLogout: () => void;
}> = ({ used, limit, onLogout }) => (
  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#F4F6FA]">
    <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mb-4">
      <Lock className="w-8 h-8" />
    </div>
    <h2 className="text-xl font-bold text-slate-900">Access Limit Reached (Login Only)</h2>
    <p className="text-xs text-slate-600 max-w-md mt-2 leading-relaxed">
      You have used <span className="font-mono font-bold text-slate-900">{used} / {limit}</span>{' '}
      allowed print/export actions on this demo account. Service workspaces are paused until an
      Administrator extends your access limit in the Admin Control Center.
    </p>
    <button
      onClick={onLogout}
      className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
    >
      <LogOut className="w-3.5 h-3.5" /> Sign Out
    </button>
  </div>
);

const AccessDeniedView: React.FC<{ moduleName: string }> = ({ moduleName }) => (
  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#F4F6FA]">
    <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 mb-4">
      <Lock className="w-7 h-7" />
    </div>
    <h2 className="text-lg font-bold text-slate-900">Access Restricted</h2>
    <p className="text-xs text-slate-500 max-w-sm mt-1.5 leading-relaxed">
      Your current authorized role does not have permission to access{' '}
      <span className="font-semibold text-slate-800">{moduleName}</span>. Ask a Super Admin to
      update your Role Access Matrix in the Control Center.
    </p>
  </div>
);

const WorkspaceShell: React.FC = () => {
  const {
    ready,
    currentUser,
    currentRole,
    settings,
    activeTab,
    setActiveTab,
    hasPermission,
    hasServiceAccess,
    isLimitReached,
    remainingUses,
    logout,
    sessionWarningSeconds,
    continueSession,
  } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F6FA]">
        <div className="flex items-center gap-3 text-slate-600 text-sm font-medium">
          <Printer className="w-5 h-5 text-blue-600 animate-pulse" />
          <span>Initializing Secure Print Control Center…</span>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <LoginScreen />
        <ToastContainer />
      </>
    );
  }

  const navItems: {
    id: ActiveTab;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
    perm: PermissionKey;
    service?: ServiceType;
  }[] = [
    {
      id: 'pvc',
      label: 'PVC Card Studio',
      subtitle: '1-Click Auto Fit A4',
      icon: <CreditCard className="w-4 h-4" />,
      perm: 'pvc_studio',
      service: 'pvc_studio',
    },
    {
      id: 'passport',
      label: 'Passport Photo',
      subtitle: '4×6 / A4 Auto Fill',
      icon: <UserRound className="w-4 h-4" />,
      perm: 'document_studio',
      service: 'passport_studio',
    },
    {
      id: 'neet',
      label: 'NEET Image generated',
      subtitle: '80% Face & Signature',
      icon: <ScanFace className="w-4 h-4" />,
      perm: 'document_studio',
      service: 'passport_studio',
    },
    {
      id: 'documents',
      label: 'Document Studio',
      subtitle: 'Auto Crop & Convert',
      icon: <FileText className="w-4 h-4" />,
      perm: 'document_studio',
      service: 'document_studio',
    },
    {
      id: 'converter',
      label: 'File Converter',
      subtitle: 'Merge & Convert Files',
      icon: <RefreshCw className="w-4 h-4" />,
      perm: 'document_studio',
      service: 'document_studio',
    },
    {
      id: 'eraser',
      label: 'Magic Eraser',
      subtitle: 'Click Object Remove',
      icon: <Wand2 className="w-4 h-4" />,
      perm: 'magic_eraser',
      service: 'magic_eraser',
    },
    {
      id: 'admin',
      label: 'Admin Center',
      subtitle: 'Users, Roles & Logs',
      icon: <ShieldCheck className="w-4 h-4" />,
      perm: 'admin_dashboard',
    },
  ];

  const activeNav = navItems.find((n) => n.id === activeTab) ?? navItems[0];

  const renderContent = () => {
    if (activeTab === 'admin') {
      return hasPermission('admin_dashboard') ? (
        <AdminDashboard />
      ) : (
        <AccessDeniedView moduleName="Admin Dashboard & Control Center" />
      );
    }
    if (isLimitReached && currentUser.accessLimit !== null) {
      return (
        <LimitReachedView
          used={currentUser.accessUsed}
          limit={currentUser.accessLimit}
          onLogout={logout}
        />
      );
    }
    if (activeTab === 'pvc') {
      return hasServiceAccess('pvc_studio') ? (
        <PvcCardStudio />
      ) : (
        <AccessDeniedView moduleName="PVC Card Studio" />
      );
    }
    if (activeTab === 'passport') {
      return hasServiceAccess('passport_studio') ? (
        <PassportStudio />
      ) : (
        <AccessDeniedView moduleName="Passport Photo Studio" />
      );
    }
    if (activeTab === 'neet') {
      return hasServiceAccess('passport_studio') ? (
        <NeetStudio />
      ) : (
        <AccessDeniedView moduleName="NEET Image Generator" />
      );
    }
    if (activeTab === 'documents') {
      return hasServiceAccess('document_studio') ? (
        <DocumentStudio />
      ) : (
        <AccessDeniedView moduleName="Document Studio" />
      );
    }
    if (activeTab === 'converter') {
      return hasServiceAccess('document_studio') ? (
        <FileConverterStudio />
      ) : (
        <AccessDeniedView moduleName="File Converter" />
      );
    }
    return hasServiceAccess('magic_eraser') ? (
      <MagicEraserStudio />
    ) : (
      <AccessDeniedView moduleName="Magic Eraser" />
    );
  };

  return (
    <div className="h-screen flex overflow-hidden bg-[#F4F6FA]">
      {/* Mobile overlay */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/50 md:hidden"
        />
      )}

      {/* Left Deep Navy Sidebar */}
      <aside
        className={`fixed md:static inset-y-0 left-0 z-50 w-60 bg-[#0F172A] text-white flex flex-col shrink-0 transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        {/* Brand */}
        <div className="h-14 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
              <Printer className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold truncate">{settings.companyName}</p>
              <p className="text-[10px] text-blue-300 font-medium truncate">Print Control Pro</p>
            </div>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="md:hidden text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          <p className="px-3 pt-1 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Workspaces
          </p>
          {navItems.map((item) => {
            const allowed = item.service ? hasServiceAccess(item.service) : hasPermission(item.perm);
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-900/40'
                    : allowed
                    ? 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                    : 'text-slate-500 hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0">{item.icon}</span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{item.label}</p>
                    <p
                      className={`text-[10px] truncate ${
                        active ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      {item.subtitle}
                    </p>
                  </div>
                </div>
                {!allowed && <Lock className="w-3 h-3 shrink-0 text-slate-600" />}
              </button>
            );
          })}
        </nav>

        {/* Signed-in User Card */}
        <div className="p-3 border-t border-white/10 shrink-0">
          <div className="p-2.5 rounded-xl bg-white/[0.05] border border-white/[0.08] space-y-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
                style={{ backgroundColor: currentRole?.color ?? '#2563EB' }}
              >
                {currentUser.fullName
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">{currentUser.fullName}</p>
                <p className="text-[10px] text-slate-400 truncate">{currentRole?.name ?? 'User'}</p>
              </div>
            </div>
            <button
              onClick={logout}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 lg:px-5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-1.5 rounded-lg border border-slate-200 text-slate-600 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-slate-900 truncate">{activeNav.label}</h1>
              <p className="text-[11px] text-slate-500 truncate">{activeNav.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {remainingUses !== null && currentUser.accessLimit !== null && (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                  isLimitReached
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                Quota: {remainingUses} / {currentUser.accessLimit} left
              </span>
            )}
            <span
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border"
              style={{
                color: currentRole?.color ?? '#2563EB',
                backgroundColor: `${currentRole?.color ?? '#2563EB'}12`,
                borderColor: `${currentRole?.color ?? '#2563EB'}30`,
              }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: currentRole?.color ?? '#2563EB' }}
              />
              {currentRole?.name}
            </span>
          </div>
        </header>

        {/* Active Studio */}
        <div className="flex-1 overflow-hidden min-h-0">{renderContent()}</div>
      </div>

      <ToastContainer />

      {sessionWarningSeconds !== null && (
        <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">Session Expiring Soon</h3>
                  <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 font-mono text-xs font-bold">
                    {sessionWarningSeconds}s
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Your 5-minute active session is about to end. You will be automatically signed
                  out in <span className="font-mono font-bold text-slate-900">{sessionWarningSeconds}s</span>.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={logout}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Close (Sign Out)
              </button>
              <button
                type="button"
                onClick={continueSession}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm cursor-pointer"
              >
                Continue Session
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <WorkspaceShell />
    </AppProvider>
  );
}
