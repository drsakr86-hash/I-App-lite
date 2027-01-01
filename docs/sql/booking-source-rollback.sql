begin;
drop view if exists public.mkt_source_summary;
drop trigger if exists trg_mkt_tag_conv_source on public.wa_messages;
drop function if exists public.mkt_tag_conv_source();
drop table if exists public.mkt_conv_source;
alter table public.iapp_booking_requests drop column if exists source;
commit;
