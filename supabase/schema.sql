-- Tampa Tour golf: database setup for Supabase.
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.
-- Safe to run more than once.

-- ---------- tables ----------
create table if not exists public.site_data (
  id int primary key default 1 check (id = 1),
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade
);

create table if not exists public.banned (
  name text primary key,
  hcp numeric,
  pts numeric default 0,
  reason text default '',
  banned_on date default current_date
);

create table if not exists public.settings (
  key text primary key,
  value text
);

create table if not exists public.signups (
  id bigserial primary key,
  event_id text not null,
  group_idx int not null,
  slot_idx int not null check (slot_idx between 0 and 3),
  name text not null,
  created_at timestamptz not null default now(),
  unique (event_id, group_idx, slot_idx),
  unique (event_id, name)
);

-- Private "leave this spot" keys for players. Nobody can read this table directly.
create table if not exists public.signup_tokens (
  token uuid primary key default gen_random_uuid(),
  signup_id bigint not null references public.signups on delete cascade
);

-- ---------- security ----------
alter table public.site_data enable row level security;
alter table public.admins enable row level security;
alter table public.banned enable row level security;
alter table public.settings enable row level security;
alter table public.signups enable row level security;
alter table public.signup_tokens enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;

drop policy if exists "site_data read" on public.site_data;
create policy "site_data read" on public.site_data for select using (true);
drop policy if exists "site_data admin write" on public.site_data;
create policy "site_data admin write" on public.site_data for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admins self" on public.admins;
create policy "admins self" on public.admins for select to authenticated using (user_id = auth.uid());

drop policy if exists "banned admin" on public.banned;
create policy "banned admin" on public.banned for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "settings admin" on public.settings;
create policy "settings admin" on public.settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "signups read" on public.signups;
create policy "signups read" on public.signups for select using (true);
drop policy if exists "signups admin insert" on public.signups;
create policy "signups admin insert" on public.signups for insert to authenticated with check (public.is_admin());
drop policy if exists "signups admin delete" on public.signups;
create policy "signups admin delete" on public.signups for delete to authenticated using (public.is_admin());

