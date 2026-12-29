-- Closed-app alerts: also alert on a new WhatsApp booking, and repeat ONCE when a waiting chat has no staff reply for 10 minutes.
-- Run after whatsapp-push.sql. Rollback: wa-push-reminders-rollback.sql.
alter table public.wa_conversations add column if not exists push_reminded_at timestamptz;
alter table public.wa_config        add column if not exists push_booking_audit_id bigint;
-- Start from now: nothing older than this migration is alerted again.
update public.wa_conversations set push_reminded_at = now() where status = 'handoff' and push_reminded_at is null;
update public.wa_config set push_booking_audit_id = coalesce((select max(id) from public.wa_audit), 0) where id = 1;

create or replace function public.wa_push_claim() returns jsonb language plpgsql security definer set search_path = public as $$
declare v_key text; v_new int; v_again int; v_book int; v_last bigint; v_seen bigint; v_subs jsonb;
begin
  select push_public_key, coalesce(push_booking_audit_id, 0) into v_key, v_seen from public.wa_config where id = 1 for update;
  if v_key is null or not exists (select 1 from public.wa_push_subscriptions) then return null; end if;

  with c as (
    update public.wa_conversations set push_notified_at = now()
     where status = 'handoff' and unread_count > 0
       and (push_notified_at is null or (push_notified_at < now() - interval '5 minutes' and last_inbound_at > push_notified_at))
    returning id)
  select count(*) into v_new from c;

  with c as (
    update public.wa_conversations w set push_reminded_at = now(), push_notified_at = now()
     where w.status = 'handoff'
       and w.last_inbound_at > now() - interval '24 hours'
       and w.last_inbound_at < now() - interval '10 minutes'
       and (w.push_notified_at is null or w.push_notified_at < now() - interval '10 minutes')
       -- no staff reply since the patient's last message
       and not exists (select 1 from public.wa_messages m where m.conversation_id = w.id and m.sender = 'staff' and m.created_at >= w.last_inbound_at)
       -- once per wait: again only after staff has replied in between
       and (w.push_reminded_at is null or exists (select 1 from public.wa_messages m where m.conversation_id = w.id and m.sender = 'staff' and m.created_at > w.push_reminded_at))
    returning w.id)
  select count(*) into v_again from c;

  select count(*), max(id) into v_book, v_last from public.wa_audit
   where id > v_seen and action in ('booking.create', 'booking.request') and at > now() - interval '24 hours';
  if v_book > 0 then update public.wa_config set push_booking_audit_id = v_last where id = 1; end if;

  if v_new + v_again + v_book = 0 then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)), '[]'::jsonb) into v_subs from public.wa_push_subscriptions;
  return jsonb_build_object('count', v_new + v_again + v_book, 'public_key', v_key, 'subs', v_subs);
end $$;
revoke all on function public.wa_push_claim() from public, anon, authenticated;
grant execute on function public.wa_push_claim() to service_role;
