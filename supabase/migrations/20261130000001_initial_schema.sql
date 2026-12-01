-- ============================================================================
-- VIGIL — Initial Database Schema, Atomic Functions, RLS, and Retention
-- ============================================================================

create extension if not exists "pgcrypto";

-- Sequence for globally unique Driver IDs (VGL-0001, VGL-0002, ...)
create sequence if not exists public.global_driver_id_seq start with 1 increment by 1 no cycle;

-- ----------------------------------------------------------------------------
-- 1. COMPANIES & SETTINGS
-- ----------------------------------------------------------------------------
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.company_settings (
  company_id uuid primary key references public.companies(id) on delete cascade,
  speed_limit_kmh integer not null default 80 check (speed_limit_kmh between 20 and 160),
  ear_threshold numeric(4,3) not null default 0.210 check (ear_threshold between 0.100 and 0.400),
  perclos_threshold numeric(4,3) not null default 0.300 check (perclos_threshold between 0.050 and 0.800),
  lockout_duration_minutes integer not null default 30 check (lockout_duration_minutes between 5 and 240),
  max_daily_driving_hours numeric(4,2) not null default 9.00 check (max_daily_driving_hours between 4.00 and 16.00),
  retention_days integer not null default 90 check (retention_days between 7 and 365),
  updated_at timestamptz not null default now()
);

create table if not exists public.company_driver_counters (
  company_id uuid primary key references public.companies(id) on delete cascade,
  last_seq integer not null default 0 check (last_seq >= 0),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. PROFILES (Admins & Drivers)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  role text not null check (role in ('admin', 'driver')),
  full_name text not null check (char_length(trim(full_name)) between 2 and 120),
  email text,
  driver_id text unique check (driver_id is null or driver_id ~ '^VGL-\d{4,}$'),
  must_change_password boolean not null default false,
  is_active boolean not null default true,
  lockout_until timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_driver_has_id check (
    (role = 'driver' and driver_id is not null) or
    (role = 'admin')
  )
);

create index if not exists idx_profiles_company_role on public.profiles(company_id, role);
create index if not exists idx_profiles_driver_id on public.profiles(driver_id) where driver_id is not null;

-- ----------------------------------------------------------------------------
-- 3. TRIPS & TELEMETRY
-- ----------------------------------------------------------------------------
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  mode text not null check (mode in ('simulator', 'gps')),
  status text not null default 'active' check (status in ('active', 'completed', 'interrupted')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  distance_km numeric(10,3) not null default 0 check (distance_km >= 0),
  max_speed_kmh numeric(6,2) not null default 0 check (max_speed_kmh >= 0),
  avg_speed_kmh numeric(6,2) not null default 0 check (avg_speed_kmh >= 0),
  avg_alertness numeric(5,2) not null default 100 check (avg_alertness between 0 and 100),
  alert_seconds integer not null default 0 check (alert_seconds >= 0),
  distracted_seconds integer not null default 0 check (distracted_seconds >= 0),
  drowsy_seconds integer not null default 0 check (drowsy_seconds >= 0),
  sleeping_seconds integer not null default 0 check (sleeping_seconds >= 0),
  speeding_seconds integer not null default 0 check (speeding_seconds >= 0),
  sleep_events_count integer not null default 0 check (sleep_events_count >= 0),
  harsh_brakes_count integer not null default 0 check (harsh_brakes_count >= 0),
  points_earned integer not null default 0,
  clean_trip_bonus integer not null default 0 check (clean_trip_bonus >= 0),
  start_lat double precision,
  start_lng double precision,
  end_lat double precision,
  end_lng double precision,
  is_simulated_coords boolean not null default false,
  created_at timestamptz not null default now()
);

-- Prevent simultaneous active trips for the same driver
create unique index if not exists idx_unique_active_trip_per_driver
  on public.trips(driver_id) where status = 'active';
create index if not exists idx_trips_company_started on public.trips(company_id, started_at desc);
create index if not exists idx_trips_driver_started on public.trips(driver_id, started_at desc);

