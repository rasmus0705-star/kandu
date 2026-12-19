-- =====================================================================
-- Kandu – datoafstemning
-- Kør hele filen i Supabase: SQL Editor -> New query -> indsæt -> Run.
-- Filen kan køres igen uden at slette data (tabeller oprettes kun hvis
-- de mangler; funktioner og politikker erstattes).
--
-- Adgangsmodel:
--   * Opretteren er logget ind (Supabase Auth, rolle "authenticated")
--     og læser/retter KUN sine egne afstemninger direkte i tabellerne (RLS).
--   * Deltagere er ikke logget ind (rolle "anon") og har ingen adgang til
--     tabellerne. De går udelukkende gennem tre funktioner:
--       kandu_get_poll, kandu_join, kandu_answer
--     som kræver afstemningens id (står i linket) og aldrig viser emails.
-- =====================================================================

-- ---------- Tabeller -------------------------------------------------

create table if not exists public.kandu_polls (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title           text not null check (char_length(btrim(title)) between 1 and 120),
  description     text check (char_length(description) <= 2000),
  location        text check (char_length(location) <= 200),
  deadline        date,
  final_option_id uuid,
  created_at      timestamptz not null default now()
);

alter table public.kandu_polls
  add column if not exists theme text not null default 'meeting'
  constraint kandu_polls_theme_check check (theme in ('meeting', 'club', 'dinner', 'party', 'outdoor'));

create table if not exists public.kandu_options (
  id         uuid primary key default gen_random_uuid(),
  poll_id    uuid not null references public.kandu_polls(id) on delete cascade,
  day        date not null,
  start_time time,
  end_time   time,
  created_at timestamptz not null default now(),
  constraint kandu_options_poll_id_id_key unique (poll_id, id),
  constraint kandu_options_end_needs_start check (end_time is null or start_time is not null)
);

