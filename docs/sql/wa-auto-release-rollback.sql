do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'wa-auto-release';
  end if;
end $$;
drop function if exists public.wa_auto_release(timestamptz);
drop trigger if exists wa_messages_needs_reply_tg on public.wa_messages;
drop function if exists public.wa_messages_needs_reply();
alter table public.wa_conversations drop column if exists needs_reply;
