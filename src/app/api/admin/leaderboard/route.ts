import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/auth/session';
import { getMonthKey, recomputeDriverMonthlyScore } from '@/lib/scoring/recompute-driver-month';
import { getClientIp, verifySameOrigin, writeAuditLog } from '@/lib/auth/security';

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const monthKeyParam = url.searchParams.get('month');
  const monthKey =
    monthKeyParam && /^\d{4}-\d{2}$/.test(monthKeyParam)
      ? monthKeyParam
      : getMonthKey();

  const admin = createSupabaseAdminClient();
  const [{ data: scores }, { data: drivers }] = await Promise.all([
    admin
      .from('monthly_scores')
      .select('*')
      .eq('company_id', auth.ctx.company.id)
      .eq('month_key', monthKey),
    admin
      .from('profiles')
      .select('id, driver_id, full_name, is_active, lockout_until')
      .eq('company_id', auth.ctx.company.id)
      .eq('role', 'driver'),
  ]);

  const driverMap = new Map((drivers ?? []).map((d) => [d.id, d]));
  const rows = (scores ?? []).map((s) => {
    const drv = driverMap.get(s.driver_id);
    return {
      ...s,
      driver_code: drv?.driver_id ?? 'VGL-0000',
      full_name: drv?.full_name ?? 'Driver',
      is_active: drv?.is_active ?? true,
    };
  });

  rows.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    return (b.safety_score ?? -1) - (a.safety_score ?? -1);
  });

  const eligibleRows = rows.filter((r) => r.eligible && r.safety_score !== null);
  const driverOfTheMonth = eligibleRows[0] ?? null;
  const needsAttention = rows.filter(
    (r) =>
      r.tier === 'Coaching Needed' ||
      r.tier === 'Safety Review' ||
      r.sleep_events > 0
  );

  return NextResponse.json({
    monthKey,
    rows,
    driverOfTheMonth,
    needsAttention,
  });
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let monthKey = getMonthKey();
  try {
    const body = await request.json();
    if (body?.month && /^\d{4}-\d{2}$/.test(body.month)) {
      monthKey = body.month;
    }
  } catch {
    // Default current month
  }

  const admin = createSupabaseAdminClient();
  const { data: drivers } = await admin
    .from('profiles')
    .select('id')
    .eq('company_id', auth.ctx.company.id)
    .eq('role', 'driver');

  for (const drv of drivers ?? []) {
    await recomputeDriverMonthlyScore(admin, auth.ctx.company.id, drv.id, monthKey);
  }

  await writeAuditLog(admin, {
    companyId: auth.ctx.company.id,
    actorId: auth.ctx.userId,
    action: 'scores.recomputed',
    details: { monthKey, driverCount: drivers?.length ?? 0 },
    ipAddress: getClientIp(request),
  });

  return NextResponse.json({ recomputed: true, monthKey, count: drivers?.length ?? 0 });
}