create table if not exists public.kandu_participants (
  id          uuid primary key default gen_random_uuid(),
  poll_id     uuid not null references public.kandu_polls(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  email       text check (char_length(email) <= 200),
  self_added  boolean not null default false,
  comment     text check (char_length(comment) <= 300),
  answered_at timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists public.kandu_answers (
  participant_id uuid not null references public.kandu_participants(id) on delete cascade,
  option_id      uuid not null references public.kandu_options(id) on delete cascade,
  status         text not null check (status in ('yes', 'maybe', 'no')),
  primary key (participant_id, option_id)
);

-- Den valgte dato skal høre til samme afstemning. Slettes datoen, nulstilles valget.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'kandu_polls_final_option_fk') then
    alter table public.kandu_polls
      add constraint kandu_polls_final_option_fk
      foreign key (id, final_option_id)
      references public.kandu_options (poll_id, id)
      on delete set null (final_option_id);
  end if;
end $$;

create index if not exists kandu_polls_owner_idx        on public.kandu_polls (owner_id);
create index if not exists kandu_options_poll_idx       on public.kandu_options (poll_id);
create index if not exists kandu_participants_poll_idx  on public.kandu_participants (poll_id);
create index if not exists kandu_answers_option_idx     on public.kandu_answers (option_id);
create unique index if not exists kandu_participants_name_uq
  on public.kandu_participants (poll_id, lower(btrim(name)));

-- ---------- Rettigheder og RLS ---------------------------------------

alter table public.kandu_polls        enable row level security;
alter table public.kandu_options      enable row level security;
alter table public.kandu_participants enable row level security;
alter table public.kandu_answers      enable row level security;

revoke all on public.kandu_polls, public.kandu_options,
              public.kandu_participants, public.kandu_answers from public, anon, authenticated;
grant select, insert, update, delete
   on public.kandu_polls, public.kandu_options,
      public.kandu_participants, public.kandu_answers to authenticated;

-- Hjælper: ejer den indloggede bruger afstemningen?
create or replace function public.kandu_owns(p_poll_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.kandu_polls
    where id = p_poll_id and owner_id = auth.uid()
  );
$$;

drop policy if exists kandu_polls_owner        on public.kandu_polls;
drop policy if exists kandu_options_owner      on public.kandu_options;
drop policy if exists kandu_participants_owner on public.kandu_participants;
drop policy if exists kandu_answers_owner      on public.kandu_answers;

create policy kandu_polls_owner on public.kandu_polls
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy kandu_options_owner on public.kandu_options
  for all to authenticated
  using (public.kandu_owns(poll_id))
  with check (public.kandu_owns(poll_id));

create policy kandu_participants_owner on public.kandu_participants
  for all to authenticated
  using (public.kandu_owns(poll_id))
  with check (public.kandu_owns(poll_id));

create policy kandu_answers_owner on public.kandu_answers
  for all to authenticated
  using (exists (select 1 from public.kandu_participants p
                 where p.id = participant_id and public.kandu_owns(p.poll_id)))
  with check (exists (select 1 from public.kandu_participants p
                      join public.kandu_options o on o.poll_id = p.poll_id
                      where p.id = participant_id and o.id = option_id
                        and public.kandu_owns(p.poll_id)));

-- ---------- Funktioner -----------------------------------------------

-- Hele afstemningen som JSON. Bruges af både deltager- og opretter-siden.
-- Emails tages kun med, hvis den der spørger ejer afstemningen.
create or replace function public.kandu_get_poll(p_poll_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_poll  public.kandu_polls;
  v_owner boolean;
begin
  select * into v_poll from public.kandu_polls where id = p_poll_id;
  if not found then
    return null;
  end if;
  v_owner := coalesce(v_poll.owner_id = auth.uid(), false);

  return jsonb_build_object(
    'id',              v_poll.id,
    'title',           v_poll.title,
    'description',     v_poll.description,
    'location',        v_poll.location,
    'deadline',        v_poll.deadline,
    'theme',           v_poll.theme,
    'final_option_id', v_poll.final_option_id,
    'created_at',      v_poll.created_at,
    'is_owner',        v_owner,
    'sender_name', (
      select nullif(left(btrim(u.raw_user_meta_data->>'kandu_sender_name'), 60), '')
      from auth.users u
      where u.id = v_poll.owner_id
        and jsonb_typeof(u.raw_user_meta_data->'kandu_sender_name') = 'string'
    ),
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',         o.id,
               'day',        o.day,
               'start_time', to_char(o.start_time, 'HH24:MI'),
               'end_time',   to_char(o.end_time, 'HH24:MI'))
             order by o.day, o.start_time nulls first, o.created_at)
      from public.kandu_options o
      where o.poll_id = v_poll.id), '[]'::jsonb),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id',          p.id,
               'name',        p.name,
               'email',       case when v_owner then p.email end,
               'self_added',  p.self_added,
               'comment',     p.comment,
               'answered_at', p.answered_at,
               'answers', coalesce((
                  select jsonb_object_agg(a.option_id, a.status)
                  from public.kandu_answers a
                  where a.participant_id = p.id), '{}'::jsonb))
             order by lower(p.name))
      from public.kandu_participants p
      where p.poll_id = v_poll.id), '[]'::jsonb)
  );
end;
$$;

-- Deltager der ikke står på listen tilføjer sig selv. Returnerer deltager-id.
-- Findes navnet allerede, returneres det eksisterende id.
create or replace function public.kandu_join(p_poll_id uuid, p_name text)
returns uuid
language plpgsql volatile security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_poll public.kandu_polls;
  v_id   uuid;
begin
  select * into v_poll from public.kandu_polls where id = p_poll_id for update;
  if not found then
    raise exception 'Afstemningen findes ikke';
  end if;
  if v_poll.final_option_id is not null then
    raise exception 'Afstemningen er afsluttet';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 60 then
    raise exception 'Skriv et navn på 1-60 tegn';
  end if;

  select id into v_id from public.kandu_participants
  where poll_id = p_poll_id and lower(btrim(name)) = lower(v_name);
  if found then
    return v_id;
  end if;

  if (select count(*) from public.kandu_participants where poll_id = p_poll_id) >= 200 then
    raise exception 'Der er ikke plads til flere deltagere';
  end if;

  insert into public.kandu_participants (poll_id, name, self_added)
  values (p_poll_id, v_name, true)
  returning id into v_id;
  return v_id;
