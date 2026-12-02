-- RankVerify league site: database, security rules and audit log.
-- Run once in Supabase → SQL Editor → New query → paste → Run.

begin;

-- Titles -------------------------------------------------------------------
-- Each Call of Duty title keeps its own rank list. Add new titles with titles.sql.
create table public.titles (
  id text primary key check (id ~ '^[a-z0-9]{2,12}$'),
  name text not null check (char_length(name) between 1 and 60),
  ranks text[] not null check (array_length(ranks, 1) >= 2 and ranks[1] = 'Unknown'),
  sort int not null default 0
);
insert into public.titles (id, name, ranks, sort) values
  ('bo7', 'Black Ops 7', array['Unknown','Bronze I','Bronze II','Bronze III','Silver I','Silver II','Silver III','Gold I','Gold II','Gold III',
    'Platinum I','Platinum II','Platinum III','Diamond I','Diamond II','Diamond III','Crimson I','Crimson II','Crimson III','Iridescent','Top 250'], 1),
  ('mw4', 'Modern Warfare 4', array['Unknown','Bronze I','Bronze II','Bronze III','Silver I','Silver II','Silver III','Gold I','Gold II','Gold III',
    'Platinum I','Platinum II','Platinum III','Diamond I','Diamond II','Diamond III','Crimson I','Crimson II','Crimson III','Iridescent','Top 250'], 2);

-- Leagues ------------------------------------------------------------------
create table public.leagues (
  id text primary key check (id ~ '^[a-z0-9-]{2,32}$'),
  name text not null check (char_length(name) between 1 and 60),
  guild_id text not null check (guild_id ~ '^[0-9]{5,25}$'),
  admin_role_ids text[] not null default '{}',
  staff_role_ids text[] not null default '{}',
  player_role_ids text[] not null default '{}',   -- empty: any server member can sign in as a player
  current_title text not null default 'mw4' references public.titles,
  settings jsonb not null default '{"capB":"Crimson III","capC":"Diamond III","minB":100,"minC":150,"minS":2,"threshold":65,"reviewOnly":[],"countTitles":[]}'::jsonb
    check (jsonb_typeof(settings) = 'object')
);

-- Webhook links stay server-side: no one can read this table from the site.
create table public.league_secrets (
  league_id text primary key references public.leagues on delete cascade,
  webhook_url text check (webhook_url is null or webhook_url ~ '^https://(discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)/api/webhooks/')
);

-- Who has access, refreshed from Discord roles at each sign-in.
create table public.league_members (
  league_id text not null references public.leagues on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  discord_id text not null,
  display_name text not null default '',
  access text not null check (access in ('admin', 'staff', 'player')),
  synced_at timestamptz not null default now(),
  primary key (league_id, user_id)
);

-- Players ------------------------------------------------------------------
-- One record per real player, kept across titles. Every Activision ID they
-- have used is listed in player_ids, so an ID change keeps the history together.
create function public.norm_id(t text) returns text language sql immutable as $$
  select lower(regexp_replace(btrim(coalesce(t, '')), '\s+', '', 'g')) $$;

create table public.players (
  id uuid primary key default gen_random_uuid(),
  activision_id text not null check (char_length(btrim(activision_id)) between 2 and 64),
  user_id uuid unique references auth.users on delete set null,
  discord_id text,
  created_at timestamptz not null default now()
);
create table public.player_ids (
  norm text primary key check (char_length(norm) between 2 and 64),
  activision_id text not null,
  player_id uuid not null references public.players on delete cascade,
  added_by uuid,
  added_at timestamptz not null default now()
);
create index player_ids_player on public.player_ids (player_id);

-- Checks -------------------------------------------------------------------
-- player_draft: player is filling it in · awaiting_staff: player sent it ·
-- draft: staff working on it · passed / needs_signoff: screened · final: admin decided
create table public.checks (
  id uuid primary key default gen_random_uuid(),
  league_id text not null references public.leagues on delete cascade,
  title_id text not null references public.titles,
  player_id uuid not null references public.players,
  player_tag text not null,
  source text not null default 'staff' check (source in ('staff', 'player')),
  requested_group text not null check (requested_group in ('A', 'B', 'C')),
  notes text not null default '' check (char_length(notes) <= 2000),
  status text not null default 'draft' check (status in ('player_draft', 'awaiting_staff', 'draft', 'passed', 'needs_signoff', 'final')),
  assessment jsonb,
  final_decision text check (final_decision in ('Eligible', 'Ineligible')),
  decision_note text check (char_length(decision_note) <= 500),
  player_message text check (char_length(player_message) <= 500),
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_by uuid references auth.users on delete set null,
  submitted_at timestamptz,
  decided_by uuid references auth.users on delete set null,
  decided_at timestamptz
);
create index checks_league_status on public.checks (league_id, status, updated_at desc);
create index checks_player on public.checks (player_id);

