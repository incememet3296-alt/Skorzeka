-- Weekly strict chronological validation of the v7 probability engine.
select cron.schedule(
  'skorzeka-v7-backtest-weekly',
  '15 3 * * 0',
  $job$
    select net.http_post(
      url := 'https://xhjilyjruwpdiwchpvob.supabase.co/functions/v1/skorzeka-backtest-v7',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'skorzeka_cron_secret' limit 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $job$
);
