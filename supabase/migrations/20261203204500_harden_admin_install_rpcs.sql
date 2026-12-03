create or replace function private.skorzeka_admin_overview_internal()
returns jsonb language plpgsql stable security definer set search_path to ''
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
    'matches_live', (select count(*) from public.matches where status in ('live','halftime')),
    'analyses_total', (select count(*) from public.analysis_runs),
    'predictions_total', (select count(*) from public.predictions),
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

create or replace function private.skorzeka_record_install_internal(p_install_id uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_install_id is null then raise exception 'install id required' using errcode = '22023'; end if;
  insert into private.app_installations (install_id, user_id, platform)
  values (p_install_id, v_user_id, 'pwa')
  on conflict (install_id) do update set last_seen_at = now()
  where private.app_installations.user_id = v_user_id;
end;
$function$;

create or replace function public.skorzeka_admin_overview()
returns jsonb language sql stable security invoker set search_path to ''
as $function$ select private.skorzeka_admin_overview_internal(); $function$;

create or replace function public.skorzeka_record_install(p_install_id uuid)
returns void language sql security invoker set search_path to ''
as $function$ select private.skorzeka_record_install_internal(p_install_id); $function$;

revoke all on function public.skorzeka_admin_overview() from public, anon;
revoke all on function public.skorzeka_record_install(uuid) from public, anon;
grant execute on function public.skorzeka_admin_overview() to authenticated, service_role;
grant execute on function public.skorzeka_record_install(uuid) to authenticated, service_role;
revoke all on function private.skorzeka_admin_overview_internal() from public, anon;
revoke all on function private.skorzeka_record_install_internal(uuid) from public, anon;
grant usage on schema private to authenticated, service_role;
grant execute on function private.skorzeka_admin_overview_internal() to authenticated, service_role;
grant execute on function private.skorzeka_record_install_internal(uuid) to authenticated, service_role;