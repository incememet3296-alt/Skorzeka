-- Skorzeka data ingestion, model indexes, provider secrets and scheduled sync.
-- Requires the existing Skorzeka base schema and public.is_skorzeka_admin() helper.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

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

-- Centralized, admin-readable provider synchronization history.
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

-- Keep general read policies separate from admin write policies.
drop policy if exists "Admins manage matches" on public.matches;
drop policy if exists "Admins insert matches" on public.matches;
create policy "Admins insert matches" on public.matches for insert to authenticated with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins update matches" on public.matches;
create policy "Admins update matches" on public.matches for update to authenticated using ((select public.is_skorzeka_admin())) with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins delete matches" on public.matches;
create policy "Admins delete matches" on public.matches for delete to authenticated using ((select public.is_skorzeka_admin()));

drop policy if exists "Admins manage teams" on public.teams;
drop policy if exists "Admins insert teams" on public.teams;
create policy "Admins insert teams" on public.teams for insert to authenticated with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins update teams" on public.teams;
create policy "Admins update teams" on public.teams for update to authenticated using ((select public.is_skorzeka_admin())) with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins delete teams" on public.teams;
create policy "Admins delete teams" on public.teams for delete to authenticated using ((select public.is_skorzeka_admin()));

drop policy if exists "Admins manage leagues" on public.leagues;
drop policy if exists "Admins insert leagues" on public.leagues;
create policy "Admins insert leagues" on public.leagues for insert to authenticated with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins update leagues" on public.leagues;
create policy "Admins update leagues" on public.leagues for update to authenticated using ((select public.is_skorzeka_admin())) with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins delete leagues" on public.leagues;
create policy "Admins delete leagues" on public.leagues for delete to authenticated using ((select public.is_skorzeka_admin()));

drop policy if exists "Admins manage match statistics" on public.match_statistics;
drop policy if exists "Admins insert match statistics" on public.match_statistics;
create policy "Admins insert match statistics" on public.match_statistics for insert to authenticated with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins update match statistics" on public.match_statistics;
create policy "Admins update match statistics" on public.match_statistics for update to authenticated using ((select public.is_skorzeka_admin())) with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins delete match statistics" on public.match_statistics;
create policy "Admins delete match statistics" on public.match_statistics for delete to authenticated using ((select public.is_skorzeka_admin()));

drop policy if exists "Admins manage match events" on public.match_events;
drop policy if exists "Admins insert match events" on public.match_events;
create policy "Admins insert match events" on public.match_events for insert to authenticated with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins update match events" on public.match_events;
create policy "Admins update match events" on public.match_events for update to authenticated using ((select public.is_skorzeka_admin())) with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins delete match events" on public.match_events;
create policy "Admins delete match events" on public.match_events for delete to authenticated using ((select public.is_skorzeka_admin()));

drop policy if exists "Admins manage analyses" on public.analysis_runs;
drop policy if exists "Admins insert analyses" on public.analysis_runs;
create policy "Admins insert analyses" on public.analysis_runs for insert to authenticated with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins update analyses" on public.analysis_runs;
create policy "Admins update analyses" on public.analysis_runs for update to authenticated using ((select public.is_skorzeka_admin())) with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins delete analyses" on public.analysis_runs;
create policy "Admins delete analyses" on public.analysis_runs for delete to authenticated using ((select public.is_skorzeka_admin()));

drop policy if exists "Admins manage predictions" on public.predictions;
drop policy if exists "Admins insert predictions" on public.predictions;
create policy "Admins insert predictions" on public.predictions for insert to authenticated with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins update predictions" on public.predictions;
create policy "Admins update predictions" on public.predictions for update to authenticated using ((select public.is_skorzeka_admin())) with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins delete predictions" on public.predictions;
create policy "Admins delete predictions" on public.predictions for delete to authenticated using ((select public.is_skorzeka_admin()));

