-- WhatsApp usernames: a user who hides the phone number is identified only by a business-scoped user id (BSUID, "EG.xxxx").
-- Adds wa_contacts.bsuid / username, lets a WhatsApp contact's wa_id be a BSUID, and keeps one conversation per person when the
-- phone number is (or later becomes) known. Rollback: wa-username-contacts-rollback.sql
alter table public.wa_contacts add column if not exists bsuid text;
alter table public.wa_contacts add column if not exists username text;
create unique index if not exists wa_contacts_bsuid_uq on public.wa_contacts (bsuid) where bsuid is not null;
alter table public.wa_contacts drop constraint if exists wa_contacts_wa_id_digits;
alter table public.wa_contacts add constraint wa_contacts_wa_id_digits check (
  (channel = 'whatsapp' and (wa_id ~ '^[0-9]{8,15}$' or wa_id ~ '^[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]{1,128}$'))
  or (channel <> 'whatsapp' and wa_id ~ '^[0-9]{5,25}$'));

-- Which contact does this (phone, BSUID) pair belong to? Returns the wa_id to store the message under.
create or replace function public.wa_resolve_wa_id(p_phone text, p_bsuid text)
returns text language plpgsql security definer set search_path to 'public' as $$
declare v_by_id public.wa_contacts%rowtype;
begin
  if p_bsuid is null then return p_phone; end if;
  perform pg_advisory_xact_lock(hashtext('wa_bsuid:' || p_bsuid));
  select * into v_by_id from public.wa_contacts where bsuid = p_bsuid;
  if p_phone is null then return coalesce(v_by_id.wa_id, p_bsuid); end if;
  if v_by_id.id is null or v_by_id.wa_id = p_phone then return p_phone; end if;
  -- the number of a contact we only knew by BSUID is now known: keep the same conversation, under the number
  if v_by_id.wa_id !~ '^[0-9]+$' and not exists (select 1 from public.wa_contacts where channel = 'whatsapp' and wa_id = p_phone) then
    update public.wa_contacts set wa_id = p_phone, updated_at = now() where id = v_by_id.id;
    return p_phone;
  end if;
  update public.wa_contacts set bsuid = null, updated_at = now() where id = v_by_id.id;   -- the id moves to the number's contact
  return p_phone;
end $$;

create or replace function public.wa_tag_contact(p_wa_id text, p_bsuid text, p_username text)
returns void language sql security definer set search_path to 'public' as $$
  update public.wa_contacts set bsuid = coalesce(p_bsuid, bsuid), username = coalesce(left(p_username, 80), username)
   where channel = 'whatsapp' and wa_id = p_wa_id
$$;

create or replace function public.wa_ingest_inbound_wa(p_phone text, p_bsuid text, p_username text, p_profile_name text, p_wamid text, p_kind text, p_body text, p_ts timestamptz)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_wa text; r jsonb;
begin
  if p_wamid is null or coalesce(p_phone, p_bsuid) is null then raise exception 'wa_ingest_inbound_wa: missing ids'; end if;
  if exists (select 1 from public.wa_webhook_events where event_key = 'in:' || p_wamid) then return jsonb_build_object('duplicate', true); end if;
  v_wa := public.wa_resolve_wa_id(p_phone, p_bsuid);
  r := public.wa_ingest_inbound_ch('whatsapp', v_wa, p_profile_name, p_wamid, p_kind, p_body, p_ts);
  perform public.wa_tag_contact(v_wa, p_bsuid, p_username);
  return r || jsonb_build_object('wa_id', v_wa);
end $$;

create or replace function public.wa_ingest_echo_wa(p_phone text, p_bsuid text, p_mid text, p_kind text, p_body text, p_ts timestamptz)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_wa text; r jsonb;
begin
  v_wa := public.wa_resolve_wa_id(p_phone, p_bsuid);
  r := public.wa_ingest_echo_ch('whatsapp', v_wa, p_mid, p_kind, p_body, p_ts);
  perform public.wa_tag_contact(v_wa, p_bsuid, null);
  return r;
end $$;

-- the mobile a patient types when booking: also stored for WhatsApp contacts that have no number
create or replace function public.wa_set_contact_phone(p_conv bigint, p_phone text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_phone text := public.wa_norm_phone(p_phone);
begin
  if v_phone !~ '^0[0-9]{9,10}$' then return; end if;
  update public.wa_contacts ct set phone = v_phone, updated_at = now()
    from public.wa_conversations cv where cv.id = p_conv and ct.id = cv.contact_id and (ct.channel <> 'whatsapp' or ct.wa_id !~ '^[0-9]+$');
end $$;

revoke all on function public.wa_resolve_wa_id(text, text), public.wa_tag_contact(text, text, text),
  public.wa_ingest_inbound_wa(text, text, text, text, text, text, text, timestamptz),
  public.wa_ingest_echo_wa(text, text, text, text, text, timestamptz), public.wa_set_contact_phone(bigint, text) from public, anon, authenticated;
grant execute on function public.wa_resolve_wa_id(text, text), public.wa_tag_contact(text, text, text),
  public.wa_ingest_inbound_wa(text, text, text, text, text, text, text, timestamptz),
  public.wa_ingest_echo_wa(text, text, text, text, text, timestamptz), public.wa_set_contact_phone(bigint, text) to service_role;
