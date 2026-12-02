import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireAuth } from '@/lib/auth/session';
import { changePasswordSchema } from '@/lib/validation/schemas';
import { driverIdToAuthEmail, getClientIp, verifySameOrigin, writeAuditLog } from '@/lib/auth/security';

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { error: updateAuthError } = await admin.auth.admin.updateUserById(auth.ctx.userId, {
    password: parsed.data.newPassword,
  });

  if (updateAuthError) {
    return NextResponse.json(
      { error: updateAuthError.message || 'Unable to update password' },
      { status: 400 }
    );
  }

  const { error: profileError } = await admin
    .from('profiles')
    .update({
      must_change_password: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', auth.ctx.userId);

  if (profileError) {
    return NextResponse.json({ error: 'Failed to update profile state' }, { status: 500 });
  }

  // Re-issue a fresh SSR session cookie so updating via admin API does not force a re-login
  const authEmail =
    auth.ctx.profile.email ||
    (auth.ctx.profile.driver_id ? driverIdToAuthEmail(auth.ctx.profile.driver_id) : null);
  if (authEmail) {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signInWithPassword({
      email: authEmail,
      password: parsed.data.newPassword,
    });
  }

  await writeAuditLog(admin, {
    companyId: auth.ctx.company.id,
    actorId: auth.ctx.userId,
    action: 'user.password_changed',
    targetId: auth.ctx.userId,
    details: { role: auth.ctx.profile.role },
    ipAddress: getClientIp(request),
  });

  return NextResponse.json({
    updated: true,
    redirectTo: auth.ctx.profile.role === 'admin' ? '/admin' : '/drive',
  });
}
