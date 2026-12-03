-- Stable provider event IDs make event imports safe to retry.
create unique index if not exists match_events_external_id_unique
  on public.match_events(external_id)
  where external_id is not null;
