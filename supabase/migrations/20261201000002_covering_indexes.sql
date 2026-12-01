create index if not exists idx_audit_log_actor_id on public.audit_log(actor_id);
create index if not exists idx_driver_shifts_company_id on public.driver_shifts(company_id);
create index if not exists idx_events_trip_id on public.events(trip_id);
create index if not exists idx_lockout_history_company_id on public.lockout_history(company_id);
create index if not exists idx_lockout_history_overridden_by on public.lockout_history(overridden_by);
create index if not exists idx_lockout_history_trip_id on public.lockout_history(trip_id);
create index if not exists idx_telemetry_driver_recorded on public.telemetry(driver_id, recorded_at asc);
