-- Deploy the previous Edge Functions first. Empty and delete the 'wa-media' bucket from the Supabase dashboard (Storage).
drop policy if exists wa_media_files_staff on storage.objects;
drop function if exists public.wa_media_add(text, text, text, text), public.wa_media_claim(integer), public.wa_media_done(bigint, text, integer, text),
  public.wa_media_fail(bigint, boolean), public.wa_media_expired(integer), public.wa_media_purged(bigint[]);
drop table if exists public.wa_media;
