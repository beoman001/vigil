import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { adminLoginSchema } from '@/lib/validation/schemas';
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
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

  const parsed = adminLoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const { email, password } = parsed.data;
  const admin = createSupabaseAdminClient();
  const ip = getClientIp(request);
  const identifier = `admin:${email}`;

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

  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (authError || !authData.user) {
    const failed = await recordFailedLogin(admin, identifier, ip);
    return NextResponse.json(
      {
        error: failed.locked
          ? 'Too many failed login attempts. Account login temporarily locked for 15 minutes.'
          : 'Invalid email or password.',
        attemptsRemaining: failed.attemptsRemaining,
      },
      { status: failed.locked ? 429 : 401 }
    );
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('role, is_active, must_change_password')
    .eq('id', authData.user.id)
    .maybeSingle();

  if (!profile || profile.role !== 'admin') {
    await supabase.auth.signOut();
    await recordFailedLogin(admin, identifier, ip);
    return NextResponse.json(
      { error: 'This portal is for Fleet Administrators. Drivers must sign in using their Driver ID.' },
      { status: 403 }
    );
  }

  if (!profile.is_active) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: 'Administrator account is deactivated.' },
      { status: 403 }
    );
  }

  await clearLoginRateLimit(admin, identifier, ip);

  return NextResponse.json({
    authenticated: true,
    role: 'admin',
    redirectTo: profile.must_change_password ? '/change-password' : '/admin',
  });
}
