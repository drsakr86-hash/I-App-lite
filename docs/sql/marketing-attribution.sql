-- Marketing attribution: which ad a chat came from, and what happened to an appointment that is later deleted.
-- Additive and idempotent. Marketing data stays apart from clinical data: no names, phones, message text or diagnoses here.
-- Rollback: marketing-attribution-rollback.sql

create table if not exists public.mkt_ad_touches (
  id bigint generated always as identity primary key,
  message_key text not null unique,            -- md5 of the message id (the raw id encodes the phone number)
  conversation_id bigint,                      -- no foreign key on purpose: the row outlives a deleted conversation
  source_type text,                            -- 'ad' | 'post'
  source_id text,                              -- Meta ad / post id
  headline text,
  received_at timestamptz not null default now()
);
create index if not exists mkt_ad_touches_conv_idx on public.mkt_ad_touches (conversation_id);
alter table public.mkt_ad_touches enable row level security;
revoke all on public.mkt_ad_touches from public, anon, authenticated;
grant select on public.mkt_ad_touches to authenticated;
grant all on public.mkt_ad_touches to service_role;
drop policy if exists mkt_ad_touches_admin_read on public.mkt_ad_touches;
create policy mkt_ad_touches_admin_read on public.mkt_ad_touches for select to authenticated using (public.iapp_has_role(array['admin']));

create or replace function public.mkt_record_ad_touch(p_conv bigint, p_wamid text, p_source_type text, p_source_id text, p_headline text, p_ts timestamptz)
returns void language sql security definer set search_path = public as $$
  insert into public.mkt_ad_touches (message_key, conversation_id, source_type, source_id, headline, received_at)
  values (md5(p_wamid), p_conv, left(p_source_type, 20), left(p_source_id, 64), left(p_headline, 200), coalesce(p_ts, now()))
  on conflict (message_key) do nothing
$$;
revoke all on function public.mkt_record_ad_touch(bigint, text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.mkt_record_ad_touch(bigint, text, text, text, text, timestamptz) to service_role;

create table if not exists public.mkt_appointment_outcomes (
  appointment_id bigint primary key,
  date date,
  clinic text,
  from_patient boolean,
  outcome text not null,                       -- attended | arrived | no_show | cancelled | unknown
  booked_at timestamptz,
  deleted_at timestamptz not null default now()
);
alter table public.mkt_appointment_outcomes enable row level security;
revoke all on public.mkt_appointment_outcomes from public, anon, authenticated;
grant select on public.mkt_appointment_outcomes to authenticated;
grant all on public.mkt_appointment_outcomes to service_role;
drop policy if exists mkt_appointment_outcomes_admin_read on public.mkt_appointment_outcomes;
create policy mkt_appointment_outcomes_admin_read on public.mkt_appointment_outcomes for select to authenticated using (public.iapp_has_role(array['admin']));

create or replace function public.mkt_keep_appointment_outcome() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into public.mkt_appointment_outcomes as o (appointment_id, date, clinic, from_patient, outcome, booked_at)
    values (old.id, old.date, old.clinic, old.from_patient,
      case when old.done_at is not null or old.wait_status = 'done' then 'attended'
           when old.no_show_at is not null then 'no_show'
           when old.cancelled then 'cancelled'
           when old.arrived_at is not null then 'arrived'
           else 'unknown' end, old.created_at)
    on conflict (appointment_id) do update set date = excluded.date, clinic = excluded.clinic, outcome = excluded.outcome, deleted_at = now();
  exception when others then null;             -- statistics must never block the clinic's own delete
  end;
  return null;
end $$;
revoke all on function public.mkt_keep_appointment_outcome() from public, anon, authenticated;
drop trigger if exists trg_mkt_keep_appointment_outcome on public.iapp_appointments;
create trigger trg_mkt_keep_appointment_outcome after delete on public.iapp_appointments for each row execute function public.mkt_keep_appointment_outcome();
