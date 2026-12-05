-- Daily refresh of Premier League player season totals and availability.
select cron.schedule(
  'skorzeka-player-data-sync',
  '45 2 * * *',
  $job$
    select net.http_post(
      url := 'https://xhjilyjruwpdiwchpvob.supabase.co/functions/v1/skorzeka-player-sync',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'skorzeka_cron_secret' limit 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $job$
);
