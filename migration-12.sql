-- Daybird migration 12: an on-time clock for the morning email. Safe to re-run. Deploy the morning function first.
-- GitHub's scheduler has been starting the 5:40 AM job around noon or later, so the database rings the morning function,
-- which holds the secret and refuses to send outside 5 to 9 AM Eastern. No secret is stored here.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- pg_cron runs on UTC. 09:40 is 5:40 AM Eastern in summer and 10:40 is 5:40 AM in winter; the other one is either too
-- early (refused) or finds the day already sent. 11:40 is a spare.
select cron.unschedule(jobid) from cron.job where jobname = 'daybird-morning-email';
select cron.schedule('daybird-morning-email', '40 9,10,11 * * *', $job$
  select net.http_post(
    url := 'https://permtdnqrkipvjvbbyjb.supabase.co/functions/v1/morning',
    headers := '{"content-type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 150000)
$job$);
