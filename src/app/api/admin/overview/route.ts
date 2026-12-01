import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/auth/session';
import { getMonthKey } from '@/lib/scoring/recompute-driver-month';

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const admin = createSupabaseAdminClient();
  const companyId = auth.ctx.company.id;
  const now = new Date();
  const todayStartIso = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0)
  ).toISOString();
  const sevenDaysAgoIso = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
  const monthKey = getMonthKey(now);
  const prevMonthKey = getMonthKey(
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  );

  const [
    { data: drivers },
    { data: trips },
    { data: events },
    { data: currentScores },
    { data: prevScores },
    { data: shifts },
    { data: recentTelemetry },
  ] = await Promise.all([
    admin
      .from('profiles')
      .select(
        'id, driver_id, full_name, is_active, lockout_until, last_seen_at, must_change_password, created_at'
      )
      .eq('company_id', companyId)
      .eq('role', 'driver')
      .order('driver_id', { ascending: true }),
    admin
      .from('trips')
      .select('*')
      .eq('company_id', companyId)
      .order('started_at', { ascending: false })
      .limit(500),
    admin
      .from('events')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(50),
    admin
      .from('monthly_scores')
      .select('*')
      .eq('company_id', companyId)
      .eq('month_key', monthKey),
    admin
      .from('monthly_scores')
      .select('*')
      .eq('company_id', companyId)
      .eq('month_key', prevMonthKey),
    admin
      .from('driver_shifts')
      .select('*')
      .eq('company_id', companyId)
      .gte('started_at', sevenDaysAgoIso)
      .order('started_at', { ascending: false }),
    admin
      .from('telemetry')
      .select('driver_id, trip_id, state, alertness, speed_kmh, latitude, longitude, is_simulated, recorded_at')
      .eq('company_id', companyId)
      .order('recorded_at', { ascending: false })
      .limit(400),
  ]);

  const driverList = drivers ?? [];
  const tripList = trips ?? [];
  const eventList = events ?? [];
  const hasEligibleCurrent = (currentScores ?? []).some((s) => s.eligible);
  const effectiveScores = hasEligibleCurrent ? currentScores : (prevScores ?? currentScores);
  const scoreMap = new Map((effectiveScores ?? []).map((s) => [s.driver_id, s]));

  // Latest telemetry per driver + route polylines per active trip
  const latestTelemetryByDriver = new Map<string, (typeof recentTelemetry extends (infer T)[] | null ? T : never)>();
  const routeByTripId = new Map<string, Array<[number, number]>>();

  for (const pt of recentTelemetry ?? []) {
    if (!latestTelemetryByDriver.has(pt.driver_id)) {
      latestTelemetryByDriver.set(pt.driver_id, pt);
    }
    if (pt.latitude !== null && pt.longitude !== null) {
      const arr = routeByTripId.get(pt.trip_id) ?? [];
      arr.push([pt.latitude, pt.longitude]);
      routeByTripId.set(pt.trip_id, arr);
    }
  }

  // Reverse so routes go chronologically
  routeByTripId.forEach((coords, key) => {
    routeByTripId.set(key, coords.reverse());
  });

  const tripsToday = tripList.filter((t) => t.started_at >= todayStartIso).length;
  const sleepEventsToday = eventList.filter(
    (e) => e.event_type === 'sleep_l3' && e.created_at >= todayStartIso
  ).length;

  let onlineCount = 0;
  const fiveMinutesAgoMs = now.getTime() - 5 * 60 * 1000;

  const driverRows = driverList.map((drv) => {
    const drvTrips = tripList.filter((t) => t.driver_id === drv.id);
    const activeTrip = drvTrips.find((t) => t.status === 'active') ?? null;
    const latestTel = latestTelemetryByDriver.get(drv.id) ?? null;
    const mScore = scoreMap.get(drv.id) ?? null;

    const isLocked = Boolean(drv.lockout_until && new Date(drv.lockout_until).getTime() > now.getTime());
    const seenRecently = Boolean(drv.last_seen_at && new Date(drv.last_seen_at).getTime() >= fiveMinutesAgoMs);
    const isOnline = drv.is_active && (Boolean(activeTrip) || seenRecently);
    if (isOnline) onlineCount += 1;

    let status: 'active_trip' | 'online' | 'locked' | 'deactivated' | 'offline' = 'offline';
    if (!drv.is_active) status = 'deactivated';
    else if (isLocked) status = 'locked';
    else if (activeTrip) status = 'active_trip';
    else if (seenRecently) status = 'online';

    const totalDriveSec = drvTrips.reduce((sum, t) => {
      const s = t.alert_seconds + t.distracted_seconds + t.drowsy_seconds + t.sleeping_seconds;
      return sum + s;
    }, 0);

    const avgSpeed =
      drvTrips.length > 0
        ? drvTrips.reduce((s, t) => s + Number(t.avg_speed_kmh), 0) / drvTrips.length
        : 0;
    const maxSpeed = drvTrips.reduce((m, t) => Math.max(m, Number(t.max_speed_kmh)), 0);
    const sleepEvents = drvTrips.reduce((s, t) => s + t.sleep_events_count, 0);

    // Rest & Work hour flags
    const drvShifts = (shifts ?? []).filter((sh) => sh.driver_id === drv.id);
    const weeklyDriveHours = drvShifts.reduce((s, sh) => s + sh.driving_seconds / 3600, 0);
    const dailyDriveHours = drvTrips
      .filter((t) => t.started_at >= todayStartIso)
      .reduce(
        (s, t) =>
          s + (t.alert_seconds + t.distracted_seconds + t.drowsy_seconds + t.sleeping_seconds) / 3600,
        0
      );
    const lessThan8hRest = drvShifts.some(
      (sh) => sh.rest_hours_since_prev !== null && Number(sh.rest_hours_since_prev) < 8
    );

    return {
      id: drv.id,
      driverId: drv.driver_id,
      fullName: drv.full_name,
      isActive: drv.is_active,
      mustChangePassword: drv.must_change_password,
      lockoutUntil: drv.lockout_until,
      status,
      currentState: latestTel?.state ?? 'ALERT',
      currentSpeed: latestTel ? Number(latestTel.speed_kmh) : 0,
      currentAlertness: latestTel ? Number(latestTel.alertness) : 100,
      latitude: latestTel?.latitude ?? activeTrip?.start_lat ?? null,
      longitude: latestTel?.longitude ?? activeTrip?.start_lng ?? null,
      isSimulatedCoords: latestTel?.is_simulated ?? activeTrip?.is_simulated_coords ?? false,
      activeTripId: activeTrip?.id ?? null,
      activeRoute: activeTrip ? routeByTripId.get(activeTrip.id) ?? [] : [],
      drivingHoursTotal: Math.round((totalDriveSec / 3600) * 100) / 100,
      tripCount: drvTrips.length,
      avgSpeed: Math.round(avgSpeed * 10) / 10,
      maxSpeed: Math.round(maxSpeed * 10) / 10,
      sleepEvents,
      safetyScore: mScore?.safety_score ?? null,
      tier: mScore?.tier ?? 'Insufficient Data',
      eligible: mScore?.eligible ?? false,
      workFlags: {
        lessThan8hRest,
        overDailyLimit: dailyDriveHours > Number(auth.ctx.settings.max_daily_driving_hours),
        overWeeklyLimit: weeklyDriveHours > 56,
        dailyDriveHours: Math.round(dailyDriveHours * 10) / 10,
        weeklyDriveHours: Math.round(weeklyDriveHours * 10) / 10,
      },
    };
  });

  const eligibleScores = driverRows
    .map((d) => d.safetyScore)
    .filter((v): v is number => v !== null);
  const avgFleetSafetyScore =
    eligibleScores.length > 0
      ? Math.round((eligibleScores.reduce((a, b) => a + b, 0) / eligibleScores.length) * 10) / 10
      : null;

  const driverMetaMap = new Map(driverList.map((d) => [d.id, d]));
  const enrichedEvents = eventList.map((ev) => ({
    ...ev,
    driver_code: driverMetaMap.get(ev.driver_id)?.driver_id ?? 'VGL-0000',
    driver_name: driverMetaMap.get(ev.driver_id)?.full_name ?? 'Driver',
  }));

  return NextResponse.json({
    company: auth.ctx.company,
    settings: auth.ctx.settings,
    kpis: {
      driversOnline: onlineCount,
      totalDrivers: driverList.length,
      tripsToday,
      sleepEventsToday,
      avgFleetSafetyScore,
    },
    drivers: driverRows,
    recentEvents: enrichedEvents,
  });
}
