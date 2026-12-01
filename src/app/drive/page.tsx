import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { getMonthKey } from '@/lib/scoring/recompute-driver-month';
import { DriverWorkspace } from '@/components/drive/DriverWorkspace';
import type { MonthlyScore, Trip } from '@/types/domain';

export const dynamic = 'force-dynamic';

export default async function DrivePage() {
  const ctx = await getSessionContext();
  if (!ctx) {
    redirect('/login?tab=driver');
  }

  if (!ctx.profile.is_active) {
    redirect('/login?tab=driver');
  }

  if (ctx.profile.must_change_password) {
    redirect('/change-password');
  }

  if (ctx.profile.role === 'admin') {
    redirect('/admin');
  }

  const admin = createSupabaseAdminClient();
  const monthKey = getMonthKey();

  const [{ data: activeTrip }, { data: recentTrips }, { data: monthlyScore }] =
    await Promise.all([
      admin
        .from('trips')
        .select('*')
        .eq('driver_id', ctx.userId)
        .eq('status', 'active')
        .maybeSingle(),
      admin
        .from('trips')
        .select('*')
        .eq('driver_id', ctx.userId)
        .neq('status', 'active')
        .order('started_at', { ascending: false })
        .limit(10),
      admin
        .from('monthly_scores')
        .select('*')
        .eq('driver_id', ctx.userId)
        .eq('month_key', monthKey)
        .maybeSingle(),
    ]);

  return (
    <DriverWorkspace
      profile={ctx.profile}
      company={ctx.company}
      settings={ctx.settings}
      initialActiveTrip={(activeTrip as Trip | null) ?? null}
      initialRecentTrips={(recentTrips as Trip[]) ?? []}
      initialMonthlyScore={(monthlyScore as MonthlyScore | null) ?? null}
      initialLockoutUntil={ctx.profile.lockout_until}
      serverNow={ctx.serverNow}
    />
  );
}
