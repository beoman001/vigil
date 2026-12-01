import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/auth/session';
import { companySettingsSchema } from '@/lib/validation/schemas';
import { getClientIp, verifySameOrigin, writeAuditLog } from '@/lib/auth/security';

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  return NextResponse.json({ settings: auth.ctx.settings });
}

export async function PATCH(request: Request) {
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

  const parsed = companySettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: updated, error } = await admin
    .from('company_settings')
    .update({
      ...parsed.data,
      updated_at: new Date().toISOString(),
    })
    .eq('company_id', auth.ctx.company.id)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || 'Failed to update settings' },
      { status: 500 }
    );
  }

  await writeAuditLog(admin, {
    companyId: auth.ctx.company.id,
    actorId: auth.ctx.userId,
    action: 'company.settings_updated',
    targetId: auth.ctx.company.id,
    details: parsed.data,
    ipAddress: getClientIp(request),
  });

  return NextResponse.json({ settings: updated });
}
