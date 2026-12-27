create table if not exists public.virtual_page_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'nesine',
  game_type text not null default 'virtual_football',
  source_url text not null,
  page_title text,
  page_text text not null,
  content_hash text not null,
  captured_at timestamptz not null,
  received_at timestamptz not null default now(),
  parse_status text not null default 'raw_unparsed'
    check (parse_status in ('raw_unparsed','parsed','needs_review','rejected')),
  parser_version text,
  parse_payload jsonb not null default '{}'::jsonb,
  unique(user_id, content_hash)
);
create index if not exists virtual_page_snapshots_user_captured_idx
  on public.virtual_page_snapshots(user_id, captured_at desc);
alter table public.virtual_page_snapshots enable row level security;
drop policy if exists virtual_page_snapshots_select_own on public.virtual_page_snapshots;
create policy virtual_page_snapshots_select_own on public.virtual_page_snapshots
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists virtual_page_snapshots_insert_own on public.virtual_page_snapshots;
create policy virtual_page_snapshots_insert_own on public.virtual_page_snapshots
  for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists virtual_page_snapshots_update_own on public.virtual_page_snapshots;
create policy virtual_page_snapshots_update_own on public.virtual_page_snapshots
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