create table if not exists public.telemetry (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  idempotency_key text not null,
  recorded_at timestamptz not null,
  state text not null check (state in ('ALERT', 'DISTRACTED', 'DROWSY', 'SLEEPING')),
  alertness numeric(5,2) not null check (alertness between 0 and 100),
  speed_kmh numeric(6,2) not null check (speed_kmh >= 0),
  latitude double precision,
  longitude double precision,
  is_simulated boolean not null default false,
  ear numeric(5,4) check (ear is null or (ear >= 0 and ear <= 1)),
  perclos numeric(5,4) check (perclos is null or (perclos >= 0 and perclos <= 1)),
  created_at timestamptz not null default now(),
  constraint uq_telemetry_trip_idempotency unique (trip_id, idempotency_key)
);

create index if not exists idx_telemetry_trip_recorded on public.telemetry(trip_id, recorded_at asc);
create index if not exists idx_telemetry_company_recorded on public.telemetry(company_id, recorded_at desc);

-- ----------------------------------------------------------------------------
-- 4. SAFETY EVENTS & LOCKOUT HISTORY
-- ----------------------------------------------------------------------------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  trip_id uuid references public.trips(id) on delete set null,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null check (event_type in (
    'drowsy_l1', 'drowsy_l2', 'sleep_l3', 'yawn', 'head_nod',
    'looking_away', 'no_face', 'speeding', 'harsh_brake',
    'long_shift', 'lockout_created', 'lockout_override'
  )),
  severity text not null check (severity in ('info', 'warning', 'critical')),
  incident_key text,
  message text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_events_unique_incident
  on public.events(driver_id, incident_key) where incident_key is not null;
create index if not exists idx_events_company_created on public.events(company_id, created_at desc);
create index if not exists idx_events_driver_created on public.events(driver_id, created_at desc);

create table if not exists public.lockout_history (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  trip_id uuid references public.trips(id) on delete set null,
  incident_key text,
  reason text not null,
  locked_at timestamptz not null default now(),
  lockout_until timestamptz not null,
  overridden_at timestamptz,
  overridden_by uuid references public.profiles(id) on delete set null,
  override_reason text
);

create unique index if not exists idx_lockout_unique_incident
  on public.lockout_history(driver_id, incident_key) where incident_key is not null;
create index if not exists idx_lockout_driver_locked on public.lockout_history(driver_id, locked_at desc);

-- ----------------------------------------------------------------------------
-- 5. DRIVER SHIFTS & MONTHLY SCORES
-- ----------------------------------------------------------------------------
create table if not exists public.driver_shifts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz,
  driving_seconds integer not null default 0 check (driving_seconds >= 0),
  rest_hours_since_prev numeric(6,2),
  created_at timestamptz not null default now()
);

create index if not exists idx_shifts_driver_started on public.driver_shifts(driver_id, started_at desc);

create table if not exists public.monthly_scores (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  driving_hours numeric(8,2) not null default 0 check (driving_hours >= 0),
  avg_alertness numeric(5,2) not null default 0 check (avg_alertness between 0 and 100),
  sleep_score numeric(5,2) not null default 0 check (sleep_score between 0 and 100),
  speed_score numeric(5,2) not null default 0 check (speed_score between 0 and 100),
  rest_score numeric(5,2) not null default 0 check (rest_score between 0 and 100),
  workload_score numeric(5,2) not null default 0 check (workload_score between 0 and 100),
  consistency_score numeric(5,2) not null default 0 check (consistency_score between 0 and 100),
  safety_score numeric(5,2) check (safety_score is null or (safety_score between 0 and 100)),
  tier text not null check (tier in (
    'Gold', 'Silver', 'Standard', 'Coaching Needed', 'Safety Review', 'Insufficient Data'
  )),
  eligible boolean not null default false,
  total_points integer not null default 0,
  trip_count integer not null default 0 check (trip_count >= 0),
  sleep_events integer not null default 0 check (sleep_events >= 0),
  suggested_bonus_usd numeric(10,2) not null default 0 check (suggested_bonus_usd >= 0),
  computed_at timestamptz not null default now(),
  constraint uq_monthly_scores_driver_month unique (driver_id, month_key)
);

create index if not exists idx_monthly_scores_company_month on public.monthly_scores(company_id, month_key);

-- ----------------------------------------------------------------------------
-- 6. AUDIT LOG & PERSISTENT LOGIN RATE LIMITING
-- ----------------------------------------------------------------------------
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  ip_address text,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_company_created on public.audit_log(company_id, created_at desc);

