create or replace function private.skorzeka_admin_overview_internal()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare result jsonb;
begin
  if not public.is_skorzeka_admin() then
    raise exception 'admin access required' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'users_total', (select count(*) from auth.users),
    'users_active', (select count(*) from public.profiles where account_status = 'active'),
    'users_suspended', (select count(*) from public.profiles where account_status = 'suspended'),
    'users_new_7d', (select count(*) from auth.users where created_at >= now() - interval '7 days'),
    'pwa_installs_total', (select count(*) from private.app_installations),
    'pwa_installs_7d', (select count(*) from private.app_installations where installed_at >= now() - interval '7 days'),
    'pwa_install_users', (select count(distinct user_id) from private.app_installations),
    'leagues_total', (select count(*) from public.leagues),
    'teams_total', (select count(*) from public.teams),
    'matches_total', (select count(*) from public.matches),
    'matches_finished', (select count(*) from public.matches where status = 'finished'),
    'matches_upcoming', (select count(*) from public.matches where status = 'scheduled' and kickoff_at > now()),
    'matches_live', (select count(*) from public.matches where status in ('live','halftime')),
    'historical_matches_total', (select count(*) from public.matches where source_payload->>'source' = 'openfootball'),
    'match_statistics_rows', (select count(*) from public.match_statistics),
    'matches_with_statistics', (select count(distinct match_id) from public.match_statistics),
    'match_events_total', (select count(*) from public.match_events),
    'player_availability_total', (select count(*) from public.player_availability),
    'players_injured', (select count(*) from public.player_availability where availability_status = 'injured'),
    'players_doubtful', (select count(*) from public.player_availability where availability_status = 'doubtful'),
    'players_suspended', (select count(*) from public.player_availability where availability_status = 'suspended'),
    'analyses_total', (select count(*) from public.analysis_runs),
    'predictions_total', (select count(*) from public.predictions),
    'last_sync', (
      select jsonb_build_object('source',source,'status',status,'started_at',started_at,
        'finished_at',finished_at,'error_message',error_message)
      from public.data_sync_runs where source = 'openfoot' order by started_at desc limit 1
    ),
    'last_live_sync', (
      select jsonb_build_object('source',source,'status',status,'started_at',started_at,
        'finished_at',finished_at,'error_message',error_message)
      from public.data_sync_runs where source = 'openfoot_live' order by started_at desc limit 1
    ),
    'last_history_sync', (
      select jsonb_build_object('source',source,'status',status,'started_at',started_at,
        'finished_at',finished_at,'error_message',error_message)
      from public.data_sync_runs where source = 'openfootball_history' order by started_at desc limit 1
    ),
    'daily_signups', (
      select coalesce(jsonb_agg(jsonb_build_object('date', to_char(d.day, 'YYYY-MM-DD'),
        'count', (select count(*) from auth.users u where u.created_at >= d.day::timestamptz
          and u.created_at < (d.day + interval '1 day')::timestamptz)) order by d.day), '[]'::jsonb)
      from generate_series(current_date - 6, current_date, interval '1 day') as d(day)
    ),
    'daily_installs', (
      select coalesce(jsonb_agg(jsonb_build_object('date', to_char(d.day, 'YYYY-MM-DD'),
        'count', (select count(*) from private.app_installations i where i.installed_at >= d.day::timestamptz
          and i.installed_at < (d.day + interval '1 day')::timestamptz)) order by d.day), '[]'::jsonb)
      from generate_series(current_date - 6, current_date, interval '1 day') as d(day)
    ),
    'recent_users', (
      select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'created_at', u.created_at,
        'last_sign_in_at', u.last_sign_in_at, 'account_status', coalesce(p.account_status, 'active'))
        order by u.created_at desc), '[]'::jsonb)
      from (select id, email, created_at, last_sign_in_at from auth.users order by created_at desc limit 8) u
      left join public.profiles p on p.id = u.id
    ),
    'generated_at', now()
  ) into result;
  return result;
end;
$function$;
