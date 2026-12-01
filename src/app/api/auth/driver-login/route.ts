import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { driverLoginSchema } from '@/lib/validation/schemas';
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  driverIdToAuthEmail,
  getClientIp,
  recordFailedLogin,
  verifySameOrigin,
} from '@/lib/auth/security';

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      {
        error:
          'Backend database is not configured yet. Copy .env.example to .env.local with your Supabase URL, anon key, and service role key, then restart the server.',
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = driverLoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const { driverId, password } = parsed.data;
  const admin = createSupabaseAdminClient();
  const ip = getClientIp(request);
  const identifier = `driver:${driverId}`;

  const rate = await checkLoginRateLimit(admin, identifier, ip);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many failed login attempts. Try again in ${Math.ceil(rate.retryAfterSeconds / 60)} minute(s).`,
        retryAfterSeconds: rate.retryAfterSeconds,
      },
      { status: 429 }
    );
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('id, role, email, is_active, must_change_password, lockout_until')
    .eq('driver_id', driverId)
    .eq('role', 'driver')
    .maybeSingle();

  if (!profile) {
    const failed = await recordFailedLogin(admin, identifier, ip);
    return NextResponse.json(
      {
        error: failed.locked
          ? 'Too many failed login attempts. Login locked for 15 minutes.'
          : 'Invalid Driver ID or password.',
        attemptsRemaining: failed.attemptsRemaining,
      },
      { status: failed.locked ? 429 : 401 }
    );
  }

  if (!profile.is_active) {
    return NextResponse.json(
      { error: 'Driver account is deactivated. Contact your fleet administrator.' },
      { status: 403 }
    );
  }

  const authEmail = profile.email || driverIdToAuthEmail(driverId);
  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: authEmail,
    password,
  });

  if (authError || !authData.user) {
    const failed = await recordFailedLogin(admin, identifier, ip);
    return NextResponse.json(
      {
        error: failed.locked
          ? 'Too many failed login attempts. Login locked for 15 minutes.'
          : 'Invalid Driver ID or password.',
        attemptsRemaining: failed.attemptsRemaining,
      },
      { status: failed.locked ? 429 : 401 }
    );
  }

  await clearLoginRateLimit(admin, identifier, ip);
  await admin
    .from('profiles')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('id', profile.id);

  return NextResponse.json({
    authenticated: true,
    role: 'driver',
    mustChangePassword: profile.must_change_password,
    lockoutUntil: profile.lockout_until,
    redirectTo: profile.must_change_password ? '/change-password' : '/drive',
  });
}
