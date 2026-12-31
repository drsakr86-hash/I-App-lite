do $$
declare v_msg bigint; v_id bigint; n int;
begin
  perform public.wa_ingest_inbound('201000000077', 'م', 'wamid.MEDIA1', 'other', '[صورة]', now());
  select id into v_msg from public.wa_messages where provider_message_id = 'wamid.MEDIA1';
  perform public.wa_media_add('wamid.MEDIA1', 'mid1', 'image/jpeg', null);
  perform public.wa_media_add('wamid.MEDIA1', 'mid1', 'image/jpeg', null);
  select count(*) into n from public.wa_media; assert n = 1, 'one row per message';
  select id into v_id from public.wa_media_claim(5); assert v_id is not null, 'claimed';
  select count(*) into n from public.wa_media_claim(5); assert n = 0, 'not claimed twice';
  perform public.wa_media_done(v_id, 'x/1.jpg', 10, 'image/jpeg');
  select count(*) into n from public.wa_media_expired(10); assert n = 0, 'fresh file kept';
  update public.wa_media set created_at = now() - interval '8 days';
  select count(*) into n from public.wa_media_expired(10); assert n = 1, 'expires after a week';
  perform public.wa_media_purged(array[v_id]);
  assert (select status = 'expired' and path is null from public.wa_media where id = v_id), 'marked expired';
  select count(*) into n from public.wa_media_expired(10); assert n = 0, 'not purged twice';
  delete from public.wa_messages where id = v_msg;
  select count(*) into n from public.wa_media_expired(10); assert n = 1, 'orphan is purged';
  perform public.wa_media_purged(array[v_id]);
  select count(*) into n from public.wa_media; assert n = 0, 'orphan row removed';
  assert not has_function_privilege('authenticated', 'public.wa_media_claim(integer)', 'execute'), 'service only';
  raise notice 'media: all assertions passed';
end $$;
