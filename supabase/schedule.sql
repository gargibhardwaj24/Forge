-- Run once in the Supabase SQL editor, after deploying forge-daily.
-- Replace the two placeholders first. The secret must equal FORGE_CRON_SECRET.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://YOUR-PROJECT-REF.supabase.co', 'forge_project_url');
select vault.create_secret('YOUR-FORGE-CRON-SECRET', 'forge_cron_secret');

-- Every day at 03:30 UTC (09:00 in India). Emails still go out at most once a week.
select cron.schedule('forge-daily', '30 3 * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'forge_project_url') || '/functions/v1/forge-daily',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-forge-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'forge_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
$$);