-- ---------- player actions ----------
-- A player picks a spot: checks the group code, that they're in this event's field, not banned, and that the spot is free.
create or replace function public.claim_spot(p_code text, p_event text, p_group int, p_slot int, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare d jsonb; v_code text; v_name text; v_id bigint; v_token uuid; v_list jsonb;
begin
  select value into v_code from settings where key = 'group_code';
  if coalesce(v_code, '') <> '' and lower(trim(coalesce(p_code, ''))) <> lower(trim(v_code)) then
    raise exception 'wrong_code';
  end if;
  select data into d from site_data where id = 1;
  if d is null or p_event is distinct from d->'event'->>'date' then raise exception 'wrong_event'; end if;
  if p_group < 0 or p_group >= jsonb_array_length(d->'event'->'groups') or p_slot < 0 or p_slot > 3 then
    raise exception 'bad_slot';
  end if;
  v_list := case when jsonb_array_length(coalesce(d->'event'->'inList', '[]'::jsonb)) > 0
                 then d->'event'->'inList'
                 else (select coalesce(jsonb_agg(r->0), '[]'::jsonb) from jsonb_array_elements(d->'roster') r) end;
  select x into v_name from jsonb_array_elements_text(v_list) x where lower(x) = lower(trim(p_name)) limit 1;
  if v_name is null or exists (select 1 from banned where lower(name) = lower(v_name)) then
    raise exception 'not_in_field';
  end if;
  begin
    insert into signups (event_id, group_idx, slot_idx, name) values (p_event, p_group, p_slot, v_name) returning id into v_id;
  exception when unique_violation then
    if exists (select 1 from signups where event_id = p_event and name = v_name) then raise exception 'already_in';
    else raise exception 'taken'; end if;
  end;
  insert into signup_tokens (signup_id) values (v_id) returning token into v_token;
  return v_token;
end $$;

-- A player leaves their spot, using the private key their phone saved when they picked it.
create or replace function public.drop_spot(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  select signup_id into v_id from signup_tokens where token = p_token;
  if v_id is null then return false; end if;
  delete from signups where id = v_id;
  return true;
end $$;

-- The very first person to log in becomes the admin. After that, nobody else can claim it.
create or replace function public.claim_first_admin()
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if exists (select 1 from admins) then return public.is_admin(); end if;
  insert into admins (user_id) values (auth.uid());
  return true;
end $$;

revoke all on function public.claim_spot(text, text, int, int, text) from public;
revoke all on function public.drop_spot(uuid) from public;
revoke all on function public.claim_first_admin() from public;
grant execute on function public.claim_spot(text, text, int, int, text) to anon, authenticated;
grant execute on function public.drop_spot(uuid) to anon, authenticated;
grant execute on function public.claim_first_admin() to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- Table access for the website (row-level security above still decides what each person can do).
grant usage on schema public to anon, authenticated;
grant select on public.site_data, public.signups to anon, authenticated;
grant update on public.site_data to authenticated;
grant select on public.admins to authenticated;
grant select, insert, update, delete on public.banned, public.settings to authenticated;
grant insert, delete on public.signups to authenticated;
grant usage on sequence public.signups_id_seq to authenticated;

-- ---------- live updates ----------
do $$ begin
  begin alter publication supabase_realtime add table public.signups; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.site_data; exception when duplicate_object then null; end;
end $$;

-- ---------- live scoring ----------
-- One row per player per hole for an event. Anyone can read; players write through post_score with the group code.
create table if not exists public.scores (
  event_id text not null,
  name text not null,
  hole int not null check (hole between 1 and 18),
  strokes int not null check (strokes between 1 and 20),
  updated_at timestamptz not null default now(),
  primary key (event_id, name, hole)
);
alter table public.scores enable row level security;
drop policy if exists "scores read" on public.scores;
create policy "scores read" on public.scores for select using (true);
drop policy if exists "scores admin delete" on public.scores;
create policy "scores admin delete" on public.scores for delete to authenticated using (public.is_admin());

-- A scorer saves one hole for one player. p_strokes null clears that hole.
create or replace function public.post_score(p_code text, p_event text, p_name text, p_hole int, p_strokes int)
returns boolean language plpgsql security definer set search_path = public as $$
declare d jsonb; v_code text; v_name text; v_list jsonb;
begin
  if not public.is_admin() then
    select value into v_code from settings where key = 'group_code';
    if coalesce(v_code, '') <> '' and lower(trim(coalesce(p_code, ''))) <> lower(trim(v_code)) then
      raise exception 'wrong_code';
    end if;
  end if;
  select data into d from site_data where id = 1;
  if d is null or p_event is distinct from d->'event'->>'date' then raise exception 'wrong_event'; end if;
  if p_hole is null or p_hole < 1 or p_hole > 18 then raise exception 'bad_hole'; end if;
  if p_strokes is not null and (p_strokes < 1 or p_strokes > 20) then raise exception 'bad_score'; end if;
  v_list := case when jsonb_array_length(coalesce(d->'event'->'inList', '[]'::jsonb)) > 0
                 then d->'event'->'inList'
                 else (select coalesce(jsonb_agg(r->0), '[]'::jsonb) from jsonb_array_elements(d->'roster') r) end;
  select x into v_name from jsonb_array_elements_text(v_list) x where lower(x) = lower(trim(p_name)) limit 1;
  if v_name is null or exists (select 1 from banned where lower(name) = lower(v_name)) then
    raise exception 'not_in_field';
  end if;
  if p_strokes is null then
    delete from scores where event_id = p_event and name = v_name and hole = p_hole;
  else
    insert into scores (event_id, name, hole, strokes) values (p_event, v_name, p_hole, p_strokes)
    on conflict (event_id, name, hole) do update set strokes = excluded.strokes, updated_at = now();
  end if;
  return true;
end $$;

revoke all on function public.post_score(text, text, text, int, int) from public;
grant execute on function public.post_score(text, text, text, int, int) to anon, authenticated;
grant select on public.scores to anon, authenticated;
grant delete on public.scores to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.scores; exception when duplicate_object then null; end;
end $$;

-- tees for live scoring: the tees each score was played from, used for course handicaps
alter table public.scores add column if not exists tee text;
-- post_score(p_code, p_event, p_name, p_hole, p_strokes, p_tee): same checks as above, and saves the tees.
-- (Applied to the live database as the "scores_tee" migration.)
