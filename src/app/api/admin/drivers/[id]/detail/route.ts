import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/auth/session';

export async function GET(
  _request: Request,
  context: { params: { id: string } }
) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const idParsed = z.string().uuid().safeParse(context.params.id);
  if (!idParsed.success) {
    return NextResponse.json({ error: 'Invalid driver UUID' }, { status: 400 });
  }
  const driverId = idParsed.data;

  const admin = createSupabaseAdminClient();
  const { data: driver } = await admin
    .from('profiles')
    .select(
      'id, company_id, role, full_name, driver_id, must_change_password, is_active, lockout_until, last_seen_at, created_at'
    )
    .eq('id', driverId)
    .eq('company_id', auth.ctx.company.id)
    .eq('role', 'driver')
    .maybeSingle();

  if (!driver) {
    return NextResponse.json({ error: 'Driver not found' }, { status: 404 });
  }

  const [
    { data: trips },
    { data: telemetry },
    { data: events },
    { data: shifts },
    { data: lockouts },
    { data: monthlyScores },
  ] = await Promise.all([
    admin
      .from('trips')
      .select('*')
      .eq('driver_id', driverId)
      .order('started_at', { ascending: false })
      .limit(100),
    admin
      .from('telemetry')
      .select('trip_id, recorded_at, state, alertness, speed_kmh, latitude, longitude, is_simulated')
      .eq('driver_id', driverId)
      .order('recorded_at', { ascending: true })
      .limit(1500),
    admin
      .from('events')
      .select('*')
      .eq('driver_id', driverId)
      .order('created_at', { ascending: false })
      .limit(100),
    admin
      .from('driver_shifts')
      .select('*')
      .eq('driver_id', driverId)
      .order('started_at', { ascending: false })
      .limit(60),
    admin
      .from('lockout_history')
      .select('*')
      .eq('driver_id', driverId)
      .order('locked_at', { ascending: false })
      .limit(50),
    admin
      .from('monthly_scores')
      .select('*')
      .eq('driver_id', driverId)
      .order('month_key', { ascending: true }),
  ]);

  const tripList = trips ?? [];
  const telList = telemetry ?? [];

  let alertSec = 0;
  let distractedSec = 0;
  let drowsySec = 0;
  let sleepingSec = 0;
  for (const t of tripList) {
    alertSec += t.alert_seconds;
    distractedSec += t.distracted_seconds;
    drowsySec += t.drowsy_seconds;
    sleepingSec += t.sleeping_seconds;
  }

  const speedBuckets = {
    '0-30': 0,
    '31-60': 0,
    '61-80': 0,
    '81-100': 0,
    '100+': 0,
  };
  for (const pt of telList) {
    const s = Number(pt.speed_kmh);
    if (s <= 30) speedBuckets['0-30'] += 1;
    else if (s <= 60) speedBuckets['31-60'] += 1;
    else if (s <= 80) speedBuckets['61-80'] += 1;
    else if (s <= 100) speedBuckets['81-100'] += 1;
    else speedBuckets['100+'] += 1;
  }

  // Group telemetry by trip_id for route replay
  const routesByTrip: Record<
    string,
    Array<{
      lat: number;
      lng: number;
      speed: number;
      alertness: number;
      state: string;
      recorded_at: string;
      is_simulated: boolean;
    }>
  > = {};
  for (const pt of telList) {
    if (pt.latitude !== null && pt.longitude !== null) {
      if (!routesByTrip[pt.trip_id]) routesByTrip[pt.trip_id] = [];
      routesByTrip[pt.trip_id].push({
        lat: pt.latitude,
        lng: pt.longitude,
        speed: Number(pt.speed_kmh),
        alertness: Number(pt.alertness),
        state: pt.state,
        recorded_at: pt.recorded_at,
        is_simulated: pt.is_simulated,
      });
    }
  }

  const safetyTrend = tripList
    .slice(0, 30)
    .reverse()
    .map((t) => ({
      date: new Date(t.started_at).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      }),
      alertness: Number(t.avg_alertness),
      points: t.points_earned,
    }));

  return NextResponse.json({
    driver,
    trips: tripList,
    routesByTrip,
    stateBreakdown: [
      { name: 'ALERT', value: Math.round(alertSec / 60), color: '#34D399' },
      { name: 'DISTRACTED', value: Math.round(distractedSec / 60), color: '#FBBF24' },
      { name: 'DROWSY', value: Math.round(drowsySec / 60), color: '#FB923C' },
      { name: 'SLEEPING', value: Math.round(sleepingSec / 60), color: '#F43F5E' },
    ],
    speedDistribution: Object.entries(speedBuckets).map(([range, count]) => ({
      range: `${range} km/h`,
      count,
    })),
    safetyTrend,
    events: events ?? [],
    shifts: shifts ?? [],
    lockouts: lockouts ?? [],
    monthlyScores: monthlyScores ?? [],
  });
}