create table if not exists public.login_attempts (
  identifier_key text primary key,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  first_attempt_at timestamptz not null default now(),
  last_attempt_at timestamptz not null default now(),
  locked_until timestamptz
);

-- ----------------------------------------------------------------------------
-- 7. ATOMIC DATABASE FUNCTIONS (SECURITY DEFINER)
-- ----------------------------------------------------------------------------

create schema if not exists app_private;
revoke all on schema app_private from public;
grant usage on schema app_private to authenticated, service_role;

-- Helper: get current authenticated user's company_id (kept out of public API)
create or replace function app_private.current_user_company_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select company_id from public.profiles where id = (select auth.uid());
$$;

-- Helper: get current authenticated user's role (kept out of public API)
create or replace function app_private.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = (select auth.uid());
$$;

revoke all on function app_private.current_user_company_id() from public;
grant execute on function app_private.current_user_company_id() to authenticated, service_role;

revoke all on function app_private.current_user_role() from public;
grant execute on function app_private.current_user_role() to authenticated, service_role;

-- Atomic Driver ID generator (thread/concurrency safe)
create or replace function public.next_driver_id(p_company_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_global_seq bigint;
begin
  -- Track per-company counter atomically
  insert into public.company_driver_counters(company_id, last_seq, updated_at)
  values (p_company_id, 1, now())
  on conflict (company_id)
  do update set
    last_seq = public.company_driver_counters.last_seq + 1,
    updated_at = now();

  -- Allocate globally unique VGL-XXXX sequence number
  v_global_seq := nextval('public.global_driver_id_seq');

  -- Ensure no collision if seed data inserted higher numbers
  while exists (select 1 from public.profiles where driver_id = 'VGL-' || lpad(v_global_seq::text, 4, '0')) loop
    v_global_seq := nextval('public.global_driver_id_seq');
  end loop;

  return 'VGL-' || lpad(v_global_seq::text, 4, '0');
end;
$$;

-- Atomic sleeping incident + persistent lockout creator
create or replace function public.record_sleep_incident(
  p_driver_id uuid,
  p_trip_id uuid,
  p_incident_key text,
  p_duration_minutes integer default 30,
  p_message text default 'L3 Sleeping event detected — automatic safety lockout applied'
)
returns table(lockout_until timestamptz, created_new boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company_id uuid;
  v_lockout_until timestamptz;
  v_inserted_id uuid;
begin
  select company_id into v_company_id from public.profiles where id = p_driver_id;
  if v_company_id is null then
    raise exception 'Driver profile not found';
  end if;

  v_lockout_until := now() + make_interval(mins => greatest(5, p_duration_minutes));

  -- Deduplicate per incident_key
  insert into public.events(company_id, trip_id, driver_id, event_type, severity, incident_key, message, metadata)
  values (
    v_company_id,
    p_trip_id,
    p_driver_id,
    'sleep_l3',
    'critical',
    p_incident_key,
    p_message,
    jsonb_build_object('duration_minutes', p_duration_minutes)
  )
  on conflict (driver_id, incident_key) where incident_key is not null
  do nothing
  returning id into v_inserted_id;

  if v_inserted_id is null then
    -- Already recorded for this incident
    select p.lockout_until into v_lockout_until from public.profiles p where p.id = p_driver_id;
    return query select v_lockout_until, false;
    return;
  end if;

  insert into public.lockout_history(company_id, driver_id, trip_id, incident_key, reason, locked_at, lockout_until)
  values (v_company_id, p_driver_id, p_trip_id, p_incident_key, p_message, now(), v_lockout_until)
  on conflict (driver_id, incident_key) where incident_key is not null
  do nothing;

  update public.profiles
  set lockout_until = greatest(coalesce(profiles.lockout_until, now()), v_lockout_until),
      updated_at = now()
  where id = p_driver_id
  returning profiles.lockout_until into v_lockout_until;

  if p_trip_id is not null then
    update public.trips
    set sleep_events_count = sleep_events_count + 1
    where id = p_trip_id and driver_id = p_driver_id;
  end if;

  return query select v_lockout_until, true;
end;
$$;

-- Telemetry retention cleanup (90 days default per company_settings.retention_days)
create or replace function public.cleanup_expired_telemetry()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer := 0;
begin
  delete from public.telemetry t
  using public.company_settings cs
  where t.company_id = cs.company_id
    and t.recorded_at < now() - make_interval(days => cs.retention_days);

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

-- Restrict RPC execution from public, anon, and authenticated roles
revoke all on function public.next_driver_id(uuid) from public, anon, authenticated;
grant execute on function public.next_driver_id(uuid) to service_role;

revoke all on function public.record_sleep_incident(uuid, uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.record_sleep_incident(uuid, uuid, text, integer, text) to service_role;

revoke all on function public.cleanup_expired_telemetry() from public, anon, authenticated;
grant execute on function public.cleanup_expired_telemetry() to service_role;

revoke all on table public.login_attempts from public, anon, authenticated;
revoke all on table public.company_driver_counters from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------
alter table public.companies enable row level security;
alter table public.company_settings enable row level security;
alter table public.company_driver_counters enable row level security;
alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.telemetry enable row level security;
alter table public.events enable row level security;
alter table public.lockout_history enable row level security;
alter table public.driver_shifts enable row level security;
alter table public.monthly_scores enable row level security;
alter table public.audit_log enable row level security;
alter table public.login_attempts enable row level security;

-- companies: members can only read their own company
create policy "companies_select_own" on public.companies
  for select to authenticated
  using (id = app_private.current_user_company_id());

-- company_settings: members can read their own company settings
create policy "company_settings_select_own" on public.company_settings
  for select to authenticated
  using (company_id = app_private.current_user_company_id());

-- profiles: users read self; admins read all in own company. No direct client writes.
create policy "profiles_select_self_or_company_admin" on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (app_private.current_user_role() = 'admin' and company_id = app_private.current_user_company_id())
  );

-- trips: drivers read/insert own; admins read all in own company
create policy "trips_select_own_or_company_admin" on public.trips
  for select to authenticated
  using (
    driver_id = (select auth.uid())
    or (app_private.current_user_role() = 'admin' and company_id = app_private.current_user_company_id())
  );

create policy "trips_insert_own" on public.trips
  for insert to authenticated
  with check (
    driver_id = (select auth.uid())
    and company_id = app_private.current_user_company_id()
  );

-- telemetry: drivers read/insert own; admins read all in own company
create policy "telemetry_select_own_or_company_admin" on public.telemetry
  for select to authenticated
  using (
    driver_id = (select auth.uid())
    or (app_private.current_user_role() = 'admin' and company_id = app_private.current_user_company_id())
  );

create policy "telemetry_insert_own" on public.telemetry
  for insert to authenticated
  with check (
    driver_id = (select auth.uid())
    and company_id = app_private.current_user_company_id()
  );

-- events: drivers read own; admins read all in own company
create policy "events_select_own_or_company_admin" on public.events
  for select to authenticated
  using (
    driver_id = (select auth.uid())
    or (app_private.current_user_role() = 'admin' and company_id = app_private.current_user_company_id())
  );

-- lockout_history: drivers read own; admins read all in own company
create policy "lockout_history_select_own_or_company_admin" on public.lockout_history
  for select to authenticated
  using (
    driver_id = (select auth.uid())
    or (app_private.current_user_role() = 'admin' and company_id = app_private.current_user_company_id())
  );

-- driver_shifts: drivers read own; admins read all in own company
create policy "driver_shifts_select_own_or_company_admin" on public.driver_shifts
  for select to authenticated
  using (
    driver_id = (select auth.uid())
    or (app_private.current_user_role() = 'admin' and company_id = app_private.current_user_company_id())
  );

-- monthly_scores: drivers read own; admins read all in own company
create policy "monthly_scores_select_own_or_company_admin" on public.monthly_scores
  for select to authenticated
  using (
    driver_id = (select auth.uid())
    or (app_private.current_user_role() = 'admin' and company_id = app_private.current_user_company_id())
  );

-- audit_log: admins only in own company
create policy "audit_log_select_company_admin" on public.audit_log
  for select to authenticated
  using (
    app_private.current_user_role() = 'admin'
    and company_id = app_private.current_user_company_id()
  );

-- ----------------------------------------------------------------------------
-- 9. REALTIME PUBLICATION
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.events;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.trips;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.profiles;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
