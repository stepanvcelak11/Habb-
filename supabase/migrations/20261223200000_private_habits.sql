-- Soukromý návyk: návyk, jeho záznamy i jeho freeze vidí jen vlastník.
alter table public.habits drop constraint habits_mode_check;
alter table public.habits add constraint habits_mode_check check (mode in ('together', 'solo', 'private'));

drop policy "čtu" on public.habits;
create policy "čtu" on public.habits for select to authenticated
  using (pair_id = (select private.my_pair()) and (mode <> 'private' or owner_id = (select auth.uid())));

-- Vnořený dotaz podléhá pravidlu výš, takže záznamy a freeze skrytého návyku zmizí s ním.
drop policy "čtu" on public.habit_logs;
create policy "čtu" on public.habit_logs for select to authenticated
  using (pair_id = (select private.my_pair()) and habit_id in (select id from public.habits));
drop policy "čtu" on public.freezes;
create policy "čtu" on public.freezes for select to authenticated
  using (pair_id = (select private.my_pair()) and (habit_id is null or habit_id in (select id from public.habits)));

create function private.habit_privacy() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Společný návyk má i záznamy parťáka, ty mu skrytím zmizet nesmí.
  if old.mode = 'together' then raise exception 'shared_habit_private'; end if;
  -- Realtime skrytý řádek parťákovi neoznámí. Dotek dvojice přiměje jeho appku načíst data znovu.
  update public.pairs set freeze_backdate_days = freeze_backdate_days where id = new.pair_id;
  return null;
end $$;
revoke all on function private.habit_privacy() from public, anon, authenticated;
create trigger habits_privacy after update of mode on public.habits
  for each row when (new.mode = 'private' and old.mode <> 'private') execute function private.habit_privacy();
