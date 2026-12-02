'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  LockOpen,
  LogOut,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import type {
  Company,
  CompanySettings,
  DriverAlertState,
  Profile,
  SafetyTier,
} from '@/types/domain';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { isSupabaseConfigured } from '@/lib/supabase/env';
import { VigilLogo } from '@/components/ui/VigilLogo';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { StateBadge, TierBadge } from '@/components/ui/StateBadge';

const FleetMap = dynamic(() => import('./FleetMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[380px] items-center justify-center rounded-xl border border-white/10 bg-vigil-surface text-xs text-slate-400">
      Loading dark fleet map...
    </div>
  ),
});

interface AdminDriverRow {
  id: string;
  driverId: string | null;
  fullName: string;
  isActive: boolean;
  mustChangePassword: boolean;
  lockoutUntil: string | null;
  status: 'active_trip' | 'online' | 'locked' | 'deactivated' | 'offline';
  currentState: DriverAlertState;
  currentSpeed: number;
  currentAlertness: number;
  latitude: number | null;
  longitude: number | null;
  isSimulatedCoords: boolean;
  activeTripId: string | null;
  activeRoute: Array<[number, number]>;
  drivingHoursTotal: number;
  tripCount: number;
  avgSpeed: number;
  maxSpeed: number;
  sleepEvents: number;
  safetyScore: number | null;
  tier: SafetyTier;
  eligible: boolean;
  workFlags: {
    lessThan8hRest: boolean;
    overDailyLimit: boolean;
    overWeeklyLimit: boolean;
    dailyDriveHours: number;
    weeklyDriveHours: number;
  };
}

interface AdminOverviewData {
  company: Company;
  settings: CompanySettings;
  kpis: {
    driversOnline: number;
    totalDrivers: number;
    tripsToday: number;
    sleepEventsToday: number;
    avgFleetSafetyScore: number | null;
  };
  drivers: AdminDriverRow[];
  recentEvents: Array<{
    id: string;
    driver_id: string;
    driver_code: string;
    driver_name: string;
    event_type: string;
    severity: 'info' | 'warning' | 'critical';
    message: string;
    created_at: string;
  }>;
}

interface LeaderboardRow {
  id: string;
  driver_id: string;
  driver_code: string;
  full_name: string;
  driving_hours: number;
  eligible: boolean;
  safety_score: number | null;
  tier: SafetyTier;
  total_points: number;
  trip_count: number;
  sleep_events: number;
  suggested_bonus_usd: number;
}

type AdminTab = 'overview' | 'management' | 'leaderboard' | 'settings';
type SortField = 'driverId' | 'fullName' | 'currentSpeed' | 'drivingHoursTotal' | 'sleepEvents' | 'safetyScore';