drop policy if exists "Admins manage app settings" on public.app_settings;
drop policy if exists "Admins insert app settings" on public.app_settings;
create policy "Admins insert app settings" on public.app_settings for insert to authenticated with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins update app settings" on public.app_settings;
create policy "Admins update app settings" on public.app_settings for update to authenticated using ((select public.is_skorzeka_admin())) with check ((select public.is_skorzeka_admin()));
drop policy if exists "Admins delete app settings" on public.app_settings;
create policy "Admins delete app settings" on public.app_settings for delete to authenticated using ((select public.is_skorzeka_admin()));

-- Vault-only secrets. These RPCs are callable by the Edge Function service role only.
create or replace function public.skorzeka_verify_cron_secret(p_secret text)
returns boolean language sql security definer set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'skorzeka_cron_secret' and decrypted_secret = p_secret);
$$;
revoke all on function public.skorzeka_verify_cron_secret(text) from public, anon, authenticated;
grant execute on function public.skorzeka_verify_cron_secret(text) to service_role;

create or replace function public.skorzeka_set_openfoot_key(p_key text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare secret_id uuid;
begin
  if p_key is null or p_key !~ '^of_live_[A-Za-z0-9_-]{12,}$' then
    raise exception 'Geçersiz OpenFoot anahtarı biçimi.';
  end if;
  select id into secret_id from vault.secrets where name = 'skorzeka_openfoot_api_key' limit 1;
  if secret_id is null then
    perform vault.create_secret(p_key, 'skorzeka_openfoot_api_key', 'Skorzeka OpenFoot free API key');
  else
    perform vault.update_secret(secret_id, p_key, 'skorzeka_openfoot_api_key', 'Skorzeka OpenFoot free API key');
  end if;
  return true;
end;
$$;
revoke all on function public.skorzeka_set_openfoot_key(text) from public, anon, authenticated;
grant execute on function public.skorzeka_set_openfoot_key(text) to service_role;

create or replace function public.skorzeka_get_openfoot_key()
returns text language sql security definer set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'skorzeka_openfoot_api_key' limit 1;
$$;
revoke all on function public.skorzeka_get_openfoot_key() from public, anon, authenticated;
grant execute on function public.skorzeka_get_openfoot_key() to service_role;

-- Generate the internal scheduler secret once. Never commit it to GitHub.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'skorzeka_cron_secret') then
    perform vault.create_secret(encode(gen_random_bytes(32), 'hex'), 'skorzeka_cron_secret', 'Skorzeka scheduled fixture sync authorization');
  end if;
end $$;

-- Run the centralized sync every six hours. The function checks the Vault secret itself.
do $$
declare existing_job record;
begin
  for existing_job in select jobid from cron.job where jobname = 'skorzeka-fixture-sync' loop
    perform cron.unschedule(existing_job.jobid);
  end loop;
  perform cron.schedule(
    'skorzeka-fixture-sync',
    '15 */6 * * *',
    $job$
      select net.http_post(
        url := 'https://xhjilyjruwpdiwchpvob.supabase.co/functions/v1/skorzeka-sync',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'skorzeka_cron_secret' limit 1)
        ),
        body := '{}'::jsonb
      );
    $job$
  );
end $$;


-- Per-user match watchlists.
create table if not exists public.user_favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  match_id uuid not null references public.matches(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(user_id, match_id)
);
create index if not exists user_favorites_user_created_idx on public.user_favorites(user_id, created_at desc);
create index if not exists user_favorites_match_idx on public.user_favorites(match_id);
alter table public.user_favorites enable row level security;
drop policy if exists "Users read own match favorites" on public.user_favorites;
create policy "Users read own match favorites" on public.user_favorites for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users save own match favorites" on public.user_favorites;
create policy "Users save own match favorites" on public.user_favorites for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users remove own match favorites" on public.user_favorites;
create policy "Users remove own match favorites" on public.user_favorites for delete to authenticated using ((select auth.uid()) = user_id);
