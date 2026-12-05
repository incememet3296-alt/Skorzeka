create table if not exists public.model_runtime_config (
  model_name text primary key,
  active_team_weight numeric(5,4) not null default 0 check (active_team_weight >= 0 and active_team_weight <= 1),
  training_samples integer not null default 0 check (training_samples >= 0),
  validation_samples integer not null default 0 check (validation_samples >= 0),
  validation_brier numeric(10,6),
  baseline_validation_brier numeric(10,6),
  status text not null default 'baseline_guard' check (status in ('baseline_guard','candidate_selected','insufficient_validation')),
  details jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.model_runtime_config enable row level security;
drop policy if exists "Admins can read model runtime config" on public.model_runtime_config;
create policy "Admins can read model runtime config"
  on public.model_runtime_config for select to authenticated
  using (public.is_skorzeka_admin());
revoke all on public.model_runtime_config from anon, authenticated;
grant select on public.model_runtime_config to authenticated;
grant all on public.model_runtime_config to service_role;

insert into public.model_runtime_config(model_name,active_team_weight,status,details)
values ('SKORZE AI Season Poisson-DC v3 (adaptive)',0,'baseline_guard',
  '{"reason":"Önceki 250 maçlık testte takım ağırlıklı karışım lig baz çizgisinin gerisinde kaldı; yeni aday ağırlıklar doğrulanana kadar güvenli başlangıç olarak lig baz çizgisi kullanılır."}'::jsonb)
on conflict (model_name) do nothing;

create or replace function public.skorzeka_get_model_calibration()
returns table (
  market text, selection text, sample_count bigint,
  average_probability numeric, observed_rate numeric, calibration_multiplier numeric
)
language sql stable security invoker set search_path = public
as $$
  with settled as (
    select p.market,p.selection,(p.probability/100.0)::numeric as p,
      case when p.result='won' then 1.0 else 0.0 end as y
    from public.predictions p
    join public.analysis_runs ar on ar.id=p.analysis_run_id
    where ar.model_name='SKORZE AI Season Poisson-DC v3 (adaptive)'
      and p.result in ('won','lost')
      and p.market in ('1x2','total_goals','btts','first_half_goal')
  ), grouped as (
    select s.market,s.selection,count(*)::bigint as n,avg(s.p)::numeric as avg_p,avg(s.y)::numeric as observed
    from settled s group by s.market,s.selection
  )
  select g.market,g.selection,g.n,g.avg_p,g.observed,
    greatest(0.85,least(1.15,g.observed/nullif(g.avg_p,0)))::numeric
  from grouped g where g.n>=100 and g.avg_p>0;
$$;
revoke all on function public.skorzeka_get_model_calibration() from public,anon,authenticated;
grant execute on function public.skorzeka_get_model_calibration() to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname='skorzeka-model-tuning') then
    perform cron.unschedule(jobid) from cron.job where jobname='skorzeka-model-tuning';
  end if;
end $$;
select cron.schedule('skorzeka-model-tuning','30 3 * * *',$job$
  select net.http_post(
    url := 'https://xhjilyjruwpdiwchpvob.supabase.co/functions/v1/skorzeka-backtest',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name='skorzeka_cron_secret' limit 1)),
    body := '{"limit":250}'::jsonb, timeout_milliseconds := 120000
  );
$job$);
