-- Keep the V7 learner on a weekly, guarded chronological holdout.
DO $outer$
DECLARE
  old_job_id bigint;
BEGIN
  FOR old_job_id IN
    SELECT jobid FROM cron.job
    WHERE jobname IN ('skorzeka-v7-backtest-weekly', 'skorzeka-v7-training-weekly')
  LOOP
    PERFORM cron.unschedule(old_job_id);
  END LOOP;

  PERFORM cron.schedule(
    'skorzeka-v7-training-weekly',
    '15 3 * * 0',
    $job$
      SELECT net.http_post(
        url := 'https://xhjilyjruwpdiwchpvob.supabase.co/functions/v1/skorzeka-v7-train',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'skorzeka_cron_secret' LIMIT 1)
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
      );
    $job$
  );
END
$outer$;
