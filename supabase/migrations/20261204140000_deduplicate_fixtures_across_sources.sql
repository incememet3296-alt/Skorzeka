-- Merge duplicate fixtures from OpenFoot, OpenLigaDB, OpenFootball and Open-Matchday.
-- Canonical provider priority: OpenFoot, OpenLigaDB, Open-Matchday, OpenFootball.
create temp table match_dedupe_map on commit drop as
with usage as (
  select m.id,m.league_id,m.kickoff_at,m.home_team_id,m.away_team_id,
    case m.source_payload->>'source'
      when 'openfoot' then 1
      when 'openligadb' then 2
      when 'openmatchday' then 3
      when 'openfootball' then 4
      else 5
    end as source_priority,
    (m.home_score is not null and m.away_score is not null) as has_score,
    (m.source_payload->>'time_is_not_timezone_normalized' = 'true') as approximate_time,
    (select count(*) from public.match_statistics s where s.match_id=m.id) as stat_count,
    (select count(*) from public.match_events e where e.match_id=m.id) as event_count
  from public.matches m
), ranked as (
  select id as old_id,
    first_value(id) over (
      partition by league_id,(kickoff_at at time zone 'UTC')::date,home_team_id,away_team_id
      order by source_priority asc,has_score desc,stat_count desc,event_count desc,approximate_time asc,id
    ) as canonical_id
  from usage
)
select old_id,canonical_id from ranked;

update public.match_statistics c
set stats = coalesce(s.stats,'{}'::jsonb) || coalesce(c.stats,'{}'::jsonb),
    captured_at = greatest(c.captured_at,s.captured_at)
from public.match_statistics s
join match_dedupe_map d on d.old_id=s.match_id and d.old_id<>d.canonical_id
where c.match_id=d.canonical_id and c.team_id=s.team_id;

delete from public.match_statistics s
using match_dedupe_map d
where s.match_id=d.old_id and d.old_id<>d.canonical_id
  and exists (select 1 from public.match_statistics c where c.match_id=d.canonical_id and c.team_id=s.team_id);

update public.match_statistics s set match_id=d.canonical_id
from match_dedupe_map d where s.match_id=d.old_id and d.old_id<>d.canonical_id;
update public.analysis_runs a set match_id=d.canonical_id from match_dedupe_map d where a.match_id=d.old_id and d.old_id<>d.canonical_id;
update public.predictions p set match_id=d.canonical_id from match_dedupe_map d where p.match_id=d.old_id and d.old_id<>d.canonical_id;

delete from public.user_favorites f
using match_dedupe_map d
where f.match_id=d.old_id and d.old_id<>d.canonical_id
  and exists (select 1 from public.user_favorites c where c.user_id=f.user_id and c.match_id=d.canonical_id);
update public.user_favorites f set match_id=d.canonical_id from match_dedupe_map d where f.match_id=d.old_id and d.old_id<>d.canonical_id;

update public.match_odds_snapshots o set match_id=d.canonical_id from match_dedupe_map d where o.match_id=d.old_id and d.old_id<>d.canonical_id;
update public.match_events e set match_id=d.canonical_id from match_dedupe_map d where e.match_id=d.old_id and d.old_id<>d.canonical_id;

delete from public.match_events e
using (
  select id,row_number() over (
    partition by match_id,event_type,minute,team_id,
      coalesce(details->>'scorer',''),coalesce(details->>'score_home',''),coalesce(details->>'score_away','')
    order by id
  ) as rn
  from public.match_events
) d
where e.id=d.id and d.rn>1;

update public.matches c
set home_score=coalesce(c.home_score,d.home_score),
    away_score=coalesce(c.away_score,d.away_score),
    status=case when c.status in ('scheduled','postponed') and d.status='finished' then 'finished' else c.status end
from public.matches d
join match_dedupe_map map on map.old_id=d.id and map.old_id<>map.canonical_id
where c.id=map.canonical_id;

delete from public.matches m using match_dedupe_map d where m.id=d.old_id and d.old_id<>d.canonical_id;

create unique index if not exists matches_league_date_teams_unique
on public.matches(league_id,((kickoff_at at time zone 'UTC')::date),home_team_id,away_team_id);
