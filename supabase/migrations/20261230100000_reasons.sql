-- Důvod nesplnění je komentář s platností: until = poslední den, na který se vztahuje. Null = obyčejný komentář.
alter table public.day_comments
  add column until date,
  add constraint day_comments_until check (until between day and day + 60);
grant insert (until) on public.day_comments to authenticated;
