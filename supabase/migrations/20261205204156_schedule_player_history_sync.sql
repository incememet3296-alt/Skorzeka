-- Incrementally refresh 30 FPL player histories each hour.
select cron.schedule(
  'skorzeka-player-history-sync-hourly',
  '10 * * * *',
  $job$
    select net.http_post(
      url := 'https://xhjilyjruwpdiwchpvob.supabase.co/functions/v1/skorzeka-player-history-sync',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'skorzeka_cron_secret' limit 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $job$
);
