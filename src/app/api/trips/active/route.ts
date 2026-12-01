import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { requireDriver } from '@/lib/auth/session';
import { getMonthKey } from '@/lib/scoring/recompute-driver-month';

export async function GET() {
  const auth = await requireDriver();
  if (!auth.ok) return auth.response;

  const admin = createSupabaseAdminClient();
  const monthKey = getMonthKey();

  const [{ data: activeTrip }, { data: recentTrips }, { data: monthlyScore }] =
    await Promise.all([
      admin
        .from('trips')
        .select('*')
        .eq('driver_id', auth.ctx.userId)
        .eq('status', 'active')
        .maybeSingle(),
      admin
        .from('trips')
        .select('*')
        .eq('driver_id', auth.ctx.userId)
        .neq('status', 'active')
        .order('started_at', { ascending: false })
        .limit(10),
      admin
        .from('monthly_scores')
        .select('*')
        .eq('driver_id', auth.ctx.userId)
        .eq('month_key', monthKey)
        .maybeSingle(),
    ]);

  return NextResponse.json({
    activeTrip: activeTrip ?? null,
    recentTrips: recentTrips ?? [],
    monthlyScore: monthlyScore ?? null,
    lockoutUntil: auth.ctx.profile.lockout_until,
    isLockedOut: auth.ctx.isLockedOut,
    serverNow: auth.ctx.serverNow,
  });
}
