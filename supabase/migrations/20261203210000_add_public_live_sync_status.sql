create or replace function private.skorzeka_live_status_internal()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((
    select jsonb_build_object(
      'status', r.status,
      'started_at', r.started_at,
      'finished_at', r.finished_at,
      'events_seen', r.events_seen,
      'events_updated', r.events_updated
    )
    from public.data_sync_runs r
    where r.source = 'openfoot_live'
    order by r.started_at desc
    limit 1
  ), jsonb_build_object('status', 'unknown'));
$function$;

create or replace function public.skorzeka_live_status()
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $function$
  select private.skorzeka_live_status_internal();
$function$;

revoke all on function public.skorzeka_live_status() from public, anon;
grant execute on function public.skorzeka_live_status() to authenticated, service_role;
revoke all on function private.skorzeka_live_status_internal() from public, anon;
grant usage on schema private to authenticated, service_role;
grant execute on function private.skorzeka_live_status_internal() to authenticated, service_role;