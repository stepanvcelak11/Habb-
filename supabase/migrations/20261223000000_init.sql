-- Habb: kompletní schéma. Lze vložit celé do Supabase → SQL Editor, nebo nasadit přes `supabase db push`.
-- Princip: každá tabulka s obsahem nese pair_id a RLS pouští jen členy téže dvojice.

create schema if not exists extensions;
create schema if not exists private;            -- není vystavené přes API
create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ───────────── Uživatelé a dvojice ─────────────

create table public.profiles (
  id           uuid primary key references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  timezone     text not null default 'Europe/Prague',
  created_at   timestamptz not null default now()
);

create table public.pairs (
  id                   uuid primary key default gen_random_uuid(),
  invite_code          text unique,             -- po připojení druhého se smaže
  freeze_backdate_days smallint not null default 7 check (freeze_backdate_days between 0 and 30),
  created_at           timestamptz not null default now()
);

-- Slot 1/2 + primární klíč = víc než dva lidé se do dvojice strukturálně nevejdou.
create table public.pair_members (
  pair_id       uuid not null references public.pairs on delete cascade,
  slot          smallint not null check (slot in (1, 2)),
  user_id       uuid not null unique references public.profiles on delete cascade,
  last_read_seq bigint not null default 0,
  joined_at     timestamptz not null default now(),
  primary key (pair_id, slot)
);

create function private.my_pair() returns uuid
language sql stable security definer set search_path = '' as $$
  select pair_id from public.pair_members where user_id = auth.uid()
$$;

create function private.my_today() returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce(
    (select timezone from public.profiles where id = auth.uid()), 'UTC'))::date
$$;

create function private.valid_timezone() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.timezone;      -- neznámá zóna vyhodí chybu
  return new;
end $$;
create trigger profiles_timezone before insert or update of timezone on public.profiles
  for each row execute function private.valid_timezone();

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(
    nullif(left(trim(new.raw_user_meta_data ->> 'display_name'), 40), ''),
    nullif(left(split_part(new.email, '@', 1), 40), ''),
    'Já'));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create function public.create_pair() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   -- 32 znaků, bez I/O/0/1
  bytes bytea := decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex');
  code text := '';
  new_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if private.my_pair() is not null then raise exception 'already_paired'; end if;
  for i in 0..5 loop code := code || substr(alphabet, get_byte(bytes, i) % 32 + 1, 1); end loop;
  for i in 16..17 loop code := code || substr(alphabet, get_byte(bytes, i) % 32 + 1, 1); end loop;
  insert into public.pairs (invite_code) values (code) returning id into new_id;
  insert into public.pair_members (pair_id, slot, user_id) values (new_id, 1, auth.uid());
  return new_id;
end $$;

