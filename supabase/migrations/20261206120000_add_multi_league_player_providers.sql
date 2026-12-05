-- SKORZE AI: multi-league player data providers and secure API-Football key storage
-- The provider key is stored in Supabase Vault and is never exposed to client queries.

create or replace function public.skorzeka_get_api_football_key()
returns text
language sql
security definer
set search_path = public, vault
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = 'skorzeka_api_football_key'
  limit 1;
$$;

create or replace function public.skorzeka_set_api_football_key(p_key text)
returns boolean
language plpgsql
security definer
set search_path = public, vault, cron
as $$
declare
  secret_id uuid;
  schedule_row record;
  command_text text;
  endpoint_url text := 'https://xhjilyjruwpdiwchpvob.supabase.co/functions/v1/skorzeka-api-football-player-sync';
begin
  if p_key is null or length(trim(p_key)) < 20 or length(trim(p_key)) > 200
     or trim(p_key) !~ '^[A-Za-z0-9._-]+$' then
    raise exception 'API-Football anahtar biçimi geçersiz.';
  end if;
  select id into secret_id from vault.secrets where name = 'skorzeka_api_football_key' limit 1;
  if secret_id is null then
    perform vault.create_secret(trim(p_key), 'skorzeka_api_football_key', 'SKORZE AI API-Football player data key');
  else
    perform vault.update_secret(secret_id, trim(p_key), 'skorzeka_api_football_key', 'SKORZE AI API-Football player data key');
  end if;

  for schedule_row in
    select * from (values
      ('skorzeka-api-football-super-lig-1','15 3 * * *','Süper Lig'),
      ('skorzeka-api-football-super-lig-2','45 3 * * *','Süper Lig'),
      ('skorzeka-api-football-super-lig-3','15 4 * * *','Süper Lig'),
      ('skorzeka-api-football-premier-1','45 4 * * 1','Premier League'),
      ('skorzeka-api-football-premier-2','15 5 * * 1','Premier League'),
      ('skorzeka-api-football-laliga-1','45 4 * * 2','La Liga'),
      ('skorzeka-api-football-laliga-2','15 5 * * 2','La Liga'),
      ('skorzeka-api-football-bundesliga-1','45 4 * * 3','Bundesliga'),
      ('skorzeka-api-football-bundesliga-2','15 5 * * 3','Bundesliga'),
      ('skorzeka-api-football-seriea-1','45 4 * * 4','Serie A'),
      ('skorzeka-api-football-seriea-2','15 5 * * 4','Serie A'),
      ('skorzeka-api-football-ligue1-1','45 4 * * 5','Ligue 1'),
      ('skorzeka-api-football-ligue1-2','15 5 * * 5','Ligue 1'),
      ('skorzeka-api-football-eredivisie-1','45 4 * * 6','Eredivisie'),
      ('skorzeka-api-football-eredivisie-2','15 5 * * 6','Eredivisie'),
      ('skorzeka-api-football-primeira-1','45 4 * * 0','Primeira Liga'),
      ('skorzeka-api-football-primeira-2','15 5 * * 0','Primeira Liga'),
      ('skorzeka-api-football-ucl-1','45 5 * * 1','UEFA Champions League'),
      ('skorzeka-api-football-ucl-2','15 6 * * 1','UEFA Champions League'),
      ('skorzeka-api-football-uel-1','45 5 * * 2','UEFA Europa League'),
      ('skorzeka-api-football-uel-2','15 6 * * 2','UEFA Europa League'),
      ('skorzeka-api-football-uecl-1','45 5 * * 3','UEFA Conference League'),
      ('skorzeka-api-football-uecl-2','15 6 * * 3','UEFA Conference League')
    ) as s(job_name, cron_schedule, league_name)
  loop
    if not exists (select 1 from cron.job where jobname = schedule_row.job_name) then
      command_text := format(
        $cmd$select net.http_post(
          url := %L,
          headers := jsonb_build_object(
            'Content-Type','application/json',
            'x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='skorzeka_cron_secret' limit 1)
          ),
          body := %L::jsonb,
          timeout_milliseconds := 120000
        );$cmd$,
        endpoint_url,
        jsonb_build_object('league', schedule_row.league_name)::text
      );
      perform cron.schedule(schedule_row.job_name, schedule_row.cron_schedule, command_text);
    end if;
  end loop;
  return true;
end;
$$;

revoke all on function public.skorzeka_set_api_football_key(text) from public, anon, authenticated;
revoke all on function public.skorzeka_get_api_football_key() from public, anon, authenticated;
grant execute on function public.skorzeka_set_api_football_key(text) to service_role;
grant execute on function public.skorzeka_get_api_football_key() to service_role;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'skorzeka-super-lig-player-sync-daily') then
    perform cron.schedule(
      'skorzeka-super-lig-player-sync-daily',
      '15 3 * * *',
      $job$
        select net.http_post(
          url := 'https://xhjilyjruwpdiwchpvob.supabase.co/functions/v1/skorzeka-multi-league-player-sync',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'skorzeka_cron_secret' limit 1)
          ),
          body := '{"league":"Süper Lig"}'::jsonb,
          timeout_milliseconds := 120000
        );
      $job$
    );
  end if;
end $$;
