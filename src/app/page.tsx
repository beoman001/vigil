import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  Cpu,
  Eye,
  Lock,
  MapPin,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { VigilLogo } from '@/components/ui/VigilLogo';
import { GlassPanel } from '@/components/ui/GlassPanel';

export default function HomePage() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-vigil-bg">
      {/* Subtle ambient cyan radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[480px] w-[780px] -translate-x-1/2 rounded-full bg-vigil-cyan/10 blur-[140px]"
      />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <VigilLogo subtitle="Fleet Safety Intelligence" />
        <nav className="flex items-center gap-3">
          <Link
            href="/login"
            className="rounded-lg border border-white/10 bg-white/[0.04] px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-vigil-cyan/40 hover:text-white"
          >
            Sign In
          </Link>
          <Link
            href="/register"
            className="rounded-lg bg-vigil-cyan px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300"
          >
            Create Fleet
          </Link>
        </nav>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-6 pb-20 pt-12">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-vigil-cyan/25 bg-vigil-cyan/10 px-3 py-1 text-xs font-medium tracking-wide text-vigil-cyan">
            <Eye className="h-3.5 w-3.5" />
            On-Device Vision &middot; Zero Video Upload
          </div>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight text-white sm:text-5xl lg:text-6xl">
            See the risk. Prevent the danger. Protect every journey.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-400 sm:text-lg">
            VIGIL evaluates driver alertness locally in real time using MediaPipe face landmark
            metrics, supports interactive WASD simulator training and authorized GPS trip logging,
            and equips fleet administrators with live safety intelligence.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link
              href="/login?tab=driver"
              className="inline-flex items-center gap-2 rounded-lg bg-vigil-cyan px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300"
            >
              Driver Console
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login?tab=admin"
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-5 py-3 text-sm font-medium text-slate-100 transition hover:border-vigil-cyan/40"
            >
              Fleet Command Center
            </Link>
          </div>
        </div>

        <section className="mt-16 grid gap-5 md:grid-cols-3">
          <GlassPanel className="p-6">
            <Cpu className="h-5 w-5 text-vigil-cyan" />
            <h2 className="mt-4 text-base font-semibold text-white">Local-Only Computer Vision</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              EAR, MAR, timestamp-weighted PERCLOS, and 3D head pose run strictly in-browser. No
              camera frames, meshes, or matrices ever leave the device.
            </p>
          </GlassPanel>

          <GlassPanel className="p-6">
            <Activity className="h-5 w-5 text-vigil-alert" />
            <h2 className="mt-4 text-base font-semibold text-white">Simulator &amp; GPS Modes</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Train with a 2D WASD Canvas vehicle simulator or record authorized real-world GPS
              journeys with offline telemetry buffering.
            </p>
          </GlassPanel>

          <GlassPanel className="p-6">
            <Lock className="h-5 w-5 text-vigil-drowsy" />
            <h2 className="mt-4 text-base font-semibold text-white">
              Persistent Safety Lockouts
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Multi-stage escalation triggers audio/visual advisories and enforces server-verified
              rest lockouts when severe sleep indicators occur.
            </p>
          </GlassPanel>
        </section>

        <GlassPanel className="mt-10 flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-vigil-distracted" />
            <div className="text-xs leading-relaxed text-slate-400">
              <span className="font-semibold text-slate-200">Safety &amp; Regulatory Notice:</span>{' '}
              VIGIL provides advisory driver alertness warnings only. It never connects to or
              controls physical vehicle electronics, and is not a medical diagnostic device or a
              replacement for mandatory driver rest regulations.
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3 text-xs font-mono text-slate-400">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-vigil-cyan" /> GPS Consent
            </span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-vigil-alert" /> RLS Isolated
            </span>
          </div>
        </GlassPanel>
      </main>
    </div>
  );
}
