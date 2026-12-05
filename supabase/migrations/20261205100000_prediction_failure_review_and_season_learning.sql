alter table public.predictions
  add column if not exists review_reason text,
  add column if not exists review_details jsonb not null default '{}'::jsonb,
  add column if not exists reviewed_at timestamptz;

create index if not exists predictions_match_market_result_idx
  on public.predictions (match_id, market, result);

create or replace view public.prediction_failure_reports
with (security_invoker = true) as
select
  p.id as prediction_id,
  p.match_id,
  p.analysis_run_id,
  p.market,
  p.selection,
  p.probability,
  p.result,
  p.review_reason,
  p.review_details,
  p.reviewed_at,
  m.league_id,
  m.kickoff_at,
  m.home_score,
  m.away_score,
  ht.name as home_team,
  at.name as away_team
from public.predictions p
join public.matches m on m.id = p.match_id
left join public.teams ht on ht.id = m.home_team_id
left join public.teams at on at.id = m.away_team_id
where p.result = 'lost';
