-- Výzva navždy: bez konce a bez cílového čísla (end_day i target jsou null).
alter table public.challenges
  alter column end_day drop not null,
  alter column target drop not null,
  add constraint challenges_forever check ((end_day is null) = (target is null));

create or replace function private.can_log_challenge(p_challenge uuid, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.challenges
    where id = p_challenge and pair_id = private.my_pair()
      and p_day between start_day and coalesce(end_day, 'infinity'::date))
$$;
