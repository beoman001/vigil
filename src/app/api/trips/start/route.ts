import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireDriver } from '@/lib/auth/session';
import { startTripSchema } from '@/lib/validation/schemas';
import { verifySameOrigin } from '@/lib/auth/security';

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  const auth = await requireDriver();
  if (!auth.ok) return auth.response;

  if (auth.ctx.isLockedOut) {
    return NextResponse.json(
      {
        error: 'Safety lockout active. You cannot start a trip until lockout expires or is overridden by an administrator.',
        lockoutUntil: auth.ctx.profile.lockout_until,
      },
      { status: 423 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = startTripSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();

  // Check if an active trip already exists (prevent simultaneous active trips)
  const { data: existingActive } = await admin
    .from('trips')
    .select('*')
    .eq('driver_id', auth.ctx.userId)
    .eq('status', 'active')
    .maybeSingle();

  if (existingActive) {
    return NextResponse.json(
      {
        error: 'An active trip is already in progress.',
        trip: existingActive,
      },
      { status: 409 }
    );
  }

  // Record shift start & calculate rest hours since previous shift
  const { data: lastShift } = await admin
    .from('driver_shifts')
    .select('ended_at, started_at')
    .eq('driver_id', auth.ctx.userId)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  let restHoursSincePrev: number | null = null;
  if (lastShift) {
    const prevEnd = new Date(lastShift.ended_at || lastShift.started_at).getTime();
    const diffHours = Math.max(0, (Date.now() - prevEnd) / 3600000);
    restHoursSincePrev = Math.round(diffHours * 100) / 100;
  }

  const nowIso = new Date().toISOString();
  const isSimulated = parsed.data.mode === 'simulator';

  const { data: trip, error: tripErr } = await admin
    .from('trips')
    .insert({
      company_id: auth.ctx.company.id,
      driver_id: auth.ctx.userId,
      mode: parsed.data.mode,
      status: 'active',
      started_at: nowIso,
      start_lat: parsed.data.startLat ?? null,
      start_lng: parsed.data.startLng ?? null,
      is_simulated_coords: isSimulated,
    })
    .select('*')
    .single();

  if (tripErr || !trip) {
    return NextResponse.json(
      { error: tripErr?.message || 'Failed to start trip' },
      { status: 500 }
    );
  }

  await admin.from('driver_shifts').insert({
    company_id: auth.ctx.company.id,
    driver_id: auth.ctx.userId,
    started_at: nowIso,
    rest_hours_since_prev: restHoursSincePrev,
  });

  await admin
    .from('profiles')
    .update({ last_seen_at: nowIso })
    .eq('id', auth.ctx.userId);

  return NextResponse.json({ trip }, { status: 201 });
}
