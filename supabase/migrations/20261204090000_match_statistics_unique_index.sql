-- Prevent duplicate per-team statistics rows when daily data sources are re-synced.
create unique index if not exists match_statistics_match_team_unique
  on public.match_statistics(match_id, team_id);
