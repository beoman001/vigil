import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireDriver } from '@/lib/auth/session';
import { recordEventSchema } from '@/lib/validation/schemas';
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

  const parsed = recordEventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const data = parsed.data;

  if (data.tripId) {
    const { data: ownedTrip } = await admin
      .from('trips')
      .select('id')
      .eq('id', data.tripId)
      .eq('driver_id', auth.ctx.userId)
      .eq('company_id', auth.ctx.company.id)
      .maybeSingle();

    if (!ownedTrip) {
      return NextResponse.json({ error: 'Trip not found for driver' }, { status: 403 });
    }
  }

  if (data.eventType === 'sleep_l3') {
    const incidentKey = data.incidentKey || `sleep-${Date.now()}`;
    const durationMinutes = auth.ctx.settings.lockout_duration_minutes || 30;

    const { data: rpcData, error: rpcError } = await admin.rpc('record_sleep_incident', {
      p_driver_id: auth.ctx.userId,
      p_trip_id: data.tripId ?? null,
      p_incident_key: incidentKey,
      p_duration_minutes: durationMinutes,
      p_message: data.message,
    });

    if (rpcError) {
      return NextResponse.json({ error: rpcError.message }, { status: 500 });
    }

    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    return NextResponse.json(
      {
        recorded: true,
        lockoutUntil: row?.lockout_until ?? null,
        createdNew: Boolean(row?.created_new),
      },
      { status: 201 }
    );
  }

  const { error: insertError } = await admin.from('events').insert({
    company_id: auth.ctx.company.id,
    trip_id: data.tripId ?? null,
    driver_id: auth.ctx.userId,
    event_type: data.eventType,
    severity: data.severity,
    incident_key: data.incidentKey ?? null,
    message: data.message,
    metadata: data.metadata ?? {},
  });

  // Ignore duplicate incident_key (unique partial index violation 23505) idempotently
  if (insertError && insertError.code !== '23505') {
    return NextResponse.json({ error: insertError.message }, { status: 500 });
  }

  return NextResponse.json({ recorded: true }, { status: 201 });
}
