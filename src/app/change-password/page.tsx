'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, KeyRound, Loader2, Lock } from 'lucide-react';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { VigilLogo } from '@/components/ui/VigilLogo';

export default function ChangePasswordPage() {
  const router = useRouter();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to update password');
        setLoading(false);
        return;
      }

      router.push(data.redirectTo || '/drive');
      router.refresh();
    } catch {
      setError('Network error while updating password.');
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-vigil-bg px-4 py-12">
      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <VigilLogo size="lg" subtitle="Security Update Required" />
        </div>

        <GlassPanel glow className="p-6 sm:p-8">
          <div className="flex items-center gap-2.5 text-vigil-cyan">
            <KeyRound className="h-5 w-5" />
            <h1 className="text-lg font-semibold text-white">Set Your Personal Password</h1>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            You signed in with a single-use temporary password. Set a new private password before
            starting a trip.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="new-password"
                className="block text-xs font-medium uppercase tracking-wider text-slate-400"
              >
                New Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="new-password"
                  type="password"
                  required
                  minLength={8}
                  placeholder="Min 8 chars, upper, lower & digit"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-vigil-surface py-2.5 pl-10 pr-3 text-sm text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none focus:ring-1 focus:ring-vigil-cyan"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="block text-xs font-medium uppercase tracking-wider text-slate-400"
              >
                Confirm New Password
              </label>
              <div className="relative mt-1.5">
                <CheckCircle2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="confirm-password"
                  type="password"
                  required
                  minLength={8}
                  placeholder="Re-enter new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-vigil-surface py-2.5 pl-10 pr-3 text-sm text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none focus:ring-1 focus:ring-vigil-cyan"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-vigil-sleeping/40 bg-vigil-sleeping/10 p-3 text-xs text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-vigil-sleeping" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-vigil-cyan py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Update Password &amp; Continue
            </button>
          </form>
        </GlassPanel>
      </div>
    </div>
  );
}
