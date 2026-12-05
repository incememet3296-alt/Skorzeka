do $$
begin
  if exists (select 1 from cron.job where jobname = 'skorzeka-prediction-review') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'skorzeka-prediction-review';
  end if;
end $$;

select cron.schedule(
  'skorzeka-prediction-review',
  '*/15 * * * *',
  $job$
    select net.http_post(
      url := 'https://xhjilyjruwpdiwchpvob.supabase.co/functions/v1/skorzeka-review',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'skorzeka_cron_secret' limit 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $job$
);
