do $$
declare v bigint; u bigint; n int;
begin
  perform public.wa_ingest_inbound('201000000088', 'أ', 'wamid.REL1', 'text', 'سؤال', now());
  select conversation_id into v from public.wa_messages where provider_message_id = 'wamid.REL1';
  assert (select needs_reply from public.wa_conversations where id = v), 'patient message needs a reply';
  perform public.wa_handoff(v, 'unknown_info', true);
  assert (select needs_reply from public.wa_conversations where id = v), 'a system notice is not a reply';
  perform public.wa_ingest_inbound('201000000089', 'ب', 'wamid.REL2', 'text', 'عاجل', now());
  select conversation_id into u from public.wa_messages where provider_message_id = 'wamid.REL2';
  perform public.wa_handoff(u, 'urgent', false);
  perform public.wa_auto_release(now() + interval '5 hours');
  assert (select status = 'handoff' from public.wa_conversations where id = v), 'not before 6 hours';
  perform public.wa_auto_release(now() + interval '7 hours');
  assert (select status = 'ai' and ai_enabled and needs_reply from public.wa_conversations where id = v), 'released, still flagged';
  assert (select processed_at is not null from public.wa_messages where provider_message_id = 'wamid.REL1'), 'old message not answered late';
  assert (select status = 'handoff' from public.wa_conversations where id = u), 'urgent stays with staff';
  insert into public.wa_messages (conversation_id, direction, sender, purpose, kind, body, status) values (v, 'out', 'staff', 'reply', 'text', 'رد', 'sent');
  assert (select not needs_reply from public.wa_conversations where id = v), 'staff reply clears it';
  raise notice 'auto-release: ok';
end $$;
