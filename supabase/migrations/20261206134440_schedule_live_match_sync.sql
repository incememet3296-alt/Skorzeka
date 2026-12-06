do $$
begin
  if exists (select 1 from cron.job where jobname = 'skorzeka-live-match-sync') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'skorzeka-live-match-sync';
  end if;
end $$;

select cron.schedule(
  'skorzeka-live-match-sync',
  '*/5 * * * *',
  $job$
    select net.http_post(
      url := 'https://xhjilyjruwpdiwchpvob.supabase.co/functions/v1/skorzeka-live-sync',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'skorzeka_cron_secret' limit 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $job$
);
