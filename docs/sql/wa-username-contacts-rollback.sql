-- Rollback of wa-username-contacts.sql. Deploy the previous functions FIRST. Conversations of username-only contacts are kept, so
-- the old digits-only rule is restored as NOT VALID (applies to new rows only); bsuid / username columns are left in place.
drop function if exists public.wa_ingest_inbound_wa(text, text, text, text, text, text, text, timestamptz);
drop function if exists public.wa_ingest_echo_wa(text, text, text, text, text, timestamptz);
drop function if exists public.wa_resolve_wa_id(text, text);
drop function if exists public.wa_tag_contact(text, text, text);
alter table public.wa_contacts drop constraint if exists wa_contacts_wa_id_digits;
alter table public.wa_contacts add constraint wa_contacts_wa_id_digits check (
  (channel = 'whatsapp' and wa_id ~ '^[0-9]{8,15}$') or (channel <> 'whatsapp' and wa_id ~ '^[0-9]{5,25}$')) not valid;
