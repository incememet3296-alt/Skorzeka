create or replace view public.prediction_failure_reports
with (security_invoker = true) as
with ranked as (
  select
    p.*,
    row_number() over (
      partition by p.analysis_run_id, p.market
      order by p.probability desc, p.created_at desc
    ) as pick_rank
  from public.predictions p
  where p.result = 'lost'
)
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
  at.name as away_team,
  ar.model_name
from ranked p
join public.matches m on m.id = p.match_id
left join public.analysis_runs ar on ar.id = p.analysis_run_id
left join public.teams ht on ht.id = m.home_team_id
left join public.teams at on at.id = m.away_team_id
where p.pick_rank = 1 and p.result = 'lost';
