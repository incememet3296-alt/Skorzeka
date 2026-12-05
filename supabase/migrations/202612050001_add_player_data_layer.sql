create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  external_id text not null,
  full_name text not null,
  web_name text,
  position text,
  team_id uuid references public.teams(id) on delete set null,
  team_name text,
  competition text,
  season text,
  availability_status text,
  source_updated_at timestamptz,
  synced_at timestamptz not null default now(),
  raw_payload jsonb not null default '{}'::jsonb,
  constraint players_provider_external_id_key unique (provider, external_id)
);
create index if not exists players_team_provider_idx on public.players(team_id, provider);
create index if not exists players_competition_season_idx on public.players(competition, season);

create table if not exists public.player_season_stats (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  provider text not null,
  season text not null,
  competition text not null,
  minutes integer,
  starts integer,
  appearances integer,
  goals integer,
  assists integer,
  expected_goals numeric,
  expected_assists numeric,
  shots integer,
  key_passes integer,
  clean_sheets integer,
  yellow_cards integer,
  red_cards integer,
  stats jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint player_season_stats_unique unique (player_id, provider, season, competition)
);
create index if not exists player_season_stats_player_idx on public.player_season_stats(player_id, season);
create index if not exists player_season_stats_provider_idx on public.player_season_stats(provider, competition, season);

create table if not exists public.player_match_stats (
  id uuid primary key default gen_random_uuid(),
  match_id uuid references public.matches(id) on delete set null,
  player_id uuid not null references public.players(id) on delete cascade,
  provider text not null,
  external_match_id text not null,
  played_at timestamptz,
  minutes integer,
  started boolean,
  goals integer,
  assists integer,
  stats jsonb not null default '{}'::jsonb,
  synced_at timestamptz not null default now(),
  constraint player_match_stats_unique unique (provider, external_match_id, player_id)
);
create index if not exists player_match_stats_match_idx on public.player_match_stats(match_id);
create index if not exists player_match_stats_player_date_idx on public.player_match_stats(player_id, played_at desc);

create table if not exists public.player_source_status (
  source text primary key,
  enabled boolean not null default true,
  status text not null default 'not_configured',
  coverage jsonb not null default '{}'::jsonb,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  commercial_use_status text not null default 'unverified',
  updated_at timestamptz not null default now()
);

alter table public.players enable row level security;
alter table public.player_season_stats enable row level security;
alter table public.player_match_stats enable row level security;
alter table public.player_source_status enable row level security;

drop policy if exists "Public can read player profiles" on public.players;
create policy "Public can read player profiles" on public.players for select to anon, authenticated using (true);
drop policy if exists "Public can read player season stats" on public.player_season_stats;
create policy "Public can read player season stats" on public.player_season_stats for select to anon, authenticated using (true);
drop policy if exists "Public can read player match stats" on public.player_match_stats;
create policy "Public can read player match stats" on public.player_match_stats for select to anon, authenticated using (true);
drop policy if exists "Public can read player source status" on public.player_source_status;
create policy "Public can read player source status" on public.player_source_status for select to anon, authenticated using (true);

grant select on public.players, public.player_season_stats, public.player_match_stats, public.player_source_status to anon, authenticated;
