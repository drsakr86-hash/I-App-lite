drop trigger if exists trg_mkt_keep_appointment_outcome on public.iapp_appointments;
drop function if exists public.mkt_keep_appointment_outcome();
drop function if exists public.mkt_record_ad_touch(bigint, text, text, text, text, timestamptz);
drop table if exists public.mkt_appointment_outcomes;
drop table if exists public.mkt_ad_touches;
