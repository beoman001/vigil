import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/auth/session';
import { driverActionSchema } from '@/lib/validation/schemas';
import {
  generateTemporaryPassword,
  getClientIp,
  verifySameOrigin,
  writeAuditLog,
} from '@/lib/auth/security';

export async function PATCH(
  request: Request,
  context: { params: { id: string } }
) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const idParsed = z.string().uuid().safeParse(context.params.id);
  if (!idParsed.success) {
    return NextResponse.json({ error: 'Invalid driver UUID' }, { status: 400 });
  }
  const targetDriverId = idParsed.data;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = driverActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const ip = getClientIp(request);

  // Enforce strict company isolation
  const { data: target, error: lookupError } = await admin
    .from('profiles')
    .select('id, company_id, role, driver_id, full_name, is_active, lockout_until')
    .eq('id', targetDriverId)
    .eq('company_id', auth.ctx.company.id)
    .eq('role', 'driver')
    .maybeSingle();

  if (lookupError || !target) {
    return NextResponse.json({ error: 'Driver not found in your company' }, { status: 404 });
  }

  const nowIso = new Date().toISOString();

  if (parsed.data.action === 'reset_password') {
    const temporaryPassword = generateTemporaryPassword(12);
    const { error: authErr } = await admin.auth.admin.updateUserById(target.id, {
      password: temporaryPassword,
    });

    if (authErr) {
      return NextResponse.json({ error: authErr.message }, { status: 500 });
    }

    await admin
      .from('profiles')
      .update({ must_change_password: true, updated_at: nowIso })
      .eq('id', target.id);

    await writeAuditLog(admin, {
      companyId: auth.ctx.company.id,
      actorId: auth.ctx.userId,
      action: 'driver.password_reset',
      targetId: target.id,
      details: { driverId: target.driver_id },
      ipAddress: ip,
    });

    return NextResponse.json({
      updated: true,
      action: 'reset_password',
      temporaryPassword,
    });
  }

  if (parsed.data.action === 'deactivate') {
    await admin
      .from('profiles')
      .update({ is_active: false, updated_at: nowIso })
      .eq('id', target.id);

    await writeAuditLog(admin, {
      companyId: auth.ctx.company.id,
      actorId: auth.ctx.userId,
      action: 'driver.deactivated',
      targetId: target.id,
      details: { driverId: target.driver_id },
      ipAddress: ip,
    });

    return NextResponse.json({ updated: true, action: 'deactivate', is_active: false });
  }

  if (parsed.data.action === 'reactivate') {
    await admin
      .from('profiles')
      .update({ is_active: true, updated_at: nowIso })
      .eq('id', target.id);

    await writeAuditLog(admin, {
      companyId: auth.ctx.company.id,
      actorId: auth.ctx.userId,
      action: 'driver.reactivated',
      targetId: target.id,
      details: { driverId: target.driver_id },
      ipAddress: ip,
    });

    return NextResponse.json({ updated: true, action: 'reactivate', is_active: true });
  }

  // override_lockout
  const overrideReason =
    parsed.data.reason?.trim() || 'Administrator verified driver fitness to resume';

  await admin
    .from('profiles')
    .update({ lockout_until: null, updated_at: nowIso })
    .eq('id', target.id);

  await admin
    .from('lockout_history')
    .update({
      overridden_at: nowIso,
      overridden_by: auth.ctx.userId,
      override_reason: overrideReason,
    })
    .eq('driver_id', target.id)
    .is('overridden_at', null);

  await admin.from('events').insert({
    company_id: auth.ctx.company.id,
    driver_id: target.id,
    event_type: 'lockout_override',
    severity: 'info',
    message: `Administrator overrode lockout for ${target.driver_id}: ${overrideReason}`,
    metadata: { overriddenBy: auth.ctx.userId, reason: overrideReason },
  });

  await writeAuditLog(admin, {
    companyId: auth.ctx.company.id,
    actorId: auth.ctx.userId,
    action: 'driver.lockout_overridden',
    targetId: target.id,
    details: { driverId: target.driver_id, reason: overrideReason },
    ipAddress: ip,
  });

  return NextResponse.json({
    updated: true,
    action: 'override_lockout',
    lockout_until: null,
  });
}
