-- Keeps the internal run logs small (they were ~176 MB of a 200 MB database on 2026-12-31). No clinic data is touched.
-- cron history: keep 7 days. pg_net responses are transient (pg_net drops them after a few hours); truncate frees the bloat.
-- Safe to re-run. Rollback: select cron.unschedule('log-cleanup-cron'); select cron.unschedule('log-cleanup-net');
select cron.schedule('log-cleanup-cron', '10 1 * * *', $$delete from cron.job_run_details where start_time < now() - interval '7 days'$$);
select cron.schedule('log-cleanup-net', '20 1 * * 5', $$truncate net._http_response$$);
delete from cron.job_run_details where start_time < now() - interval '7 days';
truncate net._http_response;
