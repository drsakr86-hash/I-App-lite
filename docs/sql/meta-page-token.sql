-- Page access token renewed by "Connect Facebook Page". Edge Functions only (service_role): RLS on, no policies, no grants to app users.
create table if not exists public.meta_page_tokens (
  page_id text primary key,
  token text not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.meta_page_tokens enable row level security;
revoke all on table public.meta_page_tokens from public, anon, authenticated;
grant select, insert, update, delete on table public.meta_page_tokens to service_role;
