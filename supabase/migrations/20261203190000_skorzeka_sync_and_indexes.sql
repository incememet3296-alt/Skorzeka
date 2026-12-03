-- Skorzeka data ingestion, model performance indexes and scheduled sync.
-- Existing base tables (matches, teams, leagues, predictions, analysis_runs) are prerequisites.

create index if not exists matches_home_team_kickoff_idx on public.matches(home_team_id, kickoff_at desc);
create index if not exists matches_away_team_kickoff_idx on public.matches(away_team_id, kickoff_at desc);
create index if not exists matches_status_kickoff_idx on public.matches(status, kickoff_at);
create index if not exists match_statistics_team_captured_idx on public.match_statistics(team_id, captured_at desc);
create index if not exists match_events_team_idx on public.match_events(team_id);
create index if not exists predictions_match_result_idx on public.predictions(match_id, result);
create index if not exists predictions_analysis_run_idx on public.predictions(analysis_run_id);
create index if not exists admin_audit_logs_actor_idx on public.admin_audit_logs(actor_user_id);
create index if not exists app_settings_updated_by_idx on public.app_settings(updated_by);
create index if not exists app_installations_user_idx on private.app_installations(user_id);

create table if not exists public.data_sync_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running','success','partial','failed','blocked')),
  events_seen integer not null default 0,
  events_inserted integer not null default 0,
  events_updated integer not null default 0,
  error_message text,
  details jsonb not null default '{}'::jsonb
);
create index if not exists data_sync_runs_started_idx on public.data_sync_runs(started_at desc);
alter table public.data_sync_runs enable row level security;
drop policy if exists "Admins read data sync runs" on public.data_sync_runs;
create policy "Admins read data sync runs" on public.data_sync_runs for select to authenticated using ((select public.is_skorzeka_admin()));

create or replace function public.skorzeka_verify_cron_secret(p_secret text)
returns boolean language sql security definer set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'skorzeka_cron_secret' and decrypted_secret = p_secret);
$$;
revoke all on function public.skorzeka_verify_cron_secret(text) from public, anon, authenticated;
grant execute on function public.skorzeka_verify_cron_secret(text) to service_role;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- The secret is generated once in Vault and is not stored in source control.
-- The cron job invokes the sync Edge Function every six hours.
