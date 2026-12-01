-- Grant Data API table & sequence permissions while keeping RLS + private tables locked down
grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select, update on all sequences in schema public to service_role;

grant select on public.companies to authenticated;
grant select on public.company_settings to authenticated;
grant select on public.profiles to authenticated;
grant select, insert on public.trips to authenticated;
grant select, insert on public.telemetry to authenticated;
grant select on public.events to authenticated;
grant select on public.lockout_history to authenticated;
grant select on public.driver_shifts to authenticated;
grant select on public.monthly_scores to authenticated;
grant select on public.audit_log to authenticated;

-- Keep internal rate-limit and counter tables strictly off-limits to anon/authenticated
revoke all on table public.login_attempts from public, anon, authenticated;
revoke all on table public.company_driver_counters from public, anon, authenticated;
