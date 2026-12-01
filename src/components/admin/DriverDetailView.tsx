'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ArrowLeft,
  Clock,
  LockOpen,
  MapPin,
  ShieldAlert,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { VigilLogo } from '@/components/ui/VigilLogo';
import type { ReplayPoint } from './RouteReplayMap';
import type { LockoutRecord, SafetyEvent, Trip } from '@/types/domain';

const RouteReplayMap = dynamic(() => import('./RouteReplayMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-72 items-center justify-center rounded-xl border border-white/10 bg-vigil-surface text-xs text-slate-400">
      Loading route replay map...
    </div>
  ),
});

interface DriverDetailPayload {
  driver: {
    id: string;
    driver_id: string;
    full_name: string;
    is_active: boolean;
    lockout_until: string | null;
    last_seen_at: string | null;
  };
  trips: Trip[];
  routesByTrip: Record<string, ReplayPoint[]>;
  stateBreakdown: Array<{ name: string; value: number; color: string }>;
  speedDistribution: Array<{ range: string; count: number }>;
  safetyTrend: Array<{ date: string; alertness: number; points: number }>;
  events: SafetyEvent[];
  shifts: Array<{
    id: string;
    started_at: string;
    ended_at: string | null;
    driving_seconds: number;
    rest_hours_since_prev: number | null;
  }>;
  lockouts: LockoutRecord[];
}

