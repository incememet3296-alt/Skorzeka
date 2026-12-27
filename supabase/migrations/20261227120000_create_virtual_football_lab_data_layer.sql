create table if not exists public.virtual_match_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'nesine',
  game_type text not null default 'virtual_football',
  provider_match_key text not null,
  competition text,
  home_label text not null,
  away_label text not null,
  scheduled_at timestamptz,
  status text not null default 'upcoming' check (status in ('upcoming','live','finished','unknown')),
  home_score integer check (home_score is null or home_score >= 0),
  away_score integer check (away_score is null or away_score >= 0),
  halftime_home_score integer check (halftime_home_score is null or halftime_home_score >= 0),
  halftime_away_score integer check (halftime_away_score is null or halftime_away_score >= 0),
  source_url text,
  source_payload jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  result_captured_at timestamptz,
  parse_confidence numeric(5,2) check (parse_confidence is null or parse_confidence between 0 and 100),
  data_quality text not null default 'unverified' check (data_quality in ('unverified','partial','verified','conflicting')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, provider, game_type, provider_match_key)
);
create index if not exists virtual_match_records_user_schedule_idx on public.virtual_match_records(user_id, scheduled_at desc);
create index if not exists virtual_match_records_user_status_idx on public.virtual_match_records(user_id, status, scheduled_at);

create table if not exists public.virtual_odds_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  virtual_match_id uuid not null references public.virtual_match_records(id) on delete cascade,
  market_key text not null,
  selection_key text not null,
  odds numeric(12,4) check (odds is null or odds > 1),
  implied_probability numeric(8,5) check (implied_probability is null or implied_probability between 0 and 1),
  captured_at timestamptz not null default now(),
  source_payload jsonb not null default '{}'::jsonb
);
create index if not exists virtual_odds_match_capture_idx on public.virtual_odds_snapshots(virtual_match_id, captured_at desc);

create table if not exists public.virtual_predictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  virtual_match_id uuid not null references public.virtual_match_records(id) on delete cascade,
  model_version text not null,
  model_family text not null,
  predicted_at timestamptz not null default now(),
  locked_at timestamptz not null default now(),
  probabilities jsonb not null default '{}'::jsonb,
  top_scores jsonb not null default '[]'::jsonb,
  features jsonb not null default '{}'::jsonb,
  training_cutoff timestamptz,
  is_pre_match boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists virtual_predictions_match_idx on public.virtual_predictions(virtual_match_id, predicted_at desc);

create table if not exists public.virtual_result_evaluations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  virtual_match_id uuid not null references public.virtual_match_records(id) on delete cascade,
  prediction_id uuid references public.virtual_predictions(id) on delete set null,
  actual_outcome text,
  exact_score_correct boolean,
  outcome_correct boolean,
  market_scores jsonb not null default '{}'::jsonb,
  brier_score numeric(12,8),
  log_loss numeric(12,8),
  evaluated_at timestamptz not null default now(),
  unique(prediction_id)
);
create index if not exists virtual_eval_user_date_idx on public.virtual_result_evaluations(user_id, evaluated_at desc);

alter table public.virtual_match_records enable row level security;
alter table public.virtual_odds_snapshots enable row level security;
alter table public.virtual_predictions enable row level security;
alter table public.virtual_result_evaluations enable row level security;

create policy "Users manage own virtual matches" on public.virtual_match_records for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users manage own virtual odds" on public.virtual_odds_snapshots for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users manage own virtual predictions" on public.virtual_predictions for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users manage own virtual evaluations" on public.virtual_result_evaluations for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.virtual_match_records to authenticated;
grant select, insert, update, delete on public.virtual_odds_snapshots to authenticated;
grant select, insert, update, delete on public.virtual_predictions to authenticated;
grant select, insert, update, delete on public.virtual_result_evaluations to authenticated;
