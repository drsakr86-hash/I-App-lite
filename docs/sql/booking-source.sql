-- Where bookings come from: portal link (?src=) and the tagged WhatsApp button text. Additive; no names, phones or message text.
-- Rollback: booking-source-rollback.sql
begin;
alter table public.iapp_booking_requests add column if not exists source text
  check (source is null or source in ('web','google','youtube','social','qr'));
grant insert (source) on public.iapp_booking_requests to anon;

create table if not exists public.mkt_conv_source (
  conversation_id bigint primary key,   -- first tagged message wins; no foreign key: the row outlives the 180-day purge
  source text not null,
  first_at timestamptz not null default now()
);
alter table public.mkt_conv_source enable row level security;
revoke all on public.mkt_conv_source from public, anon, authenticated;
grant select on public.mkt_conv_source to authenticated;
grant all on public.mkt_conv_source to service_role;
drop policy if exists mkt_conv_source_admin_read on public.mkt_conv_source;
create policy mkt_conv_source_admin_read on public.mkt_conv_source for select to authenticated using (public.iapp_has_role(array['admin']));

create or replace function public.mkt_tag_conv_source() returns trigger language plpgsql security definer set search_path = public as $$
declare s text;
begin
  begin
    s := case when new.body like '%(من الموقع)%' then 'web'
              when new.body like '%(من جوجل)%' then 'google'
              when new.body like '%(من يوتيوب)%' then 'youtube'
              when new.body like '%(من السوشيال)%' then 'social'
              when new.body like '%(من كارت العيادة)%' then 'qr' end;
    if s is not null then
      insert into public.mkt_conv_source (conversation_id, source, first_at)
      values (new.conversation_id, s, coalesce(new.created_at, now())) on conflict (conversation_id) do nothing;
    end if;
  exception when others then null;      -- statistics must never block an incoming message
  end;
  return null;
end $$;
revoke all on function public.mkt_tag_conv_source() from public, anon, authenticated;
drop trigger if exists trg_mkt_tag_conv_source on public.wa_messages;
create trigger trg_mkt_tag_conv_source after insert on public.wa_messages for each row when (new.direction = 'in') execute function public.mkt_tag_conv_source();

create or replace view public.mkt_source_summary with (security_invoker = true) as
  select date_trunc('month', c.first_at at time zone 'Africa/Cairo')::date as month, c.source, 'whatsapp' as channel,
         count(*) as contacts,
         count(*) filter (where exists (select 1 from public.wa_audit a where a.conversation_id = c.conversation_id and a.action in ('booking.create','booking.request'))) as booked
  from public.mkt_conv_source c group by 1, 2
  union all
  select date_trunc('month', r.created_at at time zone 'Africa/Cairo')::date, r.source, 'booking_page',
         count(*), count(*) filter (where r.status = 'accepted')
  from public.iapp_booking_requests r where r.source is not null group by 1, 2;
revoke all on public.mkt_source_summary from public, anon;
grant select on public.mkt_source_summary to authenticated;
commit;