export function DriverDetailView({
  driverUuid,
  companyName,
}: {
  driverUuid: string;
  companyName: string;
}) {
  const [data, setData] = useState<DriverDetailPayload | null>(null);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/drivers/${driverUuid}/detail`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        setError('Unable to load driver telemetry records.');
        return;
      }
      const payload = (await res.json()) as DriverDetailPayload;
      setData(payload);
      if (!selectedTripId && payload.trips.length > 0) {
        setSelectedTripId(payload.trips[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [driverUuid, selectedTripId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function handleOverrideLockout() {
    await fetch(`/api/admin/drivers/${driverUuid}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'override_lockout',
        reason: 'Override from Driver Detail View',
      }),
    });
    await loadDetail();
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-vigil-bg text-sm text-slate-400">
        Loading driver profile &amp; telemetry...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-vigil-bg text-sm text-rose-300">
        <p>{error || 'Driver not found'}</p>
        <Link href="/admin" className="text-vigil-cyan hover:underline">
          Back to Fleet Command Center
        </Link>
      </div>
    );
  }

  const isLocked =
    data.driver.lockout_until &&
    new Date(data.driver.lockout_until).getTime() > Date.now();
  const replayPoints = selectedTripId ? data.routesByTrip[selectedTripId] ?? [] : [];

  return (
    <div className="min-h-screen bg-vigil-bg text-slate-100">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-vigil-bg/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <VigilLogo href="/admin" size="sm" subtitle={companyName} />
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-300 hover:border-vigil-cyan/40"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Fleet
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <span className="rounded border border-vigil-cyan/30 bg-vigil-cyan/10 px-2.5 py-1 font-mono text-xs font-semibold text-vigil-cyan">
              {data.driver.driver_id}
            </span>
            <span className="text-sm font-semibold text-white">{data.driver.full_name}</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {isLocked && (
          <GlassPanel className="flex flex-wrap items-center justify-between gap-4 border-vigil-sleeping/50 bg-vigil-sleeping/15 p-4">
            <div className="flex items-center gap-3 text-sm text-rose-100">
              <ShieldAlert className="h-5 w-5 text-vigil-sleeping" />
              <span>
                Driver locked until {new Date(data.driver.lockout_until!).toLocaleString()}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleOverrideLockout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-vigil-sleeping/50 bg-vigil-bg/80 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-vigil-sleeping/30"
            >
              <LockOpen className="h-3.5 w-3.5" />
              Override Lockout
            </button>
          </GlassPanel>
        )}

        {/* CHARTS ROW */}
        <div className="grid gap-5 lg:grid-cols-3">
          <GlassPanel className="p-5">
            <h2 className="text-sm font-semibold text-white">Alertness Trend (Recent Trips)</h2>
            <div className="mt-4 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.safetyTrend}>
                  <CartesianGrid stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="date" stroke="#64748B" fontSize={11} />
                  <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      background: '#0D1422',
                      border: '1px solid rgba(255,255,255,0.1)',
                      fontSize: 12,
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="alertness"
                    stroke="#22D3EE"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </GlassPanel>

          <GlassPanel className="p-5">
            <h2 className="text-sm font-semibold text-white">State-Time Distribution (min)</h2>
            <div className="mt-4 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.stateBreakdown}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={78}
                    paddingAngle={3}
                  >
                    {data.stateBreakdown.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      background: '#0D1422',
                      border: '1px solid rgba(255,255,255,0.1)',
                      fontSize: 12,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </GlassPanel>

          <GlassPanel className="p-5">
            <h2 className="text-sm font-semibold text-white">Speed Distribution</h2>
            <div className="mt-4 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.speedDistribution}>
                  <CartesianGrid stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="range" stroke="#64748B" fontSize={10} />
                  <YAxis stroke="#64748B" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      background: '#0D1422',
                      border: '1px solid rgba(255,255,255,0.1)',
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="count" fill="#22D3EE" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlassPanel>
        </div>

        {/* ROUTE REPLAY & TRIP LIST */}
        <div className="grid gap-5 lg:grid-cols-12">
          <GlassPanel className="p-5 lg:col-span-7">
            <div className="mb-3 flex items-center gap-2">
              <MapPin className="h-4 w-4 text-vigil-cyan" />
              <h2 className="text-sm font-semibold text-white">Historical Route Replay</h2>
            </div>
            <RouteReplayMap points={replayPoints} />
          </GlassPanel>

          <GlassPanel className="p-5 lg:col-span-5">
            <h2 className="text-sm font-semibold text-white">Trip History</h2>
            <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
              {data.trips.length === 0 ? (
                <p className="text-xs text-slate-400">No trips recorded.</p>
              ) : (
                data.trips.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTripId(t.id)}
                    className={`w-full rounded-lg border p-3 text-left text-xs transition ${
                      selectedTripId === t.id
                        ? 'border-vigil-cyan bg-vigil-cyan/10'
                        : 'border-white/10 bg-vigil-surface/70 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-vigil-cyan">{t.mode.toUpperCase()}</span>
                      <span className="text-slate-400">
                        {new Date(t.started_at).toLocaleString()}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-slate-200">
                      <span>{Number(t.distance_km).toFixed(2)} km</span>
                      <span>Alert: {Number(t.avg_alertness).toFixed(1)}</span>
                      <span className="text-vigil-alert">{t.points_earned} pts</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </GlassPanel>
        </div>

        {/* EVENT TIMELINE, SHIFTS/REST, LOCKOUT HISTORY */}
        <div className="grid gap-5 lg:grid-cols-3">
          <GlassPanel className="p-5">
            <h2 className="text-sm font-semibold text-white">Event Timeline</h2>
            <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1 text-xs">
              {data.events.length === 0 ? (
                <p className="text-slate-400">No events recorded.</p>
              ) : (
                data.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-lg border border-white/10 bg-vigil-surface/70 p-2.5"
                  >
                    <div className="flex justify-between font-mono text-[10px] text-slate-400">
                      <span className="uppercase text-vigil-cyan">{ev.event_type}</span>
                      <span>{new Date(ev.created_at).toLocaleString()}</span>
                    </div>
                    <p className="mt-1 text-slate-200">{ev.message}</p>
                  </div>
                ))
              )}
            </div>
          </GlassPanel>

          <GlassPanel className="p-5">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-vigil-cyan" />
              <h2 className="text-sm font-semibold text-white">Rest &amp; Work-Hour History</h2>
            </div>
            <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1 text-xs font-mono">
              {data.shifts.length === 0 ? (
                <p className="font-sans text-slate-400">No shift records yet.</p>
              ) : (
                data.shifts.map((sh) => (
                  <div
                    key={sh.id}
                    className="rounded-lg border border-white/10 bg-vigil-surface/70 p-2.5"
                  >
                    <div className="text-slate-300">
                      {new Date(sh.started_at).toLocaleString()}
                    </div>
                    <div className="mt-1 flex justify-between text-slate-400">
                      <span>Drive: {(sh.driving_seconds / 3600).toFixed(2)}h</span>
                      <span
                        className={
                          sh.rest_hours_since_prev !== null && sh.rest_hours_since_prev < 8
                            ? 'text-vigil-drowsy'
                            : 'text-vigil-alert'
                        }
                      >
                        Rest:{' '}
                        {sh.rest_hours_since_prev !== null
                          ? `${Number(sh.rest_hours_since_prev).toFixed(1)}h`
                          : 'First shift'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </GlassPanel>

          <GlassPanel className="p-5">
            <h2 className="text-sm font-semibold text-white">Lockout History</h2>
            <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1 text-xs">
              {data.lockouts.length === 0 ? (
                <p className="text-slate-400">No safety lockouts recorded.</p>
              ) : (
                data.lockouts.map((lk) => (
                  <div
                    key={lk.id}
                    className="rounded-lg border border-vigil-sleeping/30 bg-vigil-sleeping/10 p-2.5"
                  >
                    <div className="font-mono text-[10px] text-rose-200">
                      Locked: {new Date(lk.locked_at).toLocaleString()}
                    </div>
                    <p className="mt-1 text-slate-200">{lk.reason}</p>
                    {lk.overridden_at && (
                      <p className="mt-1 font-mono text-[10px] text-vigil-alert">
                        Overridden at {new Date(lk.overridden_at).toLocaleString()}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </GlassPanel>
        </div>
      </main>
    </div>
  );
}