function currentMonthKey() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function AdminDashboard({
  adminProfile,
  initialCompany,
  initialSettings,
}: {
  adminProfile: Profile;
  initialCompany: Company;
  initialSettings: CompanySettings;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  // Driver table filters, sort, pagination
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sortField, setSortField] = useState<SortField>('driverId');
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const pageSize = 8;

  // Driver management state
  const [newDriverName, setNewDriverName] = useState('');
  const [creatingDriver, setCreatingDriver] = useState(false);
  const [mgmtError, setMgmtError] = useState<string | null>(null);
  const [oneTimeReveal, setOneTimeReveal] = useState<{
    driverId: string;
    fullName: string;
    temporaryPassword: string;
    mode: 'created' | 'reset';
  } | null>(null);
  const [copiedPw, setCopiedPw] = useState(false);

  // Leaderboard state
  const [monthKey, setMonthKey] = useState(currentMonthKey);
  const [leaderboard, setLeaderboard] = useState<{
    rows: LeaderboardRow[];
    driverOfTheMonth: LeaderboardRow | null;
    needsAttention: LeaderboardRow[];
  }>({ rows: [], driverOfTheMonth: null, needsAttention: [] });
  const [recomputing, setRecomputing] = useState(false);

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<CompanySettings>(initialSettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as AdminOverviewData;
        setOverview(data);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLeaderboard = useCallback(async (month: string, signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/admin/leaderboard?month=${encodeURIComponent(month)}`, {
        cache: 'no-store',
        signal,
      });
      if (res.ok && !signal?.aborted) {
        const data = await res.json();
        if (data.monthKey === month) {
          setLeaderboard({
            rows: data.rows ?? [],
            driverOfTheMonth: data.driverOfTheMonth ?? null,
            needsAttention: data.needsAttention ?? [],
          });
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    const interval = setInterval(() => {
      void loadOverview();
    }, 15000);
    return () => clearInterval(interval);
  }, [loadOverview]);

  useEffect(() => {
    const controller = new AbortController();
    void loadLeaderboard(monthKey, controller.signal);
    return () => controller.abort();
  }, [monthKey, loadLeaderboard]);

  // Supabase Realtime alert feed subscription
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`vigil-company-${initialCompany.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'events',
          filter: `company_id=eq.${initialCompany.id}`,
        },
        () => {
          void loadOverview();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'trips',
          filter: `company_id=eq.${initialCompany.id}`,
        },
        () => {
          void loadOverview();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [initialCompany.id, loadOverview]);

  const filteredSortedDrivers = useMemo(() => {
    const list = overview?.drivers ?? [];
    const q = search.trim().toLowerCase();

    const filtered = list.filter((d) => {
      const matchesQuery =
        !q ||
        (d.driverId ?? '').toLowerCase().includes(q) ||
        d.fullName.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'all' || d.status === statusFilter;
      return matchesQuery && matchesStatus;
    });

    filtered.sort((a, b) => {
      let cmp = 0;
      if (sortField === 'driverId') {
        cmp = (a.driverId ?? '').localeCompare(b.driverId ?? '');
      } else if (sortField === 'fullName') {
        cmp = a.fullName.localeCompare(b.fullName);
      } else if (sortField === 'currentSpeed') {
        cmp = a.currentSpeed - b.currentSpeed;
      } else if (sortField === 'drivingHoursTotal') {
        cmp = a.drivingHoursTotal - b.drivingHoursTotal;
      } else if (sortField === 'sleepEvents') {
        cmp = a.sleepEvents - b.sleepEvents;
      } else if (sortField === 'safetyScore') {
        cmp = (a.safetyScore ?? -1) - (b.safetyScore ?? -1);
      }
      return sortAsc ? cmp : -cmp;
    });

    return filtered;
  }, [overview?.drivers, search, statusFilter, sortField, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredSortedDrivers.length / pageSize));
  const paginatedDrivers = filteredSortedDrivers.slice(
    (page - 1) * pageSize,
    page * pageSize
  );

  const restAndWorkViolations = useMemo(() => {
    return (overview?.drivers ?? []).filter(
      (d) =>
        d.workFlags.lessThan8hRest ||
        d.workFlags.overDailyLimit ||
        d.workFlags.overWeeklyLimit
    );
  }, [overview?.drivers]);

  function toggleSort(field: SortField) {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  }

  async function handleCreateDriver(e: React.FormEvent) {
    e.preventDefault();
    setMgmtError(null);
    setCreatingDriver(true);
    try {
      const res = await fetch('/api/admin/drivers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: newDriverName }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMgmtError(data.error || 'Failed to create driver');
        return;
      }
      setNewDriverName('');
      setOneTimeReveal({
        driverId: data.driver.driver_id,
        fullName: data.driver.full_name,
        temporaryPassword: data.temporaryPassword,
        mode: 'created',
      });
      setCopiedPw(false);
      await loadOverview();
    } finally {
      setCreatingDriver(false);
    }
  }

  async function handleDriverAction(
    driver: AdminDriverRow,
    action: 'reset_password' | 'deactivate' | 'reactivate' | 'override_lockout'
  ) {
    setMgmtError(null);
    const res = await fetch(`/api/admin/drivers/${driver.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMgmtError(data.error || 'Action failed');
      return;
    }

    if (action === 'reset_password' && data.temporaryPassword) {
      setOneTimeReveal({
        driverId: driver.driverId ?? '',
        fullName: driver.fullName,
        temporaryPassword: data.temporaryPassword,
        mode: 'reset',
      });
      setCopiedPw(false);
    }

    await loadOverview();
  }

  async function handleRecomputeScores() {
    setRecomputing(true);
    try {
      await fetch('/api/admin/leaderboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: monthKey }),
      });
      await Promise.all([loadLeaderboard(monthKey), loadOverview()]);
    } finally {
      setRecomputing(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsMsg(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          speed_limit_kmh: Number(settingsForm.speed_limit_kmh),
          ear_threshold: Number(settingsForm.ear_threshold),
          perclos_threshold: Number(settingsForm.perclos_threshold),
          lockout_duration_minutes: Number(settingsForm.lockout_duration_minutes),
          max_daily_driving_hours: Number(settingsForm.max_daily_driving_hours),
          retention_days: Number(settingsForm.retention_days),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSettingsMsg(data.error || 'Failed to save settings');
        return;
      }
      setSettingsForm(data.settings);
      setSettingsMsg('Company safety thresholds updated and audit logged.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login?tab=admin');
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-vigil-bg text-slate-100">
      {/* HEADER */}
      <header className="no-print sticky top-0 z-30 border-b border-white/10 bg-vigil-bg/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <VigilLogo href="/" size="sm" subtitle={initialCompany.name} />
            {initialCompany.is_demo && (
              <span className="rounded-full border border-amber-400/40 bg-amber-400/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-200">
                DEMO DATA
              </span>
            )}
          </div>

          <nav className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['overview', 'Command Center'],
                ['management', 'Drivers & Access'],
                ['leaderboard', 'Leaderboard & Reports'],
                ['settings', 'Settings'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  tab === key
                    ? 'bg-vigil-cyan text-slate-950'
                    : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 text-xs">
            <span className="hidden text-slate-400 md:inline">{adminProfile.full_name}</span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-slate-300 transition hover:border-rose-400/40 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* ONE-TIME TEMPORARY PASSWORD REVEAL */}
        {oneTimeReveal && (
          <GlassPanel glow className="no-print border-vigil-cyan/50 p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2 text-vigil-cyan">
                  <KeyRound className="h-4 w-4" />
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    {oneTimeReveal.mode === 'created'
                      ? 'New Driver Created — One-Time Credentials'
                      : 'Password Reset — One-Time Temporary Password'}
                  </span>
                </div>
                <p className="mt-1 text-sm text-white">
                  {oneTimeReveal.fullName} ({oneTimeReveal.driverId})
                </p>
                <p className="mt-1 text-xs text-amber-200">
                  Copy this temporary password now. VIGIL never stores plaintext passwords and
                  cannot retrieve it once dismissed.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <code className="rounded-lg border border-vigil-cyan/30 bg-vigil-surface px-4 py-2 font-mono text-sm font-semibold text-vigil-cyan">
                  {oneTimeReveal.temporaryPassword}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(oneTimeReveal.temporaryPassword);
                    setCopiedPw(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-xs text-white"
                >
                  {copiedPw ? <Check className="h-3.5 w-3.5 text-vigil-alert" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedPw ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => setOneTimeReveal(null)}
                  className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-400 hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </GlassPanel>
        )}

        {/* TAB: OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6">
            {/* KPI CARDS */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <GlassPanel className="p-5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Drivers Online</span>
                  <Users className="h-4 w-4 text-vigil-cyan" />
                </div>
                <div className="mt-2 font-mono text-3xl font-semibold text-white">
                  {overview?.kpis.driversOnline ?? 0}
                  <span className="ml-1.5 text-sm font-normal text-slate-500">
                    / {overview?.kpis.totalDrivers ?? 0}
                  </span>
                </div>
              </GlassPanel>

              <GlassPanel className="p-5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Trips Today</span>
                  <Activity className="h-4 w-4 text-vigil-alert" />
                </div>
                <div className="mt-2 font-mono text-3xl font-semibold text-white">
                  {overview?.kpis.tripsToday ?? 0}
                </div>
              </GlassPanel>

              <GlassPanel className="p-5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Sleep Events Today</span>
                  <ShieldAlert className="h-4 w-4 text-vigil-sleeping" />
                </div>
                <div className="mt-2 font-mono text-3xl font-semibold text-vigil-sleeping">
                  {overview?.kpis.sleepEventsToday ?? 0}
                </div>
              </GlassPanel>

              <GlassPanel className="p-5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Avg Fleet SafetyScore</span>
                  <Award className="h-4 w-4 text-vigil-cyan" />
                </div>
                <div className="mt-2 font-mono text-3xl font-semibold text-vigil-cyan">
                  {overview?.kpis.avgFleetSafetyScore !== null &&
                  overview?.kpis.avgFleetSafetyScore !== undefined
                    ? overview.kpis.avgFleetSafetyScore.toFixed(1)
                    : '—'}
                </div>
              </GlassPanel>
            </div>

            {/* FLEET MAP + REALTIME ALERT FEED */}
            <div className="grid gap-5 lg:grid-cols-12">
              <GlassPanel className="p-5 lg:col-span-8">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-white">Live Fleet Telemetry Map</h2>
                    <p className="text-xs text-slate-400">
                      State-colored driver positions &amp; active routes (Simulator &amp; GPS)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadOverview()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-slate-300 hover:border-vigil-cyan/40"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh
                  </button>
                </div>
                <FleetMap drivers={overview?.drivers ?? []} />
              </GlassPanel>

              <GlassPanel className="flex flex-col p-5 lg:col-span-4">
                <h2 className="text-sm font-semibold text-white">Realtime Alert Feed</h2>
                <p className="text-xs text-slate-400">
                  Drowsiness, sleeping, speeding, shifts &amp; lockouts
                </p>
                <div className="mt-3 max-h-[360px] flex-1 space-y-2 overflow-y-auto pr-1">
                  {loading && (
                    <div className="text-xs text-slate-400">Loading telemetry events...</div>
                  )}
                  {!loading && (overview?.recentEvents.length ?? 0) === 0 && (
                    <div className="rounded-lg border border-white/10 bg-vigil-surface/60 p-4 text-xs text-slate-400">
                      No safety events recorded yet.
                    </div>
                  )}
                  {(overview?.recentEvents ?? []).map((ev) => (
                    <div
                      key={ev.id}
                      className={`rounded-lg border p-3 text-xs ${
                        ev.severity === 'critical'
                          ? 'border-vigil-sleeping/40 bg-vigil-sleeping/10'
                          : ev.severity === 'warning'
                            ? 'border-vigil-drowsy/35 bg-vigil-drowsy/10'
                            : 'border-white/10 bg-vigil-surface/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-vigil-cyan">
                          {ev.driver_code}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {new Date(ev.created_at).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-200">{ev.message}</p>
                    </div>
                  ))}
                </div>
              </GlassPanel>
            </div>

            {/* REST AND WORK MONITOR */}
            {restAndWorkViolations.length > 0 && (
              <GlassPanel className="border-vigil-drowsy/40 bg-vigil-drowsy/10 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-orange-200">
                  <AlertTriangle className="h-4 w-4 text-vigil-drowsy" />
                  Rest &amp; Work Compliance Monitor ({restAndWorkViolations.length} flagged)
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {restAndWorkViolations.map((d) => (
                    <Link
                      key={d.id}
                      href={`/admin/drivers/${d.id}`}
                      className="inline-flex items-center gap-2 rounded-lg border border-vigil-drowsy/40 bg-vigil-bg/70 px-3 py-1.5 text-xs text-slate-200 hover:border-vigil-cyan"
                    >
                      <span className="font-mono text-vigil-cyan">{d.driverId}</span>
                      <span>{d.fullName}:</span>
                      {d.workFlags.lessThan8hRest && (
                        <span className="text-vigil-drowsy">&lt;8h rest</span>
                      )}
                      {d.workFlags.overDailyLimit && (
                        <span className="text-vigil-sleeping">
                          {d.workFlags.dailyDriveHours}h/day (&gt;9h)
                        </span>
                      )}
                      {d.workFlags.overWeeklyLimit && (
                        <span className="text-vigil-sleeping">
                          {d.workFlags.weeklyDriveHours}h/wk (&gt;56h)
                        </span>
                      )}
                    </Link>
                  ))}
                </div>
              </GlassPanel>
            )}

            {/* DRIVER TABLE */}
            <GlassPanel className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-white">Fleet Driver Roster</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search ID or name..."
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(1);
                      }}
                      className="rounded-lg border border-white/10 bg-vigil-surface py-1.5 pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none"
                    />
                  </div>
                  <select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      setPage(1);
                    }}
                    className="rounded-lg border border-white/10 bg-vigil-surface px-2.5 py-1.5 text-xs text-slate-200 focus:border-vigil-cyan focus:outline-none"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active_trip">Active Trip</option>
                    <option value="online">Online</option>
                    <option value="locked">Locked Out</option>
                    <option value="offline">Offline</option>
                    <option value="deactivated">Deactivated</option>
                  </select>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="py-2.5 pr-3">
                        <button type="button" onClick={() => toggleSort('driverId')} className="hover:text-white">
                          Driver ID
                        </button>
                      </th>
                      <th className="py-2.5 pr-3">
                        <button type="button" onClick={() => toggleSort('fullName')} className="hover:text-white">
                          Name
                        </button>
                      </th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 pr-3">
                        <button type="button" onClick={() => toggleSort('currentSpeed')} className="hover:text-white">
                          Speed
                        </button>
                      </th>
                      <th className="py-2.5 pr-3">
                        <button type="button" onClick={() => toggleSort('drivingHoursTotal')} className="hover:text-white">
                          Drive Time
                        </button>
                      </th>
                      <th className="py-2.5 pr-3">Trips</th>
                      <th className="py-2.5 pr-3">Avg / Max Spd</th>
                      <th className="py-2.5 pr-3">
                        <button type="button" onClick={() => toggleSort('sleepEvents')} className="hover:text-white">
                          Sleep Events
                        </button>
                      </th>
                      <th className="py-2.5 pr-3">
                        <button type="button" onClick={() => toggleSort('safetyScore')} className="hover:text-white">
                          SafetyScore
                        </button>
                      </th>
                      <th className="py-2.5 pr-3">Tier</th>
                      <th className="py-2.5 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {paginatedDrivers.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-8 text-center text-slate-400">
                          No drivers match the current filter.
                        </td>
                      </tr>
                    ) : (
                      paginatedDrivers.map((d) => (
                        <tr key={d.id} className="hover:bg-white/[0.02]">
                          <td className="py-2.5 pr-3 font-mono font-semibold text-vigil-cyan">
                            {d.driverId}
                          </td>
                          <td className="py-2.5 pr-3 font-medium text-white">{d.fullName}</td>
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase ${
                                  d.status === 'active_trip'
                                    ? 'bg-vigil-alert/15 text-vigil-alert'
                                    : d.status === 'locked'
                                      ? 'bg-vigil-sleeping/20 text-vigil-sleeping'
                                      : d.status === 'online'
                                        ? 'bg-vigil-cyan/15 text-vigil-cyan'
                                        : 'bg-white/10 text-slate-400'
                                }`}
                              >
                                {d.status.replace('_', ' ')}
                              </span>
                              {d.status === 'active_trip' && <StateBadge state={d.currentState} />}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-slate-200">
                            {Math.round(d.currentSpeed)} km/h
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-slate-200">
                            {d.drivingHoursTotal.toFixed(1)} h
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-slate-200">{d.tripCount}</td>
                          <td className="py-2.5 pr-3 font-mono text-slate-300">
                            {d.avgSpeed} / {d.maxSpeed}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-slate-200">{d.sleepEvents}</td>
                          <td className="py-2.5 pr-3 font-mono text-vigil-cyan">
                            {d.safetyScore !== null ? d.safetyScore.toFixed(1) : '—'}
                          </td>
                          <td className="py-2.5 pr-3">
                            <TierBadge tier={d.tier} />
                          </td>
                          <td className="py-2.5 text-right">
                            <Link
                              href={`/admin/drivers/${d.id}`}
                              className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-1 text-[11px] text-slate-200 hover:border-vigil-cyan/50 hover:text-vigil-cyan"
                            >
                              Inspect
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="mt-4 flex items-center justify-between text-xs text-slate-400">
                <span>
                  Page {page} of {totalPages} ({filteredSortedDrivers.length} drivers)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-white/10 p-1 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded border border-white/10 p-1 disabled:opacity-40"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </GlassPanel>
          </div>
        )}

        {/* TAB: DRIVERS & MANAGEMENT */}
        {tab === 'management' && (
          <div className="space-y-6">
            <GlassPanel className="p-6">
              <div className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-vigil-cyan" />
                <h2 className="text-base font-semibold text-white">Provision New Driver</h2>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Atomically assigns the next unique Driver ID (e.g. VGL-0001) and generates a
                single-use 12-character temporary password.
              </p>

              <form onSubmit={handleCreateDriver} className="mt-4 flex flex-wrap gap-3">
                <input
                  type="text"
                  required
                  minLength={2}
                  placeholder="Driver Full Name"
                  value={newDriverName}
                  onChange={(e) => setNewDriverName(e.target.value)}
                  className="min-w-[240px] flex-1 rounded-lg border border-white/10 bg-vigil-surface px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-vigil-cyan focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={creatingDriver}
                  className="inline-flex items-center gap-2 rounded-lg bg-vigil-cyan px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {creatingDriver ? 'Provisioning...' : 'Create Driver'}
                </button>
              </form>

              {mgmtError && (
                <p className="mt-3 text-xs text-vigil-sleeping">{mgmtError}</p>
              )}
            </GlassPanel>

            <GlassPanel className="p-6">
              <h3 className="text-sm font-semibold text-white">Driver Credentials &amp; Lockout Control</h3>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="py-2 pr-3">Driver ID</th>
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 pr-3">Account</th>
                      <th className="py-2 pr-3">Lockout</th>
                      <th className="py-2 text-right">Administrative Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {(overview?.drivers ?? []).map((d) => {
                      const locked =
                        d.lockoutUntil && new Date(d.lockoutUntil).getTime() > Date.now();
                      return (
                        <tr key={d.id}>
                          <td className="py-3 pr-3 font-mono font-semibold text-vigil-cyan">
                            {d.driverId}
                          </td>
                          <td className="py-3 pr-3 text-white">{d.fullName}</td>
                          <td className="py-3 pr-3">
                            {d.isActive ? (
                              <span className="text-vigil-alert">Active</span>
                            ) : (
                              <span className="text-slate-500">Deactivated</span>
                            )}
                            {d.mustChangePassword && (
                              <span className="ml-2 rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] text-amber-200">
                                Temp PW
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-3 font-mono">
                            {locked ? (
                              <span className="text-vigil-sleeping">
                                Until {new Date(d.lockoutUntil!).toLocaleTimeString()}
                              </span>
                            ) : (
                              <span className="text-slate-500">None</span>
                            )}
                          </td>
                          <td className="py-3 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => void handleDriverAction(d, 'reset_password')}
                                className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/[0.04] px-2.5 py-1 text-slate-200 hover:border-vigil-cyan/50"
                              >
                                <KeyRound className="h-3 w-3" />
                                Reset PW
                              </button>
                              {locked && (
                                <button
                                  type="button"
                                  onClick={() => void handleDriverAction(d, 'override_lockout')}
                                  className="inline-flex items-center gap-1 rounded border border-vigil-sleeping/40 bg-vigil-sleeping/15 px-2.5 py-1 text-rose-200 hover:bg-vigil-sleeping/25"
                                >
                                  <LockOpen className="h-3 w-3" />
                                  Override Lockout
                                </button>
                              )}
                              {d.isActive ? (
                                <button
                                  type="button"
                                  onClick={() => void handleDriverAction(d, 'deactivate')}
                                  className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/[0.04] px-2.5 py-1 text-slate-300 hover:border-rose-400/40"
                                >
                                  <UserX className="h-3 w-3" />
                                  Deactivate
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleDriverAction(d, 'reactivate')}
                                  className="inline-flex items-center gap-1 rounded border border-vigil-alert/40 bg-vigil-alert/15 px-2.5 py-1 text-vigil-alert"
                                >
                                  <UserCheck className="h-3 w-3" />
                                  Reactivate
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </GlassPanel>
          </div>
        )}

        {/* TAB: LEADERBOARD & REPORTS */}
        {tab === 'leaderboard' && (
          <div className="space-y-6">
            <div className="no-print flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <label className="text-xs font-medium text-slate-400">Reporting Month</label>
                <input
                  type="month"
                  value={monthKey}
                  onChange={(e) => setMonthKey(e.target.value)}
                  className="rounded-lg border border-white/10 bg-vigil-surface px-3 py-1.5 font-mono text-xs text-white"
                />
                <button
                  type="button"
                  disabled={recomputing}
                  onClick={() => void handleRecomputeScores()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-200 hover:border-vigil-cyan/50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${recomputing ? 'animate-spin' : ''}`} />
                  Recompute Scores
                </button>
              </div>

              <div className="flex items-center gap-2">
                <a
                  href={`/api/admin/reports/csv?month=${encodeURIComponent(monthKey)}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-vigil-cyan/40 bg-vigil-cyan/15 px-3 py-1.5 text-xs font-medium text-vigil-cyan hover:bg-vigil-cyan/25"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Monthly CSV
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-200 hover:border-white/25"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Printable PDF
                </button>
              </div>
            </div>

            {/* Spotlights */}
            <div className="grid gap-4 md:grid-cols-2">
              <GlassPanel glow className="p-5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
                  <Award className="h-4 w-4" />
                  Driver of the Month ({monthKey})
                </div>
                {leaderboard.driverOfTheMonth ? (
                  <div className="mt-3 flex items-center justify-between">
                    <div>
                      <div className="font-mono text-sm text-vigil-cyan">
                        {leaderboard.driverOfTheMonth.driver_code}
                      </div>
                      <div className="text-lg font-semibold text-white">
                        {leaderboard.driverOfTheMonth.full_name}
                      </div>
                      <div className="mt-1 text-xs text-slate-400">
                        {leaderboard.driverOfTheMonth.driving_hours.toFixed(1)}h driven &middot;{' '}
                        {leaderboard.driverOfTheMonth.total_points} pts
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-3xl font-semibold text-vigil-alert">
                        {leaderboard.driverOfTheMonth.safety_score?.toFixed(1)}
                      </div>
                      <TierBadge tier={leaderboard.driverOfTheMonth.tier} />
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-400">
                    No driver meets the 20-hour monthly eligibility threshold for {monthKey}.
                  </p>
                )}
              </GlassPanel>

              <GlassPanel className="p-5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-vigil-drowsy">
                  <AlertTriangle className="h-4 w-4" />
                  Needs Attention
                </div>
                {leaderboard.needsAttention.length > 0 ? (
                  <div className="mt-3 space-y-2">
                    {leaderboard.needsAttention.slice(0, 4).map((drv) => (
                      <div
                        key={drv.driver_id}
                        className="flex items-center justify-between rounded-lg border border-white/10 bg-vigil-surface/70 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono text-vigil-cyan">{drv.driver_code}</span>{' '}
                          <span className="text-white">{drv.full_name}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-vigil-sleeping">
                            {drv.sleep_events} sleep
                          </span>
                          <TierBadge tier={drv.tier} />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-400">
                    No drivers currently flagged for coaching or safety review in {monthKey}.
                  </p>
                )}
              </GlassPanel>
            </div>

            {/* Monthly Ranking Table */}
            <GlassPanel className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">
                  Monthly Safety Ranking &amp; Compensation Advisory ({monthKey})
                </h3>
                <span className="text-[11px] text-amber-200/80">
                  All bonus figures are SUGGESTIONS only. Employer makes all final compensation decisions.
                </span>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="py-2 pr-3">#</th>
                      <th className="py-2 pr-3">Driver ID</th>
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 pr-3">Hours</th>
                      <th className="py-2 pr-3">Eligibility</th>
                      <th className="py-2 pr-3">SafetyScore</th>
                      <th className="py-2 pr-3">Tier</th>
                      <th className="py-2 pr-3">Points</th>
                      <th className="py-2 pr-3">Sleep Events</th>
                      <th className="py-2 text-right">Suggested Bonus (SUGGESTION)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-mono">
                    {leaderboard.rows.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-6 text-center font-sans text-slate-400">
                          No monthly score records for {monthKey}. Click Recompute Scores after trips complete.
                        </td>
                      </tr>
                    ) : (
                      leaderboard.rows.map((r, idx) => (
                        <tr key={r.driver_id}>
                          <td className="py-2.5 pr-3 text-slate-400">{idx + 1}</td>
                          <td className="py-2.5 pr-3 text-vigil-cyan">{r.driver_code}</td>
                          <td className="py-2.5 pr-3 font-sans text-white">{r.full_name}</td>
                          <td className="py-2.5 pr-3 text-slate-200">{r.driving_hours.toFixed(1)}h</td>
                          <td className="py-2.5 pr-3">
                            {r.eligible ? (
                              <span className="text-vigil-alert">Eligible</span>
                            ) : (
                              <span className="text-slate-500">Under 20h</span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 font-semibold text-white">
                            {r.eligible && r.safety_score !== null ? r.safety_score.toFixed(1) : '—'}
                          </td>
                          <td className="py-2.5 pr-3 font-sans">
                            <TierBadge tier={r.tier} />
                          </td>
                          <td className="py-2.5 pr-3 text-slate-200">{r.total_points}</td>
                          <td className="py-2.5 pr-3 text-slate-200">{r.sleep_events}</td>
                          <td className="py-2.5 text-right text-amber-200">
                            SUGGESTION: ${Number(r.suggested_bonus_usd).toFixed(0)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </GlassPanel>
          </div>
        )}

        {/* TAB: SETTINGS */}
        {tab === 'settings' && (
          <GlassPanel className="max-w-2xl p-6">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-5 w-5 text-vigil-cyan" />
              <h2 className="text-base font-semibold text-white">Company Safety &amp; Retention Policy</h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Thresholds apply across your entire fleet. Changes are recorded in the immutable audit log.
            </p>

            <form onSubmit={handleSaveSettings} className="mt-6 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400">Speed Limit (km/h)</label>
                <input
                  type="number"
                  min={20}
                  max={160}
                  value={settingsForm.speed_limit_kmh}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, speed_limit_kmh: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-white/10 bg-vigil-surface px-3 py-2 font-mono text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400">Default EAR Threshold</label>
                <input
                  type="number"
                  step="0.005"
                  min={0.1}
                  max={0.4}
                  value={settingsForm.ear_threshold}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, ear_threshold: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-white/10 bg-vigil-surface px-3 py-2 font-mono text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400">PERCLOS Threshold (0–1)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0.05}
                  max={0.8}
                  value={settingsForm.perclos_threshold}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, perclos_threshold: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-white/10 bg-vigil-surface px-3 py-2 font-mono text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400">Lockout Duration (minutes)</label>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={settingsForm.lockout_duration_minutes}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      lockout_duration_minutes: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-white/10 bg-vigil-surface px-3 py-2 font-mono text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400">Max Daily Driving Hours</label>
                <input
                  type="number"
                  step="0.5"
                  min={4}
                  max={16}
                  value={settingsForm.max_daily_driving_hours}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      max_daily_driving_hours: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-white/10 bg-vigil-surface px-3 py-2 font-mono text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400">Telemetry Retention (days)</label>
                <input
                  type="number"
                  min={7}
                  max={365}
                  value={settingsForm.retention_days}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, retention_days: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-white/10 bg-vigil-surface px-3 py-2 font-mono text-sm text-white"
                />
              </div>

              <div className="sm:col-span-2 flex items-center justify-between pt-2">
                {settingsMsg ? (
                  <span className="text-xs text-vigil-alert">{settingsMsg}</span>
                ) : (
                  <span className="text-xs text-slate-500">Default telemetry retention: 90 days</span>
                )}
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 rounded-lg bg-vigil-cyan px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-50"
                >
                  <Settings className="h-4 w-4" />
                  {savingSettings ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </form>
          </GlassPanel>
        )}
      </main>
    </div>
  );
}