create table public.check_seasons (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null references public.checks on delete cascade,
  position int not null default 0,
  title_id text not null references public.titles,
  label text not null default '' check (char_length(label) <= 32),
  peak_rank text not null default 'Unknown' check (char_length(peak_rank) <= 40),
  wins int check (wins between 0 and 99999),
  losses int check (losses between 0 and 99999),
  evidence_url text check (evidence_url is null or (evidence_url ~ '^https://' and char_length(evidence_url) <= 500)),
  verified boolean not null default false,
  verified_by uuid references auth.users on delete set null,
  verified_at timestamptz
);
create index check_seasons_check on public.check_seasons (check_id, position);

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  league_id text,
  check_id uuid,
  action text not null,
  detail jsonb
);
create index audit_league on public.audit_log (league_id, at desc);
create index audit_check on public.audit_log (check_id, at);

-- Helpers ------------------------------------------------------------------
create function public.try_uuid(t text) returns uuid language plpgsql immutable as $$
begin return t::uuid; exception when others then return null; end $$;

create function public.my_access(p_league text) returns text
language sql stable security definer set search_path = public as $$
  select access from public.league_members
  where league_id = p_league and user_id = auth.uid() and synced_at > now() - interval '24 hours'
$$;
create function public.is_member(p_league text) returns boolean language sql stable as $$
  select public.my_access(p_league) is not null $$;
create function public.is_staff(p_league text) returns boolean language sql stable as $$
  select coalesce(public.my_access(p_league) in ('staff', 'admin'), false) $$;
create function public.is_admin(p_league text) returns boolean language sql stable as $$
  select coalesce(public.my_access(p_league) = 'admin', false) $$;

create function public.check_league(p_check uuid) returns text
language sql stable security definer set search_path = public as $$
  select league_id from public.checks where id = p_check $$;
create function public.can_view_check(p_check uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.checks c where c.id = p_check and public.is_staff(c.league_id)) $$;
create function public.can_edit_check(p_check uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.checks c where c.id = p_check and c.status in ('draft', 'awaiting_staff') and public.is_staff(c.league_id)) $$;
create function public.owns_check(p_check uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.checks c join public.players p on p.id = c.player_id
    where c.id = p_check and p.user_id = auth.uid() and public.is_member(c.league_id)) $$;
create function public.player_can_edit(p_check uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.checks c join public.players p on p.id = c.player_id
    where c.id = p_check and c.status = 'player_draft' and p.user_id = auth.uid() and public.is_member(c.league_id)) $$;
create function public.can_see_player(p_player uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.players p where p.id = p_player and p.user_id = auth.uid())
      or exists (select 1 from public.checks c where c.player_id = p_player and public.is_staff(c.league_id)) $$;

-- Whoever made the change: the user the server function acts for, or the signed-in user.
create function public.actor() returns uuid language sql stable as $$
  select coalesce(public.try_uuid(nullif(current_setting('rv.actor', true), '')), auth.uid()) $$;

