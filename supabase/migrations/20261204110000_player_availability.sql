create table if not exists public.player_availability (
  id uuid primary key default gen_random_uuid(),
  external_id text not null unique,
  player_name text not null,
  team_id uuid references public.teams(id) on delete set null,
  team_name text,
  competition text not null default 'Premier League',
  availability_status text not null check (availability_status in ('available','doubtful','injured','suspended','unavailable')),
  chance_of_playing integer check (chance_of_playing is null or (chance_of_playing >= 0 and chance_of_playing <= 100)),
  news text,
  source text not null default 'fantasy-premier-league',
  source_updated_at timestamptz,
  synced_at timestamptz not null default now(),
  source_payload jsonb not null default '{}'::jsonb
);
create index if not exists player_availability_team_status_idx
  on public.player_availability(team_id, availability_status);
alter table public.player_availability enable row level security;
drop policy if exists "Public can read player availability" on public.player_availability;
create policy "Public can read player availability"
  on public.player_availability for select to anon, authenticated using (true);
grant select on public.player_availability to anon, authenticated;
