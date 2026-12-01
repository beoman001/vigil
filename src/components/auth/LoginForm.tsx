'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, IdCard, Loader2, Lock, Mail } from 'lucide-react';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { VigilLogo } from '@/components/ui/VigilLogo';

interface LoginFormProps {
  initialTab: 'driver' | 'admin';
}

export function LoginForm({ initialTab }: LoginFormProps) {
  const router = useRouter();
  const [tab, setTab] = useState<'driver' | 'admin'>(initialTab);
  const [driverId, setDriverId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const endpoint =
        tab === 'driver' ? '/api/auth/driver-login' : '/api/auth/admin-login';
      const payload =
        tab === 'driver'
          ? { driverId: driverId.trim().toUpperCase(), password }
          : { email: email.trim().toLowerCase(), password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || `Authentication failed (HTTP ${res.status})`);
        setLoading(false);
        return;
      }

      router.push(data?.redirectTo || (tab === 'driver' ? '/drive' : '/admin'));
      router.refresh();
    } catch {
      setError('Network error while signing in. Please try again.');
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
          <VigilLogo size="lg" subtitle="Secure Access Portal" />
        </div>

        <GlassPanel glow className="p-6 sm:p-8">
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-white/10 bg-vigil-surface p-1">
            <button
              type="button"
              onClick={() => {
                setTab('driver');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-md py-2 text-sm font-medium transition ${
                tab === 'driver'
                  ? 'bg-vigil-cyan text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <IdCard className="h-4 w-4" />
              Driver
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('admin');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-md py-2 text-sm font-medium transition ${
                tab === 'admin'
                  ? 'bg-vigil-cyan text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Mail className="h-4 w-4" />
              Fleet Admin
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {tab === 'driver' ? (
              <div>
                <label
                  htmlFor="driver-id"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-400"
                >
                  Driver ID
                </label>
                <div className="relative mt-1.5">
                  <IdCard className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="driver-id"
                    type="text"
                    required
                    autoComplete="username"
                    placeholder="VGL-0001"
                    value={driverId}
                    onChange={(e) => setDriverId(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-vigil-surface py-2.5 pl-10 pr-3 font-mono text-sm uppercase text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none focus:ring-1 focus:ring-vigil-cyan"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="admin-email"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-400"
                >
                  Administrator Email
                </label>
                <div className="relative mt-1.5">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="admin-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="admin@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-vigil-surface py-2.5 pl-10 pr-3 text-sm text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none focus:ring-1 focus:ring-vigil-cyan"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium uppercase tracking-wider text-slate-400"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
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
              {tab === 'driver' ? 'Sign In as Driver' : 'Sign In to Fleet Command'}
            </button>

            <div className="flex justify-end">
              <Link
                href="/forgot-password"
                className="text-xs text-slate-400 transition hover:text-vigil-cyan"
              >
                Forgot password?
              </Link>
            </div>
          </form>

          <div className="mt-6 border-t border-white/10 pt-4 text-center text-xs text-slate-400">
            Setting up a new fleet?{' '}
            <Link href="/register" className="font-medium text-vigil-cyan hover:underline">
              Register Company &amp; Admin
            </Link>
          </div>
        </GlassPanel>
      </div>
    </div>
  );
}
