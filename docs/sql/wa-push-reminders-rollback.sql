-- Rollback of wa-push-reminders.sql: previous wa_push_claim, then drop the two columns.
create or replace function public.wa_push_claim() returns jsonb language plpgsql security definer set search_path = public as $$
declare v_key text; v_n int; v_subs jsonb;
begin
  select push_public_key into v_key from public.wa_config where id = 1;
  if v_key is null or not exists (select 1 from public.wa_push_subscriptions) then return null; end if;
  with c as (
    update public.wa_conversations set push_notified_at = now()
     where status = 'handoff' and unread_count > 0
       and (push_notified_at is null or (push_notified_at < now() - interval '5 minutes' and last_inbound_at > push_notified_at))
    returning id)
  select count(*) into v_n from c;
  if v_n = 0 then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)), '[]'::jsonb) into v_subs from public.wa_push_subscriptions;
  return jsonb_build_object('count', v_n, 'public_key', v_key, 'subs', v_subs);
end $$;
revoke all on function public.wa_push_claim() from public, anon, authenticated;
grant execute on function public.wa_push_claim() to service_role;
alter table public.wa_conversations drop column if exists push_reminded_at;
alter table public.wa_config drop column if exists push_booking_audit_id;
