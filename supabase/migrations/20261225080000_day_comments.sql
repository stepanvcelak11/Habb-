-- Komentáře k jednomu cíli (návyku nebo výzvě) za konkrétní den. Píšou oba, maže autor.
create table public.day_comments (
  id           uuid primary key default gen_random_uuid(),
  pair_id      uuid not null default private.my_pair() references public.pairs on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles on delete cascade,
  habit_id     uuid,
  challenge_id uuid,
  day          date not null,
  body         text not null check (char_length(trim(body)) between 1 and 500),
  created_at   timestamptz not null default now(),
  foreign key (habit_id, pair_id) references public.habits (id, pair_id) on delete cascade,
  foreign key (challenge_id, pair_id) references public.challenges (id, pair_id) on delete cascade,
  check (num_nonnulls(habit_id, challenge_id) = 1)
);
create index on public.day_comments (pair_id, day);
create index on public.day_comments (habit_id);
create index on public.day_comments (challenge_id);

revoke all on public.day_comments from anon, authenticated;
grant select, delete on public.day_comments to authenticated;
grant insert (id, habit_id, challenge_id, day, body) on public.day_comments to authenticated;
alter table public.day_comments enable row level security;

-- Vnořený dotaz podléhá pravidlům návyků: komentáře soukromého návyku vidí jen jeho vlastník.
create policy "čtu" on public.day_comments for select to authenticated
  using (pair_id = (select private.my_pair()) and (habit_id is null or habit_id in (select id from public.habits)));
create policy "píšu za sebe" on public.day_comments for insert to authenticated
  with check (user_id = (select auth.uid()) and pair_id = (select private.my_pair()) and day <= current_date + 1
    and (habit_id is null or habit_id in (select id from public.habits)));
create policy "mažu svoje" on public.day_comments for delete to authenticated using (user_id = (select auth.uid()));

alter publication supabase_realtime add table public.day_comments;