end;
$$;

-- Gem (eller ret) en deltagers svar.
-- p_answers: {"<option_id>": "yes" | "maybe" | "no", ...}
-- Datoer der ikke er med i p_answers, tæller som "kan ikke".
create or replace function public.kandu_answer(
  p_poll_id        uuid,
  p_participant_id uuid,
  p_answers        jsonb,
  p_comment        text default null
)
returns boolean
language plpgsql volatile security definer
set search_path = public
as $$
declare
  v_poll public.kandu_polls;
begin
  select * into v_poll from public.kandu_polls where id = p_poll_id for update;
  if not found then
    raise exception 'Afstemningen findes ikke';
  end if;
  if v_poll.final_option_id is not null then
    raise exception 'Afstemningen er afsluttet';
  end if;
  if not exists (select 1 from public.kandu_participants
                 where id = p_participant_id and poll_id = p_poll_id) then
    raise exception 'Deltageren findes ikke i denne afstemning';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object'
     or exists (select 1 from jsonb_each_text(p_answers) a
                where a.value not in ('yes', 'maybe', 'no')) then
    raise exception 'Ugyldige svar';
  end if;

  delete from public.kandu_answers where participant_id = p_participant_id;

  insert into public.kandu_answers (participant_id, option_id, status)
  select p_participant_id, o.id, a.value
  from jsonb_each_text(p_answers) a
  join public.kandu_options o on o.id::text = a.key and o.poll_id = p_poll_id
  where a.value in ('yes', 'maybe', 'no');

  update public.kandu_participants
     set comment     = nullif(left(btrim(coalesce(p_comment, '')), 300), ''),
         answered_at = now()
   where id = p_participant_id;

  return true;
end;
$$;

-- Opret afstemning med datoer og deltagere i én transaktion.
-- Kører som den indloggede bruger, så RLS gælder.
-- p_options:      [{"day":"2027-01-15","start_time":"19:00","end_time":"21:00"}, ...]
-- p_participants: [{"name":"Bo","email":"bo@example.dk"}, ...]
create or replace function public.kandu_create_poll(
  p_title        text,
  p_description  text,
  p_location     text,
  p_deadline     date,
  p_options      jsonb,
  p_participants jsonb default '[]'::jsonb
)
returns uuid
language plpgsql volatile security invoker
set search_path = public
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Du skal være logget ind';
  end if;
  if p_options is null or jsonb_typeof(p_options) <> 'array'
     or jsonb_array_length(p_options) < 1 then
    raise exception 'Tilføj mindst én dato';
  end if;
  if jsonb_array_length(p_options) > 40 then
    raise exception 'Højst 40 datoer';
  end if;
  if p_participants is not null and jsonb_typeof(p_participants) = 'array'
     and jsonb_array_length(p_participants) > 200 then
    raise exception 'Højst 200 deltagere';
  end if;

  insert into public.kandu_polls (owner_id, title, description, location, deadline)
  values (auth.uid(),
          btrim(p_title),
          nullif(btrim(coalesce(p_description, '')), ''),
          nullif(btrim(coalesce(p_location, '')), ''),
          p_deadline)
  returning id into v_id;

  insert into public.kandu_options (poll_id, day, start_time, end_time)
  select v_id,
         (o->>'day')::date,
         nullif(o->>'start_time', '')::time,
         nullif(o->>'end_time', '')::time
  from jsonb_array_elements(p_options) o;

  insert into public.kandu_participants (poll_id, name, email)
  select distinct on (lower(btrim(p->>'name')))
         v_id,
         btrim(p->>'name'),
         nullif(lower(btrim(coalesce(p->>'email', ''))), '')
  from jsonb_array_elements(coalesce(p_participants, '[]'::jsonb)) p
  where btrim(coalesce(p->>'name', '')) <> '';

  return v_id;
end;
$$;