create function public.join_pair(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  mine uuid := private.my_pair();
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select id into target from public.pairs
    where invite_code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')) for update;
  if target is null then raise exception 'invalid_code'; end if;
  if target = mine then raise exception 'own_code'; end if;
  if mine is not null then
    -- Oba si omylem založili dvojici: prázdnou vlastní lze opustit, neprázdnou ne (ztratila by se data).
    if exists (select 1 from public.pair_members where pair_id = mine and user_id <> auth.uid())
       or exists (select 1 from public.habits where pair_id = mine)
       or exists (select 1 from public.challenges where pair_id = mine)
       or exists (select 1 from public.messages where pair_id = mine)
    then raise exception 'already_paired'; end if;
    delete from public.pairs where id = mine;
  end if;
  insert into public.pair_members (pair_id, slot, user_id) values (target, 2, auth.uid());
  update public.pairs set invite_code = null where id = target;
  return target;
end $$;

-- ───────────── Návyky ─────────────

create table public.habits (
  id            uuid primary key default gen_random_uuid(),
  pair_id       uuid not null default private.my_pair() references public.pairs on delete cascade,
  owner_id      uuid not null default auth.uid() references public.profiles on delete cascade,
  mode          text not null check (mode in ('together', 'solo')),  -- plní oba | plní jen vlastník, druhý vidí
  title         text not null check (char_length(title) between 1 and 80),
  icon          text not null default 'check',
  kind          text not null check (kind in ('binary', 'count', 'duration')),
  target        numeric not null default 1 check (target > 0 and target <= 1000000),
  unit          text not null default '' check (char_length(unit) <= 20),
  weekly_target smallint check (weekly_target between 1 and 7),      -- null = každý den
  start_day     date not null default private.my_today(),
  archived_at   timestamptz,
  created_at    timestamptz not null default now(),
  unique (id, pair_id),
  check (kind <> 'binary' or target = 1)
);
create index on public.habits (pair_id);

create table public.habit_logs (
  habit_id   uuid not null,
  pair_id    uuid not null default private.my_pair(),
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  day        date not null,
  value      numeric not null check (value >= 0 and value <= 1000000),
  target     numeric not null,                  -- cíl platný v den záznamu (doplní trigger)
  effort     smallint check (effort between 1 and 5),
  updated_at timestamptz not null default now(),
  primary key (habit_id, user_id, day),
  foreign key (habit_id, pair_id) references public.habits (id, pair_id) on delete cascade
);
create index on public.habit_logs (pair_id, day);

-- Pozdější změna cíle nesmí přepsat historii: každý záznam si drží cíl, který platil, když vznikl.
create function private.stamp_log_target() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.target := old.target;
  else
    select target into new.target from public.habits where id = new.habit_id;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger habit_logs_target before insert or update on public.habit_logs
  for each row execute function private.stamp_log_target();

create function private.can_log_habit(p_habit uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.habits
    where id = p_habit and pair_id = private.my_pair()
      and (mode = 'together' or owner_id = auth.uid()))
$$;

-- Energie dne je oddělená od náročnosti záznamu: jen tak existuje i ve dnech, kdy se nic nesplnilo.
create table public.day_checkins (
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  pair_id uuid not null default private.my_pair() references public.pairs on delete cascade,
  day     date not null,
  energy  smallint not null check (energy between 1 and 5),
  primary key (user_id, day)
);
create index on public.day_checkins (pair_id, day);

-- ───────────── Freeze ─────────────

create table public.freezes (
  id         uuid primary key default gen_random_uuid(),
  pair_id    uuid not null default private.my_pair() references public.pairs on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  habit_id   uuid,                              -- null = všechny návyky
  start_day  date not null,
  end_day    date not null,
  reason     text not null check (reason in ('sick', 'travel', 'rest', 'other')),
  note       text not null default '' check (char_length(note) <= 200),
  backdated  boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (habit_id, pair_id) references public.habits (id, pair_id) on delete cascade,
  check (end_day >= start_day and end_day - start_day <= 60)
);
create index on public.freezes (pair_id, start_day);

create function private.check_freeze() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  today date := private.my_today();
  back  smallint;
begin
  if tg_op = 'UPDATE' then                      -- existující freeze lze jen zkrátit
    if new.end_day > old.end_day then raise exception 'freeze_only_shorten'; end if;
    return new;
  end if;
  select freeze_backdate_days into back from public.pairs where id = new.pair_id;
  if new.start_day < today - back then raise exception 'freeze_too_old'; end if;
  if new.start_day > today + 180 then raise exception 'freeze_too_far'; end if;
  new.backdated := new.start_day < today;
  return new;
end $$;
create trigger freezes_check before insert or update on public.freezes
  for each row execute function private.check_freeze();

-- ───────────── Sezónní výzvy ─────────────

create table public.challenges (
  id         uuid primary key default gen_random_uuid(),
  pair_id    uuid not null default private.my_pair() references public.pairs on delete cascade,
  created_by uuid not null default auth.uid() references public.profiles on delete cascade,
  title      text not null check (char_length(title) between 1 and 80),
  icon       text not null default 'flag',
  kind       text not null check (kind in ('days', 'sum')),       -- počet splněných dnů | součet (km, strany…)
  scope      text not null check (scope in ('each', 'joint')),    -- každý svůj cíl | společný součet
  target     numeric not null check (target > 0 and target <= 1000000),
  unit       text not null default '' check (char_length(unit) <= 20),
  start_day  date not null,
  end_day    date not null,
  created_at timestamptz not null default now(),
  unique (id, pair_id),
  check (end_day >= start_day and end_day - start_day <= 366),
  check (kind <> 'days' or target <= (end_day - start_day + 1) * case scope when 'joint' then 2 else 1 end)
);
create index on public.challenges (pair_id);

create table public.challenge_logs (
  challenge_id uuid not null,
  pair_id      uuid not null default private.my_pair(),
  user_id      uuid not null default auth.uid() references public.profiles on delete cascade,
  day          date not null,
  value        numeric not null check (value >= 0 and value <= 1000000),
  updated_at   timestamptz not null default now(),
  primary key (challenge_id, user_id, day),
  foreign key (challenge_id, pair_id) references public.challenges (id, pair_id) on delete cascade
);
create index on public.challenge_logs (pair_id);

create function private.can_log_challenge(p_challenge uuid, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.challenges
    where id = p_challenge and pair_id = private.my_pair() and p_day between start_day and end_day)
$$;

-- ───────────── Chat ─────────────

create function private.search_form(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, '')))
$$;

