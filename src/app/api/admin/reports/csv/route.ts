import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/auth/session';
import { getMonthKey } from '@/lib/scoring/recompute-driver-month';

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = String(value ?? '');
  if (/[,"\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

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
      .select('id, driver_id, full_name')
      .eq('company_id', auth.ctx.company.id)
      .eq('role', 'driver'),
  ]);

  const driverMap = new Map((drivers ?? []).map((d) => [d.id, d]));

  const headers = [
    'Month',
    'Driver ID',
    'Driver Name',
    'Driving Hours',
    'Eligible (>=20h)',
    'SafetyScore',
    'Tier',
    'Total Trip Points',
    'Trip Count',
    'Sleep Events',
    'Avg Alertness',
    'Suggested Bonus USD (SUGGESTION ONLY - Employer Decides)',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const s of scores ?? []) {
    const drv = driverMap.get(s.driver_id);
    lines.push(
      [
        monthKey,
        drv?.driver_id ?? 'VGL-0000',
        drv?.full_name ?? 'Unknown',
        s.driving_hours,
        s.eligible ? 'YES' : 'NO',
        s.eligible && s.safety_score !== null ? s.safety_score : 'Insufficient Data',
        s.tier,
        s.total_points,
        s.trip_count,
        s.sleep_events,
        s.avg_alertness,
        `SUGGESTION: $${Number(s.suggested_bonus_usd).toFixed(2)}`,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const csvBody = lines.join('\r\n');
  return new NextResponse(csvBody, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="vigil-safety-report-${monthKey}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
