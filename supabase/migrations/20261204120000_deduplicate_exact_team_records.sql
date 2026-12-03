-- Merge exact-name team duplicates created by separate fixture providers.
create temp table team_dedupe_map on commit drop as
with usage as (
  select t.id,t.name,t.country,t.logo_url,
    (select count(*) from public.matches m where m.home_team_id=t.id or m.away_team_id=t.id) as match_usage
  from public.teams t
), ranked as (
  select id as old_id,
    first_value(id) over (
      partition by lower(trim(name))
      order by (lower(coalesce(country,''))='avrupa') asc, match_usage desc,
               (logo_url is not null) desc, id
    ) as canonical_id
  from usage
)
select old_id,canonical_id from ranked;

delete from public.match_statistics s
using team_dedupe_map d
where s.team_id=d.old_id and d.old_id<>d.canonical_id
  and exists (select 1 from public.match_statistics c where c.match_id=s.match_id and c.team_id=d.canonical_id);
update public.match_statistics s set team_id=d.canonical_id from team_dedupe_map d where s.team_id=d.old_id and d.old_id<>d.canonical_id;
update public.match_events e set team_id=d.canonical_id from team_dedupe_map d where e.team_id=d.old_id and d.old_id<>d.canonical_id;
update public.player_availability p set team_id=d.canonical_id from team_dedupe_map d where p.team_id=d.old_id and d.old_id<>d.canonical_id;
update public.matches m set home_team_id=d.canonical_id from team_dedupe_map d where m.home_team_id=d.old_id and d.old_id<>d.canonical_id;
update public.matches m set away_team_id=d.canonical_id from team_dedupe_map d where m.away_team_id=d.old_id and d.old_id<>d.canonical_id;
delete from public.teams t using team_dedupe_map d where t.id=d.old_id and d.old_id<>d.canonical_id;
