import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { forgotPasswordSchema } from '@/lib/validation/schemas';
import {
  checkLoginRateLimit,
  getClientIp,
  recordFailedLogin,
  verifySameOrigin,
  writeAuditLog,
} from '@/lib/auth/security';

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      { error: 'Backend database is not configured yet.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = forgotPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const ip = getClientIp(request);

  if (parsed.data.mode === 'admin') {
    const email = parsed.data.email;
    const rateKey = `reset-admin:${email}`;
    const rate = await checkLoginRateLimit(admin, rateKey, ip);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many reset requests. Please try again later.' },
        { status: 429 }
      );
    }
    await recordFailedLogin(admin, rateKey, ip);

    const { data: adminProfile } = await admin
      .from('profiles')
      .select('id, company_id, is_active')
      .eq('email', email)
      .eq('role', 'admin')
      .maybeSingle();

    if (adminProfile && adminProfile.is_active) {
      const origin =
        request.headers.get('origin') ||
        process.env.NEXT_PUBLIC_APP_URL ||
        'http://localhost:3000';
      const supabase = await createSupabaseServerClient();
      await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${origin}/reset-password`,
      });

      await writeAuditLog(admin, {
        companyId: adminProfile.company_id,
        actorId: adminProfile.id,
        action: 'admin.password_reset_email_requested',
        targetId: adminProfile.id,
        details: { email },
        ipAddress: ip,
      });
    }

    // Generic response prevents account enumeration
    return NextResponse.json({
      submitted: true,
      message:
        'If an active Fleet Administrator account matches that email, a password recovery link has been sent.',
    });
  }

  // Driver ID reset request -> notifies Fleet Admin in /admin Alert Feed & Audit Log
  const driverId = parsed.data.driverId;
  const rateKey = `reset-driver:${driverId}`;
  const rate = await checkLoginRateLimit(admin, rateKey, ip);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many reset requests. Please wait 15 minutes before retrying.' },
      { status: 429 }
    );
  }
  await recordFailedLogin(admin, rateKey, ip);

  const { data: driverProfile } = await admin
    .from('profiles')
    .select('id, company_id, driver_id, full_name, is_active')
    .eq('driver_id', driverId)
    .eq('role', 'driver')
    .maybeSingle();

  if (driverProfile && driverProfile.is_active) {
    const noteText = parsed.data.note ? ` Note: "${parsed.data.note}".` : '';
    await admin.from('events').insert({
      company_id: driverProfile.company_id,
      driver_id: driverProfile.id,
      event_type: 'password_reset_request',
      severity: 'warning',
      message: `Password reset requested by ${driverProfile.driver_id} (${driverProfile.full_name}).${noteText} Issue a temporary password in Drivers & Access.`,
      metadata: { requestedFromIp: ip, note: parsed.data.note ?? null },
    });

    await writeAuditLog(admin, {
      companyId: driverProfile.company_id,
      actorId: driverProfile.id,
      action: 'driver.password_reset_requested',
      targetId: driverProfile.id,
      details: { driverId: driverProfile.driver_id, note: parsed.data.note ?? null },
      ipAddress: ip,
    });
  }

  return NextResponse.json({
    submitted: true,
    message:
      'If that Driver ID is active, your Fleet Administrator has been notified to issue a new one-time temporary password.',
  });
}
