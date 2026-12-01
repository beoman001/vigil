'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, KeyRound, Loader2, Lock } from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { isSupabaseConfigured } from '@/lib/supabase/env';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { VigilLogo } from '@/components/ui/VigilLogo';

export default function ResetPasswordPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function verifyRecovery() {
      if (!isSupabaseConfigured()) {
        setSessionError('Database configuration is missing.');
        return;
      }
      const supabase = createSupabaseBrowserClient();
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');

      if (code) {
        const { error: exErr } = await supabase.auth.exchangeCodeForSession(code);
        if (exErr) {
          setSessionError('Recovery link is invalid or expired. Please request a new reset email.');
          return;
        }
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setSessionError('No active recovery session found. Open the reset link from your email.');
        return;
      }
      setReady(true);
    }

    void verifyRecovery();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || 'Unable to reset password');
        setLoading(false);
        return;
      }

      router.push(data?.redirectTo || '/admin');
      router.refresh();
    } catch {
      setError('Network error updating password.');
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-vigil-bg px-4 py-12">
      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <VigilLogo size="lg" subtitle="Reset Password" />
        </div>

        <GlassPanel glow className="p-6 sm:p-8">
          <div className="flex items-center gap-2 text-vigil-cyan">
            <KeyRound className="h-5 w-5" />
            <h1 className="text-lg font-semibold text-white">Choose a New Password</h1>
          </div>

          {sessionError ? (
            <div className="mt-5 space-y-4">
              <div className="flex items-start gap-2 rounded-lg border border-vigil-sleeping/40 bg-vigil-sleeping/10 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-vigil-sleeping" />
                <span>{sessionError}</span>
              </div>
              <Link
                href="/forgot-password"
                className="block text-center text-xs font-medium text-vigil-cyan hover:underline"
              >
                Request a new password reset
              </Link>
            </div>
          ) : !ready ? (
            <div className="mt-6 flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-vigil-cyan" />
              Verifying recovery token...
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-slate-400">
                  New Password
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    placeholder="Min 8 chars, upper, lower & digit"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-vigil-surface py-2.5 pl-10 pr-3 text-sm text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-slate-400">
                  Confirm Password
                </label>
                <div className="relative mt-1.5">
                  <CheckCircle2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    placeholder="Re-enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-vigil-surface py-2.5 pl-10 pr-3 text-sm text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none"
                  />
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-lg border border-vigil-sleeping/40 bg-vigil-sleeping/10 p-3 text-xs text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-vigil-sleeping" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-vigil-cyan py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-60"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Save New Password
              </button>
            </form>
          )}
        </GlassPanel>
      </div>
    </div>
  );
}
