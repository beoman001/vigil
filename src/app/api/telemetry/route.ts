import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireDriver } from '@/lib/auth/session';
import { telemetryBatchSchema } from '@/lib/validation/schemas';
import { verifySameOrigin } from '@/lib/auth/security';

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

  const parsed = telemetryBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const uniqueTripIds = Array.from(new Set(parsed.data.items.map((item) => item.trip_id)));

  // Verify every trip_id in the batch belongs strictly to this authenticated driver
  const { data: ownedTrips, error: tripLookupError } = await admin
    .from('trips')
    .select('id, mode')
    .in('id', uniqueTripIds)
    .eq('driver_id', auth.ctx.userId)
    .eq('company_id', auth.ctx.company.id);

  if (tripLookupError) {
    return NextResponse.json({ error: tripLookupError.message }, { status: 500 });
  }

  const ownedTripMap = new Map((ownedTrips ?? []).map((t) => [t.id, t]));
  if (ownedTripMap.size !== uniqueTripIds.length) {
    return NextResponse.json(
      { error: 'Forbidden: cannot submit telemetry for another driver or unknown trip' },
      { status: 403 }
    );
  }

  const rows = parsed.data.items.map((item) => ({
    company_id: auth.ctx.company.id,
    trip_id: item.trip_id,
    driver_id: auth.ctx.userId,
    idempotency_key: item.idempotency_key,
    recorded_at: item.recorded_at,
    state: item.state,
    alertness: item.alertness,
    speed_kmh: item.speed_kmh,
    latitude: item.latitude,
    longitude: item.longitude,
    is_simulated: item.is_simulated,
    ear: item.ear,
    perclos: item.perclos,
  }));

  const { error: upsertError } = await admin
    .from('telemetry')
    .upsert(rows, { onConflict: 'trip_id,idempotency_key', ignoreDuplicates: true });

  if (upsertError) {
    return NextResponse.json({ error: upsertError.message }, { status: 500 });
  }

  await admin
    .from('profiles')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('id', auth.ctx.userId);

  return NextResponse.json({ accepted: rows.length });
}