-- Behold den tidligere funktion til allerede åbne klienter. Temaet gemmes atomisk med afstemningen.
create or replace function public.kandu_create_themed_poll(
  p_title        text,
  p_description  text,
  p_location     text,
  p_deadline     date,
  p_options      jsonb,
  p_participants jsonb,
  p_theme        text
)
returns uuid
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  v_id := public.kandu_create_poll(p_title, p_description, p_location, p_deadline, p_options, p_participants);
  update public.kandu_polls set theme = p_theme where id = v_id;
  return v_id;
end;
$$;

-- Opretterens oversigt med status-tal. Kører som brugeren (RLS).
create or replace function public.kandu_my_polls()
returns jsonb
language sql stable security invoker
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  from (
    select p.id, p.title, p.location, p.deadline, p.created_at, p.final_option_id,
           (select jsonb_build_object('day', o.day,
                                      'start_time', to_char(o.start_time, 'HH24:MI'),
                                      'end_time',   to_char(o.end_time, 'HH24:MI'))
              from public.kandu_options o where o.id = p.final_option_id) as final_option,
           (select min(o.day) from public.kandu_options o where o.poll_id = p.id) as first_day,
           (select max(o.day) from public.kandu_options o where o.poll_id = p.id) as last_day,
           (select count(*) from public.kandu_options o where o.poll_id = p.id) as n_options,
           (select count(*) from public.kandu_participants pp where pp.poll_id = p.id) as n_participants,
           (select count(*) from public.kandu_participants pp
             where pp.poll_id = p.id and pp.answered_at is not null) as n_answered
    from public.kandu_polls p
    where p.owner_id = auth.uid()
  ) x;
$$;

-- ---------- Hvem må kalde hvad ---------------------------------------

revoke all on function public.kandu_owns(uuid)                                 from public, anon;
revoke all on function public.kandu_get_poll(uuid)                             from public;
revoke all on function public.kandu_join(uuid, text)                           from public;
revoke all on function public.kandu_answer(uuid, uuid, jsonb, text)            from public;
revoke all on function public.kandu_create_poll(text, text, text, date, jsonb, jsonb) from public, anon;
revoke all on function public.kandu_create_themed_poll(text, text, text, date, jsonb, jsonb, text) from public, anon;
revoke all on function public.kandu_my_polls()                                 from public, anon;

grant execute on function public.kandu_owns(uuid)                              to authenticated;
grant execute on function public.kandu_get_poll(uuid)                          to anon, authenticated;
grant execute on function public.kandu_join(uuid, text)                        to anon, authenticated;
grant execute on function public.kandu_answer(uuid, uuid, jsonb, text)         to anon, authenticated;
grant execute on function public.kandu_create_poll(text, text, text, date, jsonb, jsonb) to authenticated;
grant execute on function public.kandu_create_themed_poll(text, text, text, date, jsonb, jsonb, text) to authenticated;
grant execute on function public.kandu_my_polls()                              to authenticated;

-- =====================================================================
-- Push-beskeder til opretteren
-- Der sendes KUN besked, når
--   1) alle på listen har svaret, eller
--   2) svarfristen er overskredet, og nogen stadig mangler.
-- Hver besked sendes én gang pr. afstemning. Selve afsendelsen sker i
-- Edge Function "kandu-push" (supabase/functions/kandu-push/index.ts).
-- =====================================================================

-- Markeringer af sendte beskeder. Første gang kolonnerne tilføjes, markeres
-- eksisterende afstemninger som allerede sendt, så der ikke kommer en bunke gamle beskeder.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'kandu_polls' and column_name = 'notified_all_at') then
    alter table public.kandu_polls add column notified_all_at timestamptz;
    alter table public.kandu_polls add column notified_deadline_at timestamptz;
    update public.kandu_polls set notified_all_at = now(), notified_deadline_at = now();
  end if;
end $$;

