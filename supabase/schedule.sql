-- Optional. Runs the background worker every 5 minutes (overdue scan, queued WhatsApp messages, push).
-- Do this after the "dispatch" function is deployed and CRON_SECRET is set. Replace the two placeholders, then run in the SQL editor.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select vault.create_secret('REPLACE_WITH_CRON_SECRET', 'laundry_cron');
select cron.schedule('laundry-dispatch', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://REPLACE_WITH_PROJECT_REF.supabase.co/functions/v1/dispatch',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'laundry_cron')),
    body := '{}'::jsonb) $$);
