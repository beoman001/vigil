import type { SupabaseClient } from '@supabase/supabase-js';
import { computeMonthlySafetyScore } from './monthly-safety';

export function getMonthKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getMonthRange(monthKey: string): { startIso: string; endIso: string } {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr) - 1;
  const start = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0));
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

export async function recomputeDriverMonthlyScore(
  admin: SupabaseClient,
  companyId: string,
  driverId: string,
  monthKey = getMonthKey()
) {
  const { startIso, endIso } = getMonthRange(monthKey);

  const [{ data: trips }, { data: shifts }] = await Promise.all([
    admin
      .from('trips')
      .select(
        'started_at, ended_at, avg_alertness, alert_seconds, distracted_seconds, drowsy_seconds, sleeping_seconds, speeding_seconds, sleep_events_count, points_earned'
      )
      .eq('company_id', companyId)
      .eq('driver_id', driverId)
      .neq('status', 'active')
      .gte('started_at', startIso)
      .lt('started_at', endIso),
    admin
      .from('driver_shifts')
      .select('started_at, driving_seconds, rest_hours_since_prev')
      .eq('company_id', companyId)
      .eq('driver_id', driverId)
      .gte('started_at', startIso)
      .lt('started_at', endIso),
  ]);

  const tripList = trips ?? [];
  const shiftList = shifts ?? [];

  let totalSeconds = 0;
  let weightedAlertnessSum = 0;
  let totalSpeedingSeconds = 0;
  let totalSleepEvents = 0;
  let totalPoints = 0;
  const tripAlertnessValues: number[] = [];
  const dailySeconds = new Map<string, number>();

  for (const t of tripList) {
    const durSec =
      t.alert_seconds + t.distracted_seconds + t.drowsy_seconds + t.sleeping_seconds;
    const effectiveSec =
      durSec > 0
        ? durSec
        : t.ended_at
          ? Math.max(0, Math.round((new Date(t.ended_at).getTime() - new Date(t.started_at).getTime()) / 1000))
          : 0;

    totalSeconds += effectiveSec;
    weightedAlertnessSum += Number(t.avg_alertness) * Math.max(1, effectiveSec);
    totalSpeedingSeconds += t.speeding_seconds;
    totalSleepEvents += t.sleep_events_count;
    totalPoints += t.points_earned;
    tripAlertnessValues.push(Number(t.avg_alertness));

    const dayKey = new Date(t.started_at).toISOString().slice(0, 10);
    dailySeconds.set(dayKey, (dailySeconds.get(dayKey) ?? 0) + effectiveSec);
  }

  const totalDrivingHours = totalSeconds / 3600;
  const totalWeightedWeight = tripList.reduce((acc, t) => {
    const dur = t.alert_seconds + t.distracted_seconds + t.drowsy_seconds + t.sleeping_seconds;
    return acc + Math.max(1, dur);
  }, 0);

  const avgAlertness =
    tripList.length > 0 ? weightedAlertnessSum / Math.max(1, totalWeightedWeight) : 0;

  const speedingPercent =
    totalSeconds > 0 ? (totalSpeedingSeconds / totalSeconds) * 100 : 0;

  const restSamples = shiftList
    .map((s) => s.rest_hours_since_prev)
    .filter((v): v is number => v !== null && v !== undefined);
  const avgRestHoursBetweenShifts =
    restSamples.length > 0
      ? restSamples.reduce((a, b) => a + Number(b), 0) / restSamples.length
      : 8;

  const activeDaysCount = Math.max(1, dailySeconds.size);
  const avgDailyDrivingHours =
    dailySeconds.size > 0 ? totalDrivingHours / activeDaysCount : 0;

  const result = computeMonthlySafetyScore({
    totalDrivingHours,
    avgAlertness,
    totalSleepEvents,
    speedingPercentOfDrivingTime: speedingPercent,
    avgRestHoursBetweenShifts,
    avgDailyDrivingHours,
    tripAlertnessValues,
  });

  const payload = {
    company_id: companyId,
    driver_id: driverId,
    month_key: monthKey,
    driving_hours: result.drivingHours,
    avg_alertness: result.avgAlertness,
    sleep_score: result.sleepScore,
    speed_score: result.speedScore,
    rest_score: result.restScore,
    workload_score: result.workloadScore,
    consistency_score: result.consistencyScore,
    safety_score: result.safetyScore,
    tier: result.tier,
    eligible: result.eligible,
    total_points: totalPoints,
    trip_count: tripList.length,
    sleep_events: totalSleepEvents,
    suggested_bonus_usd: result.suggestedBonusUsd,
    computed_at: new Date().toISOString(),
  };

  await admin
    .from('monthly_scores')
    .upsert(payload, { onConflict: 'driver_id,month_key' });

  return payload;
}
