import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireDriver } from '@/lib/auth/session';
import { endTripSchema } from '@/lib/validation/schemas';
import { verifySameOrigin } from '@/lib/auth/security';
import { calculateTripPoints } from '@/lib/scoring/points';
import { recomputeDriverMonthlyScore } from '@/lib/scoring/recompute-driver-month';

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  const auth = await requireDriver();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = endTripSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const data = parsed.data;

  // Verify trip belongs strictly to the authenticated driver
  const { data: existingTrip, error: lookupError } = await admin
    .from('trips')
    .select('*')
    .eq('id', data.tripId)
    .eq('driver_id', auth.ctx.userId)
    .eq('company_id', auth.ctx.company.id)
    .maybeSingle();

  if (lookupError || !existingTrip) {
    return NextResponse.json({ error: 'Trip not found' }, { status: 404 });
  }

  if (existingTrip.status !== 'active') {
    return NextResponse.json({ trip: existingTrip, alreadyEnded: true });
  }

  const endedAt = new Date();
  const serverDurationSeconds = Math.max(
    1,
    Math.round((endedAt.getTime() - new Date(existingTrip.started_at).getTime()) / 1000)
  );

  const trackedDuration =
    data.alertSeconds + data.distractedSeconds + data.drowsySeconds + data.sleepingSeconds;
  const effectiveDurationSeconds = Math.max(serverDurationSeconds, trackedDuration);

  const pointsSummary = calculateTripPoints({
    durationSeconds: effectiveDurationSeconds,
    alertSeconds: data.alertSeconds,
    distractedSeconds: data.distractedSeconds,
    drowsySeconds: data.drowsySeconds,
    speedingSeconds: data.speedingSeconds,
    sleepEvents: existingTrip.sleep_events_count,
    harshBrakes: data.harshBrakesCount,
  });

  const endedIso = endedAt.toISOString();
  const { data: updatedTrip, error: updateError } = await admin
    .from('trips')
    .update({
      status: data.status,
      ended_at: endedIso,
      distance_km: Math.round(data.distanceKm * 1000) / 1000,
      max_speed_kmh: Math.round(data.maxSpeedKmh * 100) / 100,
      avg_speed_kmh: Math.round(data.avgSpeedKmh * 100) / 100,
      avg_alertness: Math.round(data.avgAlertness * 100) / 100,
      alert_seconds: data.alertSeconds,
      distracted_seconds: data.distractedSeconds,
      drowsy_seconds: data.drowsySeconds,
      sleeping_seconds: data.sleepingSeconds,
      speeding_seconds: data.speedingSeconds,
      harsh_brakes_count: data.harshBrakesCount,
      points_earned: pointsSummary.points,
      clean_trip_bonus: pointsSummary.cleanTripBonus,
      end_lat: data.endLat ?? null,
      end_lng: data.endLng ?? null,
    })
    .eq('id', existingTrip.id)
    .select('*')
    .single();

  if (updateError || !updatedTrip) {
    return NextResponse.json(
      { error: updateError?.message || 'Failed to finalize trip' },
      { status: 500 }
    );
  }

  // Update latest open shift
  const { data: latestShift } = await admin
    .from('driver_shifts')
    .select('id')
    .eq('driver_id', auth.ctx.userId)
    .is('ended_at', null)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestShift) {
    await admin
      .from('driver_shifts')
      .update({
        ended_at: endedIso,
        driving_seconds: effectiveDurationSeconds,
      })
      .eq('id', latestShift.id);
  }

  // Long shift alert if exceeding company max_daily_driving_hours
  const maxShiftSeconds = Number(auth.ctx.settings.max_daily_driving_hours) * 3600;
  if (effectiveDurationSeconds > maxShiftSeconds) {
    await admin.from('events').insert({
      company_id: auth.ctx.company.id,
      trip_id: updatedTrip.id,
      driver_id: auth.ctx.userId,
      event_type: 'long_shift',
      severity: 'warning',
      message: `Trip exceeded daily driving threshold (${(effectiveDurationSeconds / 3600).toFixed(1)}h)`,
      metadata: { durationSeconds: effectiveDurationSeconds },
    });
  }

  const monthlyScore = await recomputeDriverMonthlyScore(
    admin,
    auth.ctx.company.id,
    auth.ctx.userId
  );

  return NextResponse.json({
    trip: updatedTrip,
    pointsSummary,
    monthlyScore,
  });
}
