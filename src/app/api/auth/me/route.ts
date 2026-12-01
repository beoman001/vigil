import { NextResponse } from 'next/server';
import { getSessionContext } from '@/lib/auth/session';

export async function GET() {
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  return NextResponse.json({
    authenticated: true,
    serverNow: ctx.serverNow,
    isLockedOut: ctx.isLockedOut,
    profile: {
      id: ctx.profile.id,
      company_id: ctx.profile.company_id,
      role: ctx.profile.role,
      full_name: ctx.profile.full_name,
      driver_id: ctx.profile.driver_id,
      must_change_password: ctx.profile.must_change_password,
      is_active: ctx.profile.is_active,
      lockout_until: ctx.profile.lockout_until,
    },
    company: ctx.company,
    settings: ctx.settings,
  });
}
