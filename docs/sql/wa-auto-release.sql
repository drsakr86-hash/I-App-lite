-- A chat handed to staff goes back to the assistant after 6 quiet hours (no message, no staff action). 'urgent' never does.
-- needs_reply keeps the patient's unanswered message visible in the inbox even after the release.
-- Requires whatsapp-assistant.sql. Safe to re-run. Rollback: wa-auto-release-rollback.sql
alter table public.wa_conversations add column if not exists needs_reply boolean not null default false;

create or replace function public.wa_messages_needs_reply() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.direction = 'in' then
    update public.wa_conversations set needs_reply = true where id = new.conversation_id;
  elsif new.sender in ('staff', 'ai') then          -- automatic 'system' notices are not an answer
    update public.wa_conversations set needs_reply = false where id = new.conversation_id;
  end if;
  return new;
end $$;
revoke all on function public.wa_messages_needs_reply() from public, anon, authenticated;
drop trigger if exists wa_messages_needs_reply_tg on public.wa_messages;
create trigger wa_messages_needs_reply_tg after insert on public.wa_messages for each row execute function public.wa_messages_needs_reply();

-- backfill: the latest patient/staff/assistant message of each chat is from the patient
update public.wa_conversations c set needs_reply = coalesce((
  select m.direction = 'in' from public.wa_messages m
   where m.conversation_id = c.id and (m.direction = 'in' or m.sender in ('staff', 'ai'))
   order by m.created_at desc, m.id desc limit 1), false);

create or replace function public.wa_auto_release(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
declare v_ids bigint[];
begin
  select coalesce(array_agg(x.id), '{}') into v_ids from (
    select c.id from public.wa_conversations c
     where c.status = 'handoff' and coalesce(c.handoff_reason, '') <> 'urgent'
       and greatest(c.updated_at, coalesce(c.last_message_at, c.updated_at)) < p_now - interval '6 hours'
     for update skip locked) x;
  -- old messages are never answered late by the assistant: they stay for staff (needs_reply)
  update public.wa_messages set processed_at = p_now, claimed_at = null
   where conversation_id = any (v_ids) and direction = 'in' and processed_at is null;
  update public.wa_conversations set status = 'ai', ai_enabled = true, handoff_reason = null, flow_state = '{}'::jsonb, updated_at = p_now
   where id = any (v_ids);
  perform public.wa_audit_add('system', 'auto_release', i, null, null) from unnest(v_ids) i;
  return cardinality(v_ids);
end $$;
revoke all on function public.wa_auto_release(timestamptz) from public, anon, authenticated;
grant execute on function public.wa_auto_release(timestamptz) to service_role;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('wa-auto-release', '*/15 * * * *', 'select public.wa_auto_release()');
  end if;
end $$;