create table public.messages (
  id         uuid primary key default gen_random_uuid(),     -- generuje klient → opakované odeslání nezdvojí zprávu
  seq        bigint generated always as identity unique,     -- stabilní kurzor pro stránkování
  pair_id    uuid not null default private.my_pair() references public.pairs on delete cascade,
  sender_id  uuid not null default auth.uid() references public.profiles on delete cascade,
  kind       text not null default 'text' check (kind in ('text', 'ping', 'card')),
  body       text not null default '' check (char_length(body) <= 4000),
  card       jsonb check (card is null or (jsonb_typeof(card) = 'object' and pg_column_size(card) < 2000)),
  search     text generated always as (private.search_form(body)) stored,
  created_at timestamptz not null default now(),
  check ((kind = 'card') = (card is not null))
);
create index on public.messages (pair_id, seq desc);
create index on public.messages using gin (search extensions.gin_trgm_ops);

create table public.message_media (
  id         uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages on delete cascade,
  position   smallint not null default 0,
  kind       text not null check (kind in ('image', 'video')),
  path       text not null,                     -- {pair_id}/{uuid}.ext v bucketu chat-media
  thumb_path text,
  mime       text not null,
  width      int not null default 0,
  height     int not null default 0,
  duration   real,
  size       bigint not null default 0
);
create index on public.message_media (message_id);

create table public.message_reactions (
  message_id uuid not null references public.messages on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 16),
  primary key (message_id, user_id, emoji)
);

create function private.sees_message(p_message uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.messages where id = p_message and pair_id = private.my_pair())
$$;
create function private.owns_message(p_message uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.messages where id = p_message and sender_id = auth.uid())
$$;

