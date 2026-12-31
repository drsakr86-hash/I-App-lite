-- WhatsApp photos / voice notes / videos / documents: the worker downloads them from Meta into a PRIVATE bucket and deletes
-- them after 7 days. Requires whatsapp-assistant.sql. Safe to re-run. Rollback: wa-media-rollback.sql
create table if not exists public.wa_media (
  id bigint generated always as identity primary key,
  message_id bigint unique references public.wa_messages (id) on delete set null,   -- null = message deleted: the file is purged
  media_id text not null,
  mime text,
  filename text,
  path text,
  size integer,
  status text not null default 'pending' check (status in ('pending', 'stored', 'failed', 'expired')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists wa_media_due_ix on public.wa_media (next_attempt_at) where status = 'pending';
alter table public.wa_media enable row level security;
revoke all on public.wa_media from public, anon, authenticated;
grant select on public.wa_media to authenticated;
grant all on public.wa_media to service_role;
drop policy if exists wa_media_staff on public.wa_media;
create policy wa_media_staff on public.wa_media for select to authenticated using (public.iapp_has_role(array['admin', 'secretary']));

create or replace function public.wa_media_add(p_wamid text, p_media_id text, p_mime text, p_filename text)
returns void language sql security definer set search_path to 'public' as $$
  insert into public.wa_media (message_id, media_id, mime, filename)
  select m.id, left(p_media_id, 200), left(p_mime, 100), left(p_filename, 200) from public.wa_messages m
   where m.provider_message_id = p_wamid
  on conflict (message_id) do nothing
$$;

create or replace function public.wa_media_claim(p_limit integer)
returns setof public.wa_media language sql security definer set search_path to 'public' as $$
  update public.wa_media w set attempts = w.attempts + 1, next_attempt_at = now() + interval '3 minutes'
   where w.id in (select id from public.wa_media where status = 'pending' and message_id is not null and next_attempt_at <= now()
                   order by id limit p_limit for update skip locked)
  returning w.*
$$;

create or replace function public.wa_media_done(p_id bigint, p_path text, p_size integer, p_mime text)
returns void language sql security definer set search_path to 'public' as $$
  update public.wa_media set status = 'stored', path = p_path, size = p_size, mime = coalesce(left(p_mime, 100), mime) where id = p_id
$$;

create or replace function public.wa_media_fail(p_id bigint, p_permanent boolean)
returns void language sql security definer set search_path to 'public' as $$
  update public.wa_media set status = case when p_permanent or attempts >= 5 then 'failed' else 'pending' end where id = p_id and status = 'pending'
$$;

-- Files to delete from the bucket (older than 7 days, or their message was deleted), and rows to close.
create or replace function public.wa_media_expired(p_limit integer)
returns table (id bigint, path text) language sql security definer set search_path to 'public' as $$
  select w.id, w.path from public.wa_media w
   where w.message_id is null or (w.status <> 'expired' and w.created_at < now() - interval '7 days')
   order by w.id limit p_limit
$$;

create or replace function public.wa_media_purged(p_ids bigint[])
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  delete from public.wa_media where id = any(p_ids) and message_id is null;
  update public.wa_media set status = 'expired', path = null where id = any(p_ids);
end $$;

revoke all on function public.wa_media_add(text, text, text, text), public.wa_media_claim(integer), public.wa_media_done(bigint, text, integer, text),
  public.wa_media_fail(bigint, boolean), public.wa_media_expired(integer), public.wa_media_purged(bigint[]) from public, anon, authenticated;
grant execute on function public.wa_media_add(text, text, text, text), public.wa_media_claim(integer), public.wa_media_done(bigint, text, integer, text),
  public.wa_media_fail(bigint, boolean), public.wa_media_expired(integer), public.wa_media_purged(bigint[]) to service_role;

-- Private bucket, staff read only (uploads and deletes are done by the worker with the service role). Skipped where there is no Storage.
do $$ begin
  if to_regclass('storage.buckets') is null then return; end if;
  insert into storage.buckets (id, name, public, file_size_limit) values ('wa-media', 'wa-media', false, 16777216) on conflict (id) do nothing;
  drop policy if exists wa_media_files_staff on storage.objects;
  create policy wa_media_files_staff on storage.objects for select to authenticated
    using (bucket_id = 'wa-media' and public.iapp_has_role(array['admin', 'secretary']));
end $$;
