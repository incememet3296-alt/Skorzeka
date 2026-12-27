-- Retire the Nesine virtual-football capture and prediction data layer.
drop table if exists public.virtual_page_snapshots cascade;
drop table if exists public.virtual_result_evaluations cascade;
drop table if exists public.virtual_odds_snapshots cascade;
drop table if exists public.virtual_predictions cascade;
drop table if exists public.virtual_match_records cascade;
