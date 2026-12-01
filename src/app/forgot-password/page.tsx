'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, CheckCircle2, IdCard, Loader2, Mail } from 'lucide-react';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { VigilLogo } from '@/components/ui/VigilLogo';

export default function ForgotPasswordPage() {
  const [mode, setMode] = useState<'driver' | 'admin'>('driver');
  const [driverId, setDriverId] = useState('');
  const [note, setNote] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const payload =
        mode === 'driver'
          ? { mode: 'driver', driverId: driverId.trim().toUpperCase(), note: note.trim() }
          : { mode: 'admin', email: email.trim().toLowerCase() };

      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || `Request failed (HTTP ${res.status})`);
        setLoading(false);
        return;
      }

      setSuccessMsg(data?.message || 'Reset request submitted.');
    } catch {
      setError('Unable to reach server. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-vigil-bg px-4 py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-1/2 h-[380px] w-[580px] -translate-x-1/2 rounded-full bg-vigil-cyan/10 blur-[130px]"
      />

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <VigilLogo size="lg" subtitle="Password Recovery" />
        </div>

        <GlassPanel glow className="p-6 sm:p-8">
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-white/10 bg-vigil-surface p-1">
            <button
              type="button"
              onClick={() => {
                setMode('driver');
                setError(null);
                setSuccessMsg(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-md py-2 text-sm font-medium transition ${
                mode === 'driver'
                  ? 'bg-vigil-cyan text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <IdCard className="h-4 w-4" />
              Driver Reset
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('admin');
                setError(null);
                setSuccessMsg(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-md py-2 text-sm font-medium transition ${
                mode === 'admin'
                  ? 'bg-vigil-cyan text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Mail className="h-4 w-4" />
              Admin Reset
            </button>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-slate-400">
            {mode === 'driver'
              ? 'Drivers do not use personal emails. Submit your Driver ID to notify your Fleet Administrator to issue a one-time temporary password.'
              : 'Enter your Fleet Administrator email to receive a secure password recovery link.'}
          </p>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {mode === 'driver' ? (
              <>
                <div>
                  <label
                    htmlFor="reset-driver-id"
                    className="block text-xs font-medium uppercase tracking-wider text-slate-400"
                  >
                    Driver ID
                  </label>
                  <input
                    id="reset-driver-id"
                    type="text"
                    required
                    placeholder="VGL-0001"
                    value={driverId}
                    onChange={(e) => setDriverId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-white/10 bg-vigil-surface px-3 py-2.5 font-mono text-sm uppercase text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none focus:ring-1 focus:ring-vigil-cyan"
                  />
                </div>
                <div>
                  <label
                    htmlFor="reset-note"
                    className="block text-xs font-medium uppercase tracking-wider text-slate-400"
                  >
                    Optional Note for Fleet Admin
                  </label>
                  <input
                    id="reset-note"
                    type="text"
                    maxLength={240}
                    placeholder="e.g., Shift supervisor verified identity"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-white/10 bg-vigil-surface px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none focus:ring-1 focus:ring-vigil-cyan"
                  />
                </div>
              </>
            ) : (
              <div>
                <label
                  htmlFor="reset-admin-email"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-400"
                >
                  Administrator Email
                </label>
                <input
                  id="reset-admin-email"
                  type="email"
                  required
                  placeholder="admin@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-white/10 bg-vigil-surface px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none focus:ring-1 focus:ring-vigil-cyan"
                />
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-vigil-sleeping/40 bg-vigil-sleeping/10 p-3 text-xs text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-vigil-sleeping" />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-vigil-alert/40 bg-vigil-alert/10 p-3 text-xs text-emerald-200"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-vigil-alert" />
                <span>{successMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-vigil-cyan py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:opacity-60"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === 'driver' ? 'Notify Fleet Administrator' : 'Send Recovery Email'}
            </button>
          </form>

          <div className="mt-6 border-t border-white/10 pt-4 text-center text-xs">
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-slate-300 hover:text-vigil-cyan"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Sign In
            </Link>
          </div>
        </GlassPanel>
      </div>
    </div>
  );
}
