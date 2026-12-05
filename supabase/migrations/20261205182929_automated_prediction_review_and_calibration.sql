create table if not exists public.model_learning_snapshots (
  id uuid primary key default gen_random_uuid(),
  model_name text not null,
  snapshot_date date not null default current_date,
  market text not null,
  selection text not null,
  sample_count integer not null default 0 check (sample_count >= 0),
  average_probability numeric(8,5),
  observed_rate numeric(8,5),
  calibration_multiplier numeric(8,5) not null default 1,
  status text not null default 'collecting' check (status in ('collecting','calibrated','insufficient_data')),
  details jsonb not null default '{}'::jsonb,
  evaluated_at timestamptz not null default now(),
  unique (model_name, snapshot_date, market, selection)
);

alter table public.model_learning_snapshots enable row level security;
drop policy if exists "Admins can read model learning snapshots" on public.model_learning_snapshots;
create policy "Admins can read model learning snapshots"
  on public.model_learning_snapshots for select to authenticated
  using (public.is_skorzeka_admin());

revoke all on public.model_learning_snapshots from anon, authenticated;
grant select on public.model_learning_snapshots to authenticated;
grant all on public.model_learning_snapshots to service_role;

create or replace function public.skorzeka_get_model_calibration()
returns table (
  market text,
  selection text,
  sample_count bigint,
  average_probability numeric,
  observed_rate numeric,
  calibration_multiplier numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  with settled as (
    select p.market, p.selection,
      (p.probability / 100.0)::numeric as p,
      case when p.result = 'won' then 1.0 else 0.0 end as y
    from public.predictions p
    join public.analysis_runs ar on ar.id = p.analysis_run_id
    where ar.model_name = 'SKORZE AI Season Poisson-DC v2 (70/30)'
      and p.result in ('won','lost')
      and p.market in ('1x2','total_goals','btts','first_half_goal')
  ), grouped as (
    select s.market, s.selection, count(*)::bigint as n,
      avg(s.p)::numeric as avg_p, avg(s.y)::numeric as observed
    from settled s
    group by s.market, s.selection
  )
  select g.market, g.selection, g.n, g.avg_p, g.observed,
    greatest(0.85, least(1.15, g.observed / nullif(g.avg_p,0)))::numeric as multiplier
  from grouped g
  where g.n >= 100 and g.avg_p > 0;
$$;

revoke all on function public.skorzeka_get_model_calibration() from public, anon, authenticated;
grant execute on function public.skorzeka_get_model_calibration() to service_role;
