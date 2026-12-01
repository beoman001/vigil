import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Company, CompanySettings, Profile } from '@/types/domain';

export interface SessionContext {
  userId: string;
  profile: Profile;
  company: Company;
  settings: CompanySettings;
  isLockedOut: boolean;
  serverNow: string;
}

export function isProfileLocked(lockoutUntil: string | null, nowMs = Date.now()): boolean {
  if (!lockoutUntil) return false;
  return new Date(lockoutUntil).getTime() > nowMs;
}

export async function getSessionContext(): Promise<SessionContext | null> {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return null;
    }

    const admin = createSupabaseAdminClient();
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError || !profile) {
      return null;
    }

    const [{ data: company }, { data: settings }] = await Promise.all([
      admin.from('companies').select('*').eq('id', profile.company_id).single(),
      admin.from('company_settings').select('*').eq('company_id', profile.company_id).single(),
    ]);

    if (!company || !settings) {
      return null;
    }

    const now = new Date();
    return {
      userId: user.id,
      profile: profile as Profile,
      company: company as Company,
      settings: settings as CompanySettings,
      isLockedOut: isProfileLocked(profile.lockout_until, now.getTime()),
      serverNow: now.toISOString(),
    };
  } catch {
    return null;
  }
}

export async function requireAuth(): Promise<
  | { ok: true; ctx: SessionContext }
  | { ok: false; response: NextResponse }
> {
  const ctx = await getSessionContext();
  if (!ctx) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
    };
  }
  if (!ctx.profile.is_active) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Account is deactivated. Contact your fleet administrator.' },
        { status: 403 }
      ),
    };
  }
  return { ok: true, ctx };
}

export async function requireAdmin(): Promise<
  | { ok: true; ctx: SessionContext }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireAuth();
  if (!auth.ok) return auth;

  if (auth.ctx.profile.role !== 'admin') {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Administrator access required' }, { status: 403 }),
    };
  }

  return auth;
}

export async function requireDriver(): Promise<
  | { ok: true; ctx: SessionContext }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireAuth();
  if (!auth.ok) return auth;

  if (auth.ctx.profile.role !== 'driver') {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Driver access required' }, { status: 403 }),
    };
  }

  if (auth.ctx.profile.must_change_password) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Password change required before accessing driver operations.' },
        { status: 403 }
      ),
    };
  }

  return auth;
}
