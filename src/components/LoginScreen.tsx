import React, { useState } from 'react';
import {
  Lock,
  ShieldCheck,
  Eye,
  EyeOff,
  Printer,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  KeyRound,
  CreditCard,
  Wand2,
  FileCheck2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

export const LoginScreen: React.FC = () => {
  const { login, settings } = useApp();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showDemo, setShowDemo] = useState(true);
  const [failedCount, setFailedCount] = useState(0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      setError('Enter your authorized username/email and password.');
      return;
    }
    setLoading(true);
    // Subtle intentional verification delay for UX feel
    await new Promise((r) => setTimeout(r, 240));
    const res = await login(identifier, password, rememberMe);
    setLoading(false);
    if (!res.ok) {
      setFailedCount((c) => c + 1);
      setError(res.error ?? 'Authentication failed.');
    }
  };

  const quickFill = (u: string, p: string) => {
    setIdentifier(u);
    setPassword(p);
    setError(null);
  };

  return (
    <div className="min-h-screen flex bg-[#F4F6FA]">
      {/* Left Enterprise Brand Panel */}
      <div className="hidden lg:flex lg:w-[46%] xl:w-[44%] bg-[#0F172A] text-white flex-col justify-between p-10 xl:p-14 relative overflow-hidden">
        {/* Subtle geometric print grid overlay */}
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #94A3B8 1px, transparent 1px), linear-gradient(to bottom, #94A3B8 1px, transparent 1px)',
            backgroundSize: '36px 36px',
          }}
        />
        <div className="absolute -bottom-32 -right-32 w-96 h-96 bg-blue-600/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -top-24 -left-24 w-72 h-72 bg-sky-500/15 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-900/50">
              <Printer className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">{settings.companyName}</h1>
              <p className="text-[11px] font-medium text-blue-300 uppercase tracking-wider">
                Authorized Print Control System
              </p>
            </div>
          </div>

          <div className="mt-14 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/15 border border-blue-400/25 text-blue-200 text-xs font-medium">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Restricted Access • Authorized Personnel Only
            </div>

            <h2 className="text-3xl xl:text-4xl font-extrabold leading-tight tracking-tight">
              Precision PVC Card, Document &amp; Print Control Center.
            </h2>

            <p className="text-slate-300 text-sm leading-relaxed max-w-md">
              Manage role-based operator access, auto-fit CR80 PVC cards to A4 sheets, auto-crop
              and resize documents with custom DPI, remove backgrounds with Magic Eraser, and export
              directly to PDF, Word, JPG, PNG, and TIFF.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-3 max-w-md">
            {[
              {
                icon: <CreditCard className="w-4 h-4 text-sky-400" />,
                title: '1-Click PVC Card Auto-Fit on A4',
                desc: 'Duplex front/back mirror alignment, margins & CR80 crop marks',
              },
              {
                icon: <FileCheck2 className="w-4 h-4 text-emerald-400" />,
                title: 'Smart Auto-Crop & Multi-Size Export',
                desc: 'A4, Legal, 4×6, Passport, Custom DPI + PDF / Word / TIFF',
              },
              {
                icon: <Wand2 className="w-4 h-4 text-violet-400" />,
                title: 'Click-to-Erase Magic Eraser',
                desc: 'Automatic object detection & background color replacement',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3 p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.08]"
              >
                <div className="p-2 rounded-lg bg-white/[0.06] shrink-0">{item.icon}</div>
                <div>
                  <p className="text-sm font-semibold text-white">{item.title}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400 pt-8 border-t border-white/10">
          <span>SHA-256 Salted Session Security</span>
          <span className="font-mono text-slate-500">v2.6 Enterprise</span>
        </div>
      </div>

      {/* Right Login Form Panel */}
      <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-[430px] animate-fade-in">
          {/* Mobile Brand Header */}
          <div className="flex items-center gap-3 mb-8 lg:hidden">
            <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center">
              <Printer className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">{settings.companyName}</h1>
              <p className="text-[11px] font-medium text-blue-600 uppercase tracking-wide">
                Authorized Users Only
              </p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xl shadow-slate-200/60 p-7 sm:p-8">
            <div className="flex items-center gap-2.5 mb-2">
              <div className="p-2 rounded-lg bg-blue-50 text-blue-600 border border-blue-100">
                <Lock className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                Authorized User Portal
              </span>
            </div>

            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Sign in to continue</h2>
            <p className="text-xs text-slate-500 mt-1">
              Unregistered access is strictly prohibited. Accounts must be provisioned by an Admin.
            </p>

            {error && (
              <div className="mt-4 flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">{error}</p>
                  {failedCount >= 3 && (
                    <p className="text-[11px] text-rose-600 mt-0.5">
                      Repeated unauthorized attempts are logged in the Admin Security Audit Trail.
                    </p>
                  )}
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Authorized Username or Email
                </label>
                <input
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="admin@printstudio.local"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-0.5">
                <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Keep session active</span>
                </label>
                <span className="text-[11px] text-slate-400">No public sign-up</span>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm shadow-blue-600/20 transition-all disabled:opacity-60 cursor-pointer"
              >
                {loading ? (
                  <span>Verifying credentials…</span>
                ) : (
                  <>
                    <span>Sign In Securely</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            {/* Quick Authorized Demo Accounts Accordion */}
            <div className="mt-6 pt-5 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowDemo((s) => !s)}
                className="w-full flex items-center justify-between text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                  Pre-Authorized Demo Accounts
                </span>
                {showDemo ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {showDemo && (
                <div className="mt-3 space-y-2">
                  {[
                    {
                      role: 'Super Admin',
                      badge: 'Full Control',
                      badgeCls: 'bg-blue-50 text-blue-700 border-blue-200',
                      user: 'admin',
                      pass: 'Admin@123',
                    },
                    {
                      role: 'Print Operator',
                      badge: 'Print + Eraser',
                      badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                      user: 'operator',
                      pass: 'Operator@123',
                    },
                    {
                      role: 'Demo Trial User',
                      badge: '5 Uses Limit',
                      badgeCls: 'bg-amber-50 text-amber-800 border-amber-200',
                      user: 'demo',
                      pass: 'Demo@123',
                    },
                    {
                      role: 'Staff Viewer',
                      badge: 'Restricted',
                      badgeCls: 'bg-slate-100 text-slate-600 border-slate-200',
                      user: 'viewer',
                      pass: 'Viewer@123',
                    },
                  ].map((acct) => (
                    <button
                      key={acct.user}
                      type="button"
                      onClick={() => quickFill(acct.user, acct.pass)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 text-left transition-all cursor-pointer"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-800">{acct.role}</span>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${acct.badgeCls}`}
                          >
                            {acct.badge}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                          {acct.user} / {acct.pass}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold text-blue-600">Fill</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <p className="text-center text-[11px] text-slate-400 mt-5">
            Protected by role-based access control (RBAC). All print jobs &amp; login attempts are audited.
            for more Details Contact Muniyappan R, Mobile : +91 9952650870, 9962650870, 9092650870.
          </p>
        </div>
      </div>
    </div>
  );
};