create table if not exists public.kandu_push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  device     text check (char_length(device) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists kandu_push_user_idx on public.kandu_push_subscriptions (user_id);

alter table public.kandu_push_subscriptions enable row level security;
revoke all on public.kandu_push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.kandu_push_subscriptions to authenticated;

drop policy if exists kandu_push_owner on public.kandu_push_subscriptions;
create policy kandu_push_owner on public.kandu_push_subscriptions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Ny deltager, eller et svar der slettes: "alle har svaret" kan sendes igen senere.
create or replace function public.kandu_reset_notified_all()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or (new.answered_at is null and old.answered_at is not null) then
    update public.kandu_polls set notified_all_at = null
    where id = new.poll_id and notified_all_at is not null;
  end if;
  return null;
end;
$$;

drop trigger if exists kandu_participants_reset_notified on public.kandu_participants;
create trigger kandu_participants_reset_notified
  after insert or update of answered_at on public.kandu_participants
  for each row execute function public.kandu_reset_notified_all();

-- Ny svarfrist: beskeden om overskredet frist kan sendes igen.
create or replace function public.kandu_reset_notified_deadline()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.deadline is distinct from old.deadline then
    new.notified_deadline_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists kandu_polls_reset_deadline on public.kandu_polls;
create trigger kandu_polls_reset_deadline
  before update of deadline on public.kandu_polls
  for each row execute function public.kandu_reset_notified_deadline();

-- Finder og "reserverer" de beskeder, der skal sendes nu. Kaldes kun af Edge Function
-- (service role). Samme besked returneres aldrig to gange.
create or replace function public.kandu_push_due()
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Europe/Copenhagen')::date;
  v_out   jsonb := '[]'::jsonb;
  r       record;
begin
  for r in
    update public.kandu_polls p
       set notified_all_at = now()
     where p.notified_all_at is null
       and p.final_option_id is null
       and exists (select 1 from public.kandu_participants x where x.poll_id = p.id)
       and not exists (select 1 from public.kandu_participants x
                       where x.poll_id = p.id and x.answered_at is null)
    returning p.id, p.owner_id, p.title, 'all'::text as kind
  loop
    v_out := v_out || public.kandu_push_item(r.id, r.owner_id, r.title, r.kind);
  end loop;

  for r in
    update public.kandu_polls p
       set notified_deadline_at = now()
     where p.notified_deadline_at is null
       and p.final_option_id is null
       and p.deadline is not null
       and p.deadline < v_today
       and exists (select 1 from public.kandu_participants x
                   where x.poll_id = p.id and x.answered_at is null)
    returning p.id, p.owner_id, p.title, 'deadline'::text as kind
  loop
    v_out := v_out || public.kandu_push_item(r.id, r.owner_id, r.title, r.kind);
  end loop;

  return v_out;
end;
$$;

create or replace function public.kandu_push_item(p_poll_id uuid, p_owner uuid, p_title text, p_kind text)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select jsonb_build_object(
    'poll_id',    p_poll_id,
    'kind',       p_kind,
    'title',      p_title,
    'n',          (select count(*) from public.kandu_participants x where x.poll_id = p_poll_id),
    'n_answered', (select count(*) from public.kandu_participants x where x.poll_id = p_poll_id and x.answered_at is not null),
    'missing',    coalesce((select string_agg(x.name, ', ' order by lower(x.name))
                            from public.kandu_participants x
                            where x.poll_id = p_poll_id and x.answered_at is null), ''),
    'subscriptions', coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
                               from public.kandu_push_subscriptions s
                               where s.user_id = p_owner), '[]'::jsonb)
  );
$$;

revoke all on function public.kandu_reset_notified_all()                 from public, anon, authenticated;
revoke all on function public.kandu_reset_notified_deadline()            from public, anon, authenticated;
revoke all on function public.kandu_push_due()                           from public, anon, authenticated;
revoke all on function public.kandu_push_item(uuid, uuid, text, text)    from public, anon, authenticated;
grant execute on function public.kandu_push_due()                        to service_role;
grant execute on function public.kandu_push_item(uuid, uuid, text, text) to service_role;
grant select, delete on public.kandu_push_subscriptions                  to service_role;

-- Bed API'et genindlæse skemaet, så de nye funktioner kan kaldes med det samme.
notify pgrst, 'reload schema';
