import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isSupabaseAdminConfigured } from '@/lib/supabase/env';
import { registerCompanySchema } from '@/lib/validation/schemas';
import {
  getClientIp,
  slugifyCompanyName,
  verifySameOrigin,
  writeAuditLog,
} from '@/lib/auth/security';

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      {
        error:
          'Backend database is not configured yet. Copy .env.example to .env.local with your Supabase URL, anon key, and service role key, then restart the server.',
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = registerCompanySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Validation error' },
      { status: 400 }
    );
  }

  const { companyName, fullName, email, password } = parsed.data;
  const admin = createSupabaseAdminClient();
  const ip = getClientIp(request);

  let createdUserId: string | null = null;
  let createdCompanyId: string | null = null;

  try {
    const { data: userRes, error: createUserError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        role: 'admin',
      },
    });

    if (createUserError || !userRes.user) {
      const status = createUserError?.message?.toLowerCase().includes('already') ? 409 : 400;
      return NextResponse.json(
        { error: createUserError?.message || 'Unable to register administrator account' },
        { status }
      );
    }

    createdUserId = userRes.user.id;

    const { data: company, error: companyError } = await admin
      .from('companies')
      .insert({
        name: companyName,
        slug: slugifyCompanyName(companyName),
        is_demo: false,
      })
      .select('*')
      .single();

    if (companyError || !company) {
      throw new Error(companyError?.message || 'Failed to create company');
    }
    createdCompanyId = company.id;

    const [{ error: settingsErr }, { error: counterErr }, { error: profileErr }] =
      await Promise.all([
        admin.from('company_settings').insert({ company_id: company.id }),
        admin.from('company_driver_counters').insert({ company_id: company.id, last_seq: 0 }),
        admin.from('profiles').insert({
          id: createdUserId,
          company_id: company.id,
          role: 'admin',
          full_name: fullName,
          email,
          driver_id: null,
          must_change_password: false,
          is_active: true,
        }),
      ]);

    if (settingsErr || counterErr || profileErr) {
      throw new Error(
        settingsErr?.message || counterErr?.message || profileErr?.message || 'Database setup failed'
      );
    }

    await writeAuditLog(admin, {
      companyId: company.id,
      actorId: createdUserId,
      action: 'company.registered',
      targetId: company.id,
      details: { companyName, adminEmail: email },
      ipAddress: ip,
    });

    // Establish authenticated SSR cookie session
    const supabase = await createSupabaseServerClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      return NextResponse.json(
        {
          registered: true,
          message: 'Company created. Please log in with your email and password.',
          redirectTo: '/login',
        },
        { status: 201 }
      );
    }

    return NextResponse.json(
      {
        registered: true,
        company: { id: company.id, name: company.name, slug: company.slug },
        redirectTo: '/admin',
      },
      { status: 201 }
    );
  } catch (err) {
    // Transaction-safe rollback of partially created records
    if (createdCompanyId) {
      await admin.from('companies').delete().eq('id', createdCompanyId);
    }
    if (createdUserId) {
      await admin.auth.admin.deleteUser(createdUserId);
    }
    const message = err instanceof Error ? err.message : 'Registration failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
