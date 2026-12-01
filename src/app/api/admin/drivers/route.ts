import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/auth/session';
import { createDriverSchema } from '@/lib/validation/schemas';
import {
  driverIdToAuthEmail,
  generateTemporaryPassword,
  getClientIp,
  verifySameOrigin,
  writeAuditLog,
} from '@/lib/auth/security';

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('profiles')
    .select(
      'id, company_id, role, full_name, driver_id, must_change_password, is_active, lockout_until, last_seen_at, created_at, updated_at'
    )
    .eq('company_id', auth.ctx.company.id)
    .eq('role', 'driver')
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ drivers: data ?? [] });
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = createDriverSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const ip = getClientIp(request);

  // Atomic database Driver ID allocation
  const { data: driverId, error: rpcError } = await admin.rpc('next_driver_id', {
    p_company_id: auth.ctx.company.id,
  });

  if (rpcError || typeof driverId !== 'string') {
    return NextResponse.json(
      { error: rpcError?.message || 'Failed to generate atomic Driver ID' },
      { status: 500 }
    );
  }

  const temporaryPassword = generateTemporaryPassword(12);
  const authEmail = driverIdToAuthEmail(driverId);
  let createdAuthUserId: string | null = null;

  try {
    const { data: createdAuth, error: createUserError } = await admin.auth.admin.createUser({
      email: authEmail,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: {
        full_name: parsed.data.fullName,
        role: 'driver',
        driver_id: driverId,
      },
    });

    if (createUserError || !createdAuth.user) {
      throw new Error(createUserError?.message || 'Failed to create driver auth record');
    }
    createdAuthUserId = createdAuth.user.id;

    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .insert({
        id: createdAuthUserId,
        company_id: auth.ctx.company.id,
        role: 'driver',
        full_name: parsed.data.fullName,
        email: authEmail,
        driver_id: driverId,
        must_change_password: true,
        is_active: true,
      })
      .select(
        'id, company_id, role, full_name, driver_id, must_change_password, is_active, lockout_until, last_seen_at, created_at, updated_at'
      )
      .single();

    if (profileError || !profile) {
      throw new Error(profileError?.message || 'Failed to create driver profile');
    }

    await writeAuditLog(admin, {
      companyId: auth.ctx.company.id,
      actorId: auth.ctx.userId,
      action: 'driver.created',
      targetId: profile.id,
      details: { driverId, fullName: parsed.data.fullName },
      ipAddress: ip,
    });

    // Return temporary password ONCE — never stored in plaintext or retrievable later
    return NextResponse.json(
      {
        driver: profile,
        temporaryPassword,
      },
      { status: 201 }
    );
  } catch (err) {
    if (createdAuthUserId) {
      await admin.auth.admin.deleteUser(createdAuthUserId);
    }
    const message = err instanceof Error ? err.message : 'Driver creation failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
