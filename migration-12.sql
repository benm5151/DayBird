-- Daybird migration 12: an on-time clock for the morning email.
-- GitHub's scheduler has been starting the 5:40 AM job around noon or later, so the database calls send-daily itself.
-- Safe to re-run. Before running, set the two Vault values once (Supabase → SQL Editor), with your real values:
--   select vault.create_secret('https://YOUR-PROJECT.supabase.co', 'daybird_url');
--   select vault.create_secret('THE SAME VALUE AS THE DAILY_SECRET FUNCTION SECRET', 'daybird_daily_secret');

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- pg_cron runs on UTC. 09:40 and 10:40 UTC are 5:40 AM Eastern in summer and in winter; send-daily refuses calls before
-- 5 AM or from 9 AM Eastern, and sends at most once a day, so exactly one of the two does the work. 11:40 is a spare.
select cron.unschedule(jobid) from cron.job where jobname = 'daybird-morning-email';
select cron.schedule('daybird-morning-email', '40 9,10,11 * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'daybird_url') || '/functions/v1/send-daily',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-daily-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'daybird_daily_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000)
$job$);
