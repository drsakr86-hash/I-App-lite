-- Run after whatsapp-assistant.sql + messenger-channels.sql + wa-username-contacts.sql on a throwaway DB.
do $$
declare r jsonb; n int; c1 bigint; c2 bigint; v_wa text;
begin
  r := public.wa_ingest_inbound_wa(null, 'EG.111', 'sam', '@sam', 'u1', 'text', 'hi', now());
  assert r->>'wa_id' = 'EG.111', 'bsuid-only stored'; c1 := (r->>'conversation_id')::bigint;
  r := public.wa_ingest_inbound_wa(null, 'EG.111', 'sam', '@sam', 'u1', 'text', 'hi', now());
  assert (r->>'duplicate')::boolean, 'duplicate wamid ignored';
  perform public.wa_set_contact_phone(c1, '01000000001');
  select phone into v_wa from public.wa_contacts where wa_id = 'EG.111'; assert v_wa = '01000000001', 'typed phone saved';
  -- number becomes visible later: same conversation, now under the number
  r := public.wa_ingest_inbound_wa('201000000001', 'EG.111', 'sam', 'Sam', 'u2', 'text', 'again', now());
  assert r->>'wa_id' = '201000000001' and (r->>'conversation_id')::bigint = c1, 'upgraded in place';
  -- and then hidden again: still the same conversation
  r := public.wa_ingest_inbound_wa(null, 'EG.111', 'sam', null, 'u3', 'text', 'x', now());
  assert r->>'wa_id' = '201000000001' and (r->>'conversation_id')::bigint = c1, 'found by bsuid';
  -- a known number that adopts a username later is recognised
  perform public.wa_ingest_inbound('201000000002', 'Old', 'o1', 'text', 'a', now());
  r := public.wa_ingest_inbound_wa('201000000002', 'EG.222', null, 'Old', 'o2', 'text', 'b', now()); c2 := (r->>'conversation_id')::bigint;
  r := public.wa_ingest_inbound_wa(null, 'EG.222', null, null, 'o3', 'text', 'c', now());
  assert (r->>'conversation_id')::bigint = c2, 'history kept';
  r := public.wa_ingest_echo_wa(null, 'EG.333', 'e1', 'text', 'from app', now());
  assert not (r->>'duplicate')::boolean, 'echo to bsuid';
  select count(*) into n from public.wa_contacts where bsuid in ('EG.111','EG.222','EG.333'); assert n = 3, 'one contact each';
  begin
    insert into public.wa_contacts (channel, wa_id) values ('whatsapp', 'not-an-id'); raise exception 'constraint too loose';
  exception when check_violation then null; end;
  raise notice 'username contacts: all assertions passed';
end $$;
