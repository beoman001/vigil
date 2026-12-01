'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, Building2, Loader2, Lock, Mail, User } from 'lucide-react';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { VigilLogo } from '@/components/ui/VigilLogo';

export default function RegisterPage() {
  const router = useRouter();
  const [companyName, setCompanyName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName,
          fullName,
          email,
          password,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || `Registration failed (HTTP ${res.status})`);
        setLoading(false);
        return;
      }

      router.push(data?.redirectTo || '/admin');
      router.refresh();
    } catch {
      setError('Network error while registering. Please try again.');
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
          <VigilLogo size="lg" subtitle="Fleet Registration" />
        </div>

        <GlassPanel glow className="p-6 sm:p-8">
          <h1 className="text-lg font-semibold text-white">Create Fleet Organization</h1>
          <p className="mt-1 text-xs text-slate-400">
            Register an isolated company workspace and primary Fleet Administrator account.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="company-name"
                className="block text-xs font-medium uppercase tracking-wider text-slate-400"
              >
                Company Name
              </label>
              <div className="relative mt-1.5">
                <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="company-name"
                  type="text"
                  required
                  placeholder="Apex Logistics"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-vigil-surface py-2.5 pl-10 pr-3 text-sm text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none focus:ring-1 focus:ring-vigil-cyan"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-name"
                className="block text-xs font-medium uppercase tracking-wider text-slate-400"
              >
                Administrator Full Name
              </label>
              <div className="relative mt-1.5">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="admin-name"
                  type="text"
                  required
                  placeholder="Elena Vance"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-vigil-surface py-2.5 pl-10 pr-3 text-sm text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none focus:ring-1 focus:ring-vigil-cyan"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="reg-email"
                className="block text-xs font-medium uppercase tracking-wider text-slate-400"
              >
                Work Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="reg-email"
                  type="email"
                  required
                  placeholder="elena@apexlogistics.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-vigil-surface py-2.5 pl-10 pr-3 text-sm text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none focus:ring-1 focus:ring-vigil-cyan"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="reg-password"
                className="block text-xs font-medium uppercase tracking-wider text-slate-400"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="reg-password"
                  type="password"
                  required
                  placeholder="Min 8 chars, upper, lower & number"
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
              Create Fleet Workspace
            </button>
          </form>

          <div className="mt-6 border-t border-white/10 pt-4 text-center text-xs text-slate-400">
            Already registered?{' '}
            <Link href="/login?tab=admin" className="font-medium text-vigil-cyan hover:underline">
              Sign In
            </Link>
          </div>
        </GlassPanel>
      </div>
    </div>
  );
}