create function public.log(p_league text, p_check uuid, p_action text, p_detail jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.audit_log (actor, league_id, check_id, action, detail) values (public.actor(), p_league, p_check, p_action, p_detail) $$;

-- Triggers -----------------------------------------------------------------
create function public.prepare_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    select activision_id into new.player_tag from public.players where id = new.player_id;
    if new.player_tag is null then raise exception 'Unknown player.'; end if;
  else
    new.updated_at := now();
    new.league_id := old.league_id; new.title_id := old.title_id;
    if coalesce(current_setting('rv.merging', true), '') <> '1' then new.player_id := old.player_id; end if;
  end if;
  return new;
end $$;
create trigger checks_prepare before insert or update on public.checks for each row execute function public.prepare_check();

-- Validates ranks against the season's title, and stamps who verified each season.
-- Only staff can mark a season verified; editing a verified season re-stamps it to the editor.
create function public.stamp_season() returns trigger
language plpgsql security definer set search_path = public as $$
declare lg text;
begin
  if tg_op = 'UPDATE' then new.check_id := old.check_id; end if;
  if not exists (select 1 from public.titles t where t.id = new.title_id and new.peak_rank = any (t.ranks)) then
    raise exception 'Rank % is not a % rank.', new.peak_rank, new.title_id;
  end if;
  lg := public.check_league(new.check_id);
  if new.verified and not public.is_staff(lg) then new.verified := coalesce(old.verified, false) and tg_op = 'UPDATE'
    and (new.label, new.peak_rank, new.wins, new.losses, new.evidence_url, new.title_id)
        is not distinct from (old.label, old.peak_rank, old.wins, old.losses, old.evidence_url, old.title_id);
  end if;
  if new.verified then
    if tg_op = 'INSERT' or not old.verified
       or (new.label, new.peak_rank, new.wins, new.losses, new.evidence_url, new.title_id)
          is distinct from (old.label, old.peak_rank, old.wins, old.losses, old.evidence_url, old.title_id) then
      new.verified_by := public.actor();
      new.verified_at := now();
    else
      new.verified_by := old.verified_by;
      new.verified_at := old.verified_at;
    end if;
  else
    new.verified_by := null;
    new.verified_at := null;
  end if;
  return new;
end $$;
create trigger seasons_stamp before insert or update on public.check_seasons for each row execute function public.stamp_season();

create function public.audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare n jsonb; o jsonb; lg text; cid uuid;
begin
  n := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  o := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  if tg_op = 'UPDATE' and (n - 'updated_at') = (o - 'updated_at') then return new; end if;
  if tg_table_name = 'checks' then
    lg := coalesce(n ->> 'league_id', o ->> 'league_id');
    cid := (coalesce(n ->> 'id', o ->> 'id'))::uuid;
  elsif tg_table_name = 'check_seasons' then
    cid := (coalesce(n ->> 'check_id', o ->> 'check_id'))::uuid;
    lg := public.check_league(cid);
  else
    lg := coalesce(n ->> 'id', o ->> 'id');
  end if;
  insert into public.audit_log (actor, league_id, check_id, action, detail)
  values (public.actor(), lg, cid, tg_table_name || '.' || lower(tg_op), jsonb_build_object('old', o, 'new', n));
  return coalesce(new, old);
end $$;
create trigger checks_audit after insert or update or delete on public.checks for each row execute function public.audit();
create trigger seasons_audit after insert or update or delete on public.check_seasons for each row execute function public.audit();
create trigger leagues_audit after update on public.leagues for each row execute function public.audit();

-- Player actions -----------------------------------------------------------
-- Link the signed-in Discord account to an Activision ID. A new ID is added to
-- the player's list; an ID already linked to someone else is refused.
create function public.player_register(p_activision text) returns public.players
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n text := public.norm_id(p_activision); mine public.players; other public.players;
  hit public.player_ids; did text; lg text; act text;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if char_length(n) < 2 or char_length(btrim(p_activision)) > 64 then raise exception 'Enter your full Activision ID.'; end if;
  select discord_id into did from public.league_members where user_id = me and synced_at > now() - interval '24 hours' limit 1;
  if did is null then raise exception 'Sign in through a league server first.'; end if;
  select * into mine from public.players where user_id = me;
  select * into hit from public.player_ids where norm = n;
  if mine.id is not null then
    if hit.player_id is not null and hit.player_id <> mine.id then
      raise exception 'That Activision ID is linked to another account. Contact league staff.';
    end if;
    if hit.player_id is null then
      insert into public.player_ids (norm, activision_id, player_id, added_by) values (n, btrim(p_activision), mine.id, me);
      act := 'player.id_added';
    else act := 'player.id_updated'; end if;
    update public.players set activision_id = btrim(p_activision), discord_id = did where id = mine.id returning * into mine;
  elsif hit.player_id is not null then
    select * into other from public.players where id = hit.player_id;
    if other.user_id is not null then raise exception 'That Activision ID is linked to another account. Contact league staff.'; end if;
    update public.players set user_id = me, discord_id = did where id = other.id returning * into mine;
    act := 'player.claimed';
  else
    insert into public.players (activision_id, user_id, discord_id) values (btrim(p_activision), me, did) returning * into mine;
    insert into public.player_ids (norm, activision_id, player_id, added_by) values (n, btrim(p_activision), mine.id, me);
    act := 'player.registered';
  end if;
  for lg in select league_id from public.league_members where user_id = me loop
    perform public.log(lg, null, act, jsonb_build_object('player_id', mine.id, 'activision_id', mine.activision_id, 'discord_id', did));
  end loop;
  return mine;
end $$;

create function public.my_player() returns table (id uuid, activision_id text, ids text[])
language sql stable security definer set search_path = public as $$
  select p.id, p.activision_id, array(select i.activision_id from public.player_ids i where i.player_id = p.id order by i.added_at)
  from public.players p where p.user_id = auth.uid() $$;

create function public.my_checks() returns table (id uuid, league_id text, league_name text, title_id text, title_name text,
  requested_group text, status text, final_decision text, player_message text, created_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.league_id, l.name, c.title_id, t.name, c.requested_group, c.status,
    case when c.status = 'final' then c.final_decision end, c.player_message, c.created_at, c.updated_at
  from public.checks c join public.players p on p.id = c.player_id join public.leagues l on l.id = c.league_id join public.titles t on t.id = c.title_id
  where p.user_id = auth.uid() and public.is_member(c.league_id)
  order by c.updated_at desc $$;

create function public.player_start_check(p_league text, p_group text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pl public.players; ttl text; cid uuid;
begin
  if not public.is_member(p_league) then raise exception 'Sign in again to refresh your league access.'; end if;
  if p_group not in ('A', 'B', 'C') then raise exception 'Pick a division.'; end if;
  select * into pl from public.players where user_id = me;
  if pl.id is null then raise exception 'Add your Activision ID first.'; end if;
  select current_title into ttl from public.leagues where id = p_league;
  if exists (select 1 from public.checks where player_id = pl.id and league_id = p_league and title_id = ttl and status <> 'final') then
    raise exception 'You already have an open submission for this title.';
  end if;
  perform set_config('rv.actor', me::text, true);
  insert into public.checks (league_id, title_id, player_id, player_tag, source, requested_group, status, created_by)
  values (p_league, ttl, pl.id, pl.activision_id, 'player', p_group, 'player_draft', me) returning id into cid;
  return cid;
end $$;

create function public.player_set_group(p_check uuid, p_group text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.player_can_edit(p_check) then raise exception 'This submission can no longer be changed.'; end if;
  if p_group not in ('A', 'B', 'C') then raise exception 'Pick a division.'; end if;
  perform set_config('rv.actor', auth.uid()::text, true);
  update public.checks set requested_group = p_group where id = p_check;
end $$;

create function public.player_delete_check(p_check uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.player_can_edit(p_check) then raise exception 'Only unsent submissions can be deleted.'; end if;
  perform set_config('rv.actor', auth.uid()::text, true);
  delete from public.checks where id = p_check;
end $$;

-- Staff & admin identity tools ---------------------------------------------
create function public.staff_player(p_league text, p_activision text) returns uuid
language plpgsql security definer set search_path = public as $$
declare n text := public.norm_id(p_activision); pid uuid;
begin
  if not public.is_staff(p_league) then raise exception 'Staff access needed.'; end if;
  if char_length(n) < 2 or char_length(btrim(p_activision)) > 64 then raise exception 'Enter the full Activision ID.'; end if;
  select player_id into pid from public.player_ids where norm = n;
  if pid is null then
    insert into public.players (activision_id) values (btrim(p_activision)) returning id into pid;
    insert into public.player_ids (norm, activision_id, player_id, added_by) values (n, btrim(p_activision), pid, auth.uid());
    perform public.log(p_league, null, 'player.created', jsonb_build_object('player_id', pid, 'activision_id', btrim(p_activision)));
  end if;
  return pid;
end $$;

-- How many checks this ID already has in the league (for duplicate warnings).
create function public.lookup_player(p_league text, p_activision text) returns table (player_id uuid, activision_id text, checks bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.activision_id, (select count(*) from public.checks c where c.player_id = p.id and c.league_id = p_league)
  from public.player_ids i join public.players p on p.id = i.player_id
  where public.is_staff(p_league) and i.norm = public.norm_id(p_activision) $$;

create function public.admin_add_alias(p_league text, p_player uuid, p_activision text) returns void
language plpgsql security definer set search_path = public as $$
declare n text := public.norm_id(p_activision); hit uuid;
begin
  if not public.is_admin(p_league) then raise exception 'Admin access needed.'; end if;
  if not exists (select 1 from public.checks where player_id = p_player and league_id = p_league) then raise exception 'Player not found in this league.'; end if;
  if char_length(n) < 2 then raise exception 'Enter the full Activision ID.'; end if;
  select player_id into hit from public.player_ids where norm = n;
  if hit = p_player then return; end if;
  if hit is not null then raise exception 'That ID belongs to another player record. Use Merge instead.'; end if;
  insert into public.player_ids (norm, activision_id, player_id, added_by) values (n, btrim(p_activision), p_player, auth.uid());
  update public.players set activision_id = btrim(p_activision) where id = p_player;
  perform public.log(p_league, null, 'player.alias_added', jsonb_build_object('player_id', p_player, 'activision_id', btrim(p_activision)));
end $$;

-- Combine two records for the same person. The caller must be admin in every league either record appears in.
create function public.admin_merge(p_league text, p_keep uuid, p_drop uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k public.players; d public.players; lg text;
begin
  if not public.is_admin(p_league) or p_keep = p_drop then raise exception 'Admin access needed.'; end if;
  select * into k from public.players where id = p_keep;
  select * into d from public.players where id = p_drop;
  if k.id is null or d.id is null then raise exception 'Player not found.'; end if;
  for lg in select distinct league_id from public.checks where player_id in (p_keep, p_drop) loop
    if not public.is_admin(lg) then raise exception 'One of these players has records in a league where you are not admin.'; end if;
  end loop;
  if k.user_id is not null and d.user_id is not null then raise exception 'Both records are linked to different Discord accounts.'; end if;
  perform set_config('rv.actor', auth.uid()::text, true);
  perform set_config('rv.merging', '1', true);
  update public.player_ids set player_id = p_keep where player_id = p_drop;
  update public.checks set player_id = p_keep where player_id = p_drop;
  if k.user_id is null and d.user_id is not null then
    update public.players set user_id = null where id = p_drop;
    update public.players set user_id = d.user_id, discord_id = d.discord_id where id = p_keep;
  end if;
  delete from public.players where id = p_drop;
  for lg in select distinct league_id from public.checks where player_id = p_keep loop
    perform public.log(lg, null, 'player.merged', jsonb_build_object('kept', p_keep, 'removed', p_drop, 'kept_id', k.activision_id, 'removed_id', d.activision_id));
  end loop;
end $$;

-- Status changes happen only through the server function, which runs the
-- official screening and checks the caller's Discord role first.
create function public.rv_transition(p_check uuid, p_actor uuid, p_from text[], p_status text,
  p_assessment jsonb, p_decision text, p_note text, p_message text) returns public.checks
language plpgsql security definer set search_path = public as $$
declare c public.checks;
begin
  perform set_config('rv.actor', p_actor::text, true);
  update public.checks set
    status = p_status,
    assessment = case when p_status in ('passed', 'needs_signoff') then p_assessment else assessment end,
    submitted_by = case when p_status in ('passed', 'needs_signoff') then p_actor else submitted_by end,
    submitted_at = case when p_status in ('passed', 'needs_signoff') then now() else submitted_at end,
    final_decision = case when p_status = 'final' then p_decision when p_status in ('draft', 'player_draft') then null else final_decision end,
    decision_note = case when p_status in ('final', 'draft') then p_note else decision_note end,
    decided_by = case when p_status = 'final' then p_actor when p_status in ('draft', 'player_draft') then null else decided_by end,
    decided_at = case when p_status = 'final' then now() when p_status in ('draft', 'player_draft') then null else decided_at end,
    player_message = coalesce(p_message, player_message)
  where id = p_check and status = any (p_from)
  returning * into c;
  if c.id is null then raise exception 'conflict: check is not in an allowed state' using errcode = 'P0001'; end if;
  return c;
end $$;

-- Privileges ---------------------------------------------------------------
-- Works whether or not "Grant API access to new tables automatically" was ticked.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to authenticated, service_role;
revoke all on public.titles, public.leagues, public.league_secrets, public.league_members, public.players, public.player_ids,
  public.checks, public.check_seasons, public.audit_log from anon, authenticated;
revoke all on function public.rv_transition(uuid, uuid, text[], text, jsonb, text, text, text) from public, anon, authenticated;
grant execute on function public.rv_transition(uuid, uuid, text[], text, jsonb, text, text, text) to service_role;
revoke all on function public.log(text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.player_register(text), public.my_player(), public.my_checks(), public.player_start_check(text, text),
  public.player_set_group(uuid, text), public.player_delete_check(uuid), public.staff_player(text, text),
  public.lookup_player(text, text), public.admin_add_alias(text, uuid, text), public.admin_merge(text, uuid, uuid) from public, anon;
grant execute on function public.player_register(text), public.my_player(), public.my_checks(), public.player_start_check(text, text),
  public.player_set_group(uuid, text), public.player_delete_check(uuid), public.staff_player(text, text),
  public.lookup_player(text, text), public.admin_add_alias(text, uuid, text), public.admin_merge(text, uuid, uuid) to authenticated;

grant select on public.titles to authenticated;
grant select on public.leagues to authenticated;
grant update (settings, current_title) on public.leagues to authenticated;
grant select on public.league_members to authenticated;
grant select on public.players, public.player_ids to authenticated;
grant select, delete on public.checks to authenticated;
grant insert (league_id, title_id, player_id, requested_group, notes) on public.checks to authenticated;
grant update (requested_group, notes) on public.checks to authenticated;
grant select, delete on public.check_seasons to authenticated;
grant insert (check_id, position, title_id, label, peak_rank, wins, losses, evidence_url, verified) on public.check_seasons to authenticated;
grant update (position, title_id, label, peak_rank, wins, losses, evidence_url, verified) on public.check_seasons to authenticated;
grant select on public.audit_log to authenticated;

-- Row-level security -------------------------------------------------------
alter table public.titles enable row level security;
alter table public.leagues enable row level security;
alter table public.league_secrets enable row level security;
alter table public.league_members enable row level security;
alter table public.players enable row level security;
alter table public.player_ids enable row level security;
alter table public.checks enable row level security;
alter table public.check_seasons enable row level security;
alter table public.audit_log enable row level security;

create policy titles_read on public.titles for select to authenticated using (true);
create policy leagues_read on public.leagues for select to authenticated using (public.is_member(id));
create policy leagues_admin_update on public.leagues for update to authenticated
  using (public.is_admin(id)) with check (public.is_admin(id));

create policy members_read on public.league_members for select to authenticated
  using (public.is_staff(league_id) or user_id = auth.uid());

create policy players_read on public.players for select to authenticated using (public.can_see_player(id));
create policy player_ids_read on public.player_ids for select to authenticated using (public.can_see_player(player_id));

create policy checks_read on public.checks for select to authenticated using (public.is_staff(league_id));
create policy checks_insert on public.checks for insert to authenticated
  with check (public.is_staff(league_id) and created_by = auth.uid() and status = 'draft' and source = 'staff'
    and title_id = (select l.current_title from public.leagues l where l.id = league_id));
create policy checks_update on public.checks for update to authenticated
  using (public.is_staff(league_id) and status in ('draft', 'awaiting_staff'))
  with check (public.is_staff(league_id) and status in ('draft', 'awaiting_staff'));
create policy checks_delete on public.checks for delete to authenticated
  using (status = 'draft' and source = 'staff' and (created_by = auth.uid() or public.is_admin(league_id)));

create policy seasons_read on public.check_seasons for select to authenticated
  using (public.can_view_check(check_id) or public.owns_check(check_id));
create policy seasons_insert on public.check_seasons for insert to authenticated
  with check (public.can_edit_check(check_id) or public.player_can_edit(check_id));
create policy seasons_update on public.check_seasons for update to authenticated
  using (public.can_edit_check(check_id) or public.player_can_edit(check_id))
  with check (public.can_edit_check(check_id) or public.player_can_edit(check_id));
create policy seasons_delete on public.check_seasons for delete to authenticated
  using (public.can_edit_check(check_id) or public.player_can_edit(check_id));

create policy audit_read on public.audit_log for select to authenticated using (public.is_admin(league_id));

-- Evidence uploads (screenshots, phone video) --------------------------------
-- Files live at evidence/<league>/<check id>/<file>. Staff of that league can
-- view them and change them while staff are working on the check (admins any
-- time). Players can view their own and add files until they send it to staff.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 52428800,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic', 'video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do nothing;

create function public.evidence_ok(p_name text, p_edit boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.checks c
    where c.id = public.try_uuid(split_part(p_name, '/', 2))
      and c.league_id = split_part(p_name, '/', 1)
      and (
        (public.is_staff(c.league_id) and (not p_edit or c.status in ('draft', 'awaiting_staff') or public.is_admin(c.league_id)))
        or (public.owns_check(c.id) and (not p_edit or c.status = 'player_draft'))))
$$;

create policy evidence_read on storage.objects for select to authenticated
  using (bucket_id = 'evidence' and public.evidence_ok(name, false));
create policy evidence_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'evidence' and public.evidence_ok(name, true));
create policy evidence_delete on storage.objects for delete to authenticated
  using (bucket_id = 'evidence' and public.evidence_ok(name, true));

commit;