-- Zpráva i přílohy v jedné transakci → druhý nikdy neuvidí zprávu bez fotek.
create function public.send_message(
  p_id uuid, p_body text default '', p_kind text default 'text', p_card jsonb default null, p_media jsonb default '[]'
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  if coalesce(trim(p_body), '') = '' and p_card is null and jsonb_array_length(p_media) = 0 then
    raise exception 'empty_message';
  end if;
  insert into public.messages (id, body, kind, card) values (p_id, coalesce(p_body, ''), p_kind, p_card)
    on conflict (id) do nothing;
  if not found then return; end if;
  insert into public.message_media (message_id, position, kind, path, thumb_path, mime, width, height, duration, size)
  select p_id, (m.ord - 1)::smallint, x.kind, x.path, x.thumb_path, x.mime,
         coalesce(x.width, 0), coalesce(x.height, 0), x.duration, coalesce(x.size, 0)
  from jsonb_array_elements(p_media) with ordinality as m(item, ord),
       jsonb_to_record(m.item) as x(kind text, path text, thumb_path text, mime text,
                                    width int, height int, duration real, size bigint);
end $$;

create function public.search_messages(p_query text, p_limit int default 50)
returns table (id uuid, seq bigint, sender_id uuid, body text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select m.id, m.seq, m.sender_id, m.body, m.created_at from public.messages m
  where char_length(trim(p_query)) >= 2
    and m.search like '%' || regexp_replace(private.search_form(trim(p_query)), '([\\%_])', '\\\1', 'g') || '%'
  order by m.seq desc limit least(p_limit, 100)
$$;

create function public.mark_read(p_seq bigint) returns void
language sql security definer set search_path = '' as $$
  update public.pair_members set last_read_seq = greatest(last_read_seq, p_seq) where user_id = auth.uid()
$$;

-- ───────────── Push notifikace ─────────────

create table public.push_subscriptions (
  endpoint   text primary key check (endpoint like 'https://%'),
  user_id    uuid not null default auth.uid() references public.profiles on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);

-- Jedno zařízení = jeden účet; po přihlášení někoho jiného se odběr přepíše na něj.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language sql security definer set search_path = '' as $$
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth
$$;

-- Server díky tomu nepotřebuje service-role klíč: odesílá pod tokenem odesílatele a vidí jen odběry parťáka.
create function public.partner_push_targets() returns table (endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = '' as $$
  select s.endpoint, s.p256dh, s.auth from public.push_subscriptions s
  join public.pair_members m on m.user_id = s.user_id
  where m.pair_id = private.my_pair() and m.user_id <> auth.uid()
$$;

create function public.drop_partner_push_target(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions s using public.pair_members m
  where s.endpoint = p_endpoint and m.user_id = s.user_id
    and m.pair_id = private.my_pair() and m.user_id <> auth.uid()
$$;

-- ───────────── Oprávnění a RLS ─────────────

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon;
revoke all on all functions in schema private from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.my_pair(), private.my_today(), private.can_log_habit(uuid),
  private.can_log_challenge(uuid, date), private.search_form(text), private.sees_message(uuid),
  private.owns_message(uuid) to authenticated;
grant execute on function public.create_pair(), public.join_pair(text),
  public.send_message(uuid, text, text, jsonb, jsonb), public.search_messages(text, int), public.mark_read(bigint),
  public.save_push_subscription(text, text, text), public.partner_push_targets(),
  public.drop_partner_push_target(text) to authenticated;

grant select on all tables in schema public to authenticated;
grant update (display_name, timezone) on public.profiles to authenticated;
grant update (freeze_backdate_days) on public.pairs to authenticated;
grant insert (id, mode, title, icon, kind, target, unit, weekly_target, start_day),
      update (mode, title, icon, target, unit, weekly_target, archived_at) on public.habits to authenticated;
grant insert (habit_id, user_id, day, value, effort), update (habit_id, user_id, day, value, effort), delete
  on public.habit_logs to authenticated;
grant insert (user_id, day, energy), update (user_id, day, energy), delete on public.day_checkins to authenticated;
grant insert (id, habit_id, start_day, end_day, reason, note), update (end_day), delete on public.freezes to authenticated;
grant insert (id, title, icon, kind, scope, target, unit, start_day, end_day),
      update (title, icon, target, unit, end_day), delete on public.challenges to authenticated;
grant insert (challenge_id, user_id, day, value), update (challenge_id, user_id, day, value), delete
  on public.challenge_logs to authenticated;
grant insert (id, body, kind, card), delete on public.messages to authenticated;
grant insert on public.message_media to authenticated;
grant insert (message_id, user_id, emoji), delete on public.message_reactions to authenticated;
grant delete on public.push_subscriptions to authenticated;

alter table public.profiles           enable row level security;
alter table public.pairs              enable row level security;
alter table public.pair_members       enable row level security;
alter table public.habits             enable row level security;
alter table public.habit_logs         enable row level security;
alter table public.day_checkins       enable row level security;
alter table public.freezes            enable row level security;
alter table public.challenges         enable row level security;
alter table public.challenge_logs     enable row level security;
alter table public.messages           enable row level security;
alter table public.message_media      enable row level security;
alter table public.message_reactions  enable row level security;
alter table public.push_subscriptions enable row level security;

create policy "vidím sebe a parťáka" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or id in (select user_id from public.pair_members));
create policy "upravuji sebe" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "moje dvojice" on public.pairs for select to authenticated using (id = (select private.my_pair()));
create policy "pravidla dvojice" on public.pairs for update to authenticated
  using (id = (select private.my_pair())) with check (id = (select private.my_pair()));
create policy "členové mé dvojice" on public.pair_members for select to authenticated
  using (pair_id = (select private.my_pair()));

create policy "čtu" on public.habits for select to authenticated using (pair_id = (select private.my_pair()));
create policy "zakládám" on public.habits for insert to authenticated
  with check (pair_id = (select private.my_pair()) and owner_id = (select auth.uid()));
create policy "upravuji svoje a společné" on public.habits for update to authenticated
  using (pair_id = (select private.my_pair()) and (mode = 'together' or owner_id = (select auth.uid())))
  with check (pair_id = (select private.my_pair()) and (mode = 'together' or owner_id = (select auth.uid())));

create policy "čtu" on public.habit_logs for select to authenticated using (pair_id = (select private.my_pair()));
create policy "zapisuji za sebe" on public.habit_logs for insert to authenticated
  with check (user_id = (select auth.uid()) and pair_id = (select private.my_pair()) and private.can_log_habit(habit_id));
create policy "měním svoje" on public.habit_logs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and private.can_log_habit(habit_id));
create policy "mažu svoje" on public.habit_logs for delete to authenticated using (user_id = (select auth.uid()));

create policy "čtu" on public.day_checkins for select to authenticated using (pair_id = (select private.my_pair()));
create policy "zapisuji za sebe" on public.day_checkins for insert to authenticated
  with check (user_id = (select auth.uid()) and pair_id = (select private.my_pair()));
create policy "měním svoje" on public.day_checkins for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "mažu svoje" on public.day_checkins for delete to authenticated using (user_id = (select auth.uid()));

create policy "čtu" on public.freezes for select to authenticated using (pair_id = (select private.my_pair()));
create policy "zakládám sobě" on public.freezes for insert to authenticated
  with check (user_id = (select auth.uid()) and pair_id = (select private.my_pair())
    and (habit_id is null or private.can_log_habit(habit_id)));
create policy "zkracuji svoje" on public.freezes for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "ruším svoje" on public.freezes for delete to authenticated using (user_id = (select auth.uid()));

create policy "čtu" on public.challenges for select to authenticated using (pair_id = (select private.my_pair()));
create policy "zakládám" on public.challenges for insert to authenticated
  with check (pair_id = (select private.my_pair()) and created_by = (select auth.uid()));
create policy "upravuje autor" on public.challenges for update to authenticated
  using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
create policy "maže autor" on public.challenges for delete to authenticated using (created_by = (select auth.uid()));

create policy "čtu" on public.challenge_logs for select to authenticated using (pair_id = (select private.my_pair()));
create policy "zapisuji za sebe" on public.challenge_logs for insert to authenticated
  with check (user_id = (select auth.uid()) and pair_id = (select private.my_pair())
    and private.can_log_challenge(challenge_id, day));
create policy "měním svoje" on public.challenge_logs for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and private.can_log_challenge(challenge_id, day));
create policy "mažu svoje" on public.challenge_logs for delete to authenticated using (user_id = (select auth.uid()));

create policy "čtu" on public.messages for select to authenticated using (pair_id = (select private.my_pair()));
create policy "píšu" on public.messages for insert to authenticated
  with check (pair_id = (select private.my_pair()) and sender_id = (select auth.uid()));
create policy "mažu svoje" on public.messages for delete to authenticated using (sender_id = (select auth.uid()));

create policy "čtu" on public.message_media for select to authenticated using (private.sees_message(message_id));
create policy "přikládám ke své zprávě" on public.message_media for insert to authenticated
  with check (private.owns_message(message_id)
    and split_part(path, '/', 1) = (select private.my_pair())::text
    and (thumb_path is null or split_part(thumb_path, '/', 1) = (select private.my_pair())::text));

create policy "čtu" on public.message_reactions for select to authenticated using (private.sees_message(message_id));
create policy "reaguji" on public.message_reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and private.sees_message(message_id));
create policy "ruším svoji" on public.message_reactions for delete to authenticated using (user_id = (select auth.uid()));

create policy "moje zařízení" on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy "odhlašuji zařízení" on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));

-- ───────────── Storage ─────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-media', 'chat-media', false, 52428800,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm']);

create policy "chat-media: čte dvojice" on storage.objects for select to authenticated
  using (bucket_id = 'chat-media' and (storage.foldername(name))[1] = (select private.my_pair())::text);
create policy "chat-media: nahrává dvojice" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-media' and (storage.foldername(name))[1] = (select private.my_pair())::text);
create policy "chat-media: maže autor" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-media' and owner_id = (select auth.uid())::text);

-- ───────────── Realtime ─────────────

alter publication supabase_realtime add table
  public.profiles, public.pairs, public.pair_members, public.habits, public.habit_logs, public.day_checkins, public.freezes,
  public.challenges, public.challenge_logs, public.messages, public.message_reactions;
