-- RankVerify update 2: per-season K/D, player details (CMG, FACEIT, Pro Points, declarations),
-- Provisional decisions with a review date, and a public requirements page.
-- Run once in Supabase → SQL Editor, after schema.sql. Safe to run on a database
-- that already has checks in it.

begin;

-- Player details on each check, and staff confirmation of them.
alter table public.checks
  add column if not exists extras jsonb not null default '{}'::jsonb,
  add column if not exists extras_verified boolean not null default false,
  add column if not exists extras_verified_by uuid references auth.users on delete set null,
  add column if not exists extras_verified_at timestamptz,
  add column if not exists review_at date;

alter table public.checks drop constraint if exists checks_final_decision_check;
alter table public.checks add constraint checks_final_decision_check check (final_decision in ('Eligible', 'Ineligible', 'Provisional'));
alter table public.checks drop constraint if exists checks_extras_object;
alter table public.checks add constraint checks_extras_object check (jsonb_typeof(extras) = 'object');

-- Overall K/D per season. Editing it on a verified season re-stamps the verification.
alter table public.check_seasons add column if not exists kd numeric(5, 2) check (kd between 0 and 20);

create or replace function public.stamp_season() returns trigger
language plpgsql security definer set search_path = public as $$
declare lg text;
begin
  if tg_op = 'UPDATE' then new.check_id := old.check_id; end if;
  if not exists (select 1 from public.titles t where t.id = new.title_id and new.peak_rank = any (t.ranks)) then
    raise exception 'Rank % is not a % rank.', new.peak_rank, new.title_id;
  end if;
  lg := public.check_league(new.check_id);
  if new.verified and not public.is_staff(lg) then new.verified := coalesce(old.verified, false) and tg_op = 'UPDATE'
    and (new.label, new.peak_rank, new.wins, new.losses, new.kd, new.evidence_url, new.title_id)
        is not distinct from (old.label, old.peak_rank, old.wins, old.losses, old.kd, old.evidence_url, old.title_id);
  end if;
  if new.verified then
    if tg_op = 'INSERT' or not old.verified
       or (new.label, new.peak_rank, new.wins, new.losses, new.kd, new.evidence_url, new.title_id)
          is distinct from (old.label, old.peak_rank, old.wins, old.losses, old.kd, old.evidence_url, old.title_id) then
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

-- Keeps ids fixed, and stamps who verified the player details. Only staff can
-- verify; any change to the details by someone else clears the verification.
create or replace function public.prepare_check() returns trigger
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
  if pg_column_size(new.extras) > 6000 then raise exception 'Player details are too long.'; end if;
  if new.extras_verified then
    if tg_op = 'UPDATE' and old.extras_verified and new.extras is not distinct from old.extras then
      new.extras_verified_by := old.extras_verified_by;
      new.extras_verified_at := old.extras_verified_at;
    elsif public.is_staff(new.league_id) then
      new.extras_verified_by := public.actor();
      new.extras_verified_at := now();
    else
      new.extras_verified := false; new.extras_verified_by := null; new.extras_verified_at := null;
    end if;
  else
    new.extras_verified_by := null; new.extras_verified_at := null;
  end if;
  return new;
end $$;

-- Players save their division and details together.
create or replace function public.player_update(p_check uuid, p_group text, p_extras jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare clean jsonb;
begin
  if not public.player_can_edit(p_check) then raise exception 'This submission can no longer be changed.'; end if;
  if p_group not in ('A', 'B', 'C') then raise exception 'Pick a division.'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into clean
  from jsonb_each(case when jsonb_typeof(p_extras) = 'object' then p_extras else '{}'::jsonb end)
  where key in ('noHistory', 'cmgUrl', 'cmgLifetime', 'cmgTitle', 'faceitUrl', 'proTitle', 'proLifetime', 'otherAccounts', 'decl');
  perform set_config('rv.actor', auth.uid()::text, true);
  update public.checks set requested_group = p_group, extras = clean where id = p_check;
end $$;

drop function if exists public.my_checks();
create function public.my_checks() returns table (id uuid, league_id text, league_name text, title_id text, title_name text,
  requested_group text, status text, final_decision text, player_message text, review_at date, extras jsonb,
  created_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.league_id, l.name, c.title_id, t.name, c.requested_group, c.status,
    case when c.status = 'final' then c.final_decision end, c.player_message,
    case when c.status = 'final' then c.review_at end, c.extras, c.created_at, c.updated_at
  from public.checks c join public.players p on p.id = c.player_id join public.leagues l on l.id = c.league_id join public.titles t on t.id = c.title_id
  where p.user_id = auth.uid() and public.is_member(c.league_id)
  order by c.updated_at desc $$;

-- Status changes, now with a review date for Provisional decisions.
drop function if exists public.rv_transition(uuid, uuid, text[], text, jsonb, text, text, text);
create function public.rv_transition(p_check uuid, p_actor uuid, p_from text[], p_status text,
  p_assessment jsonb, p_decision text, p_note text, p_message text, p_review date default null) returns public.checks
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
    review_at = case when p_status = 'final' then p_review when p_status in ('draft', 'player_draft') then null else review_at end,
    player_message = coalesce(p_message, player_message)
  where id = p_check and status = any (p_from)
  returning * into c;
  if c.id is null then raise exception 'conflict: check is not in an allowed state' using errcode = 'P0001'; end if;
  return c;
end $$;

-- Anyone, signed in or not, can read each league's name, title and division settings
-- (requirements and announcement). Nothing private is kept in settings.
create or replace function public.public_leagues() returns table (id text, name text, current_title text, title_name text, settings jsonb)
language sql stable security definer set search_path = public as $$
  select l.id, l.name, l.current_title, t.name, l.settings
  from public.leagues l join public.titles t on t.id = l.current_title order by l.name $$;

-- Privileges for the new pieces.
grant insert (league_id, title_id, player_id, requested_group, notes, extras, extras_verified) on public.checks to authenticated;
grant update (requested_group, notes, extras, extras_verified) on public.checks to authenticated;
grant insert (check_id, position, title_id, label, peak_rank, wins, losses, kd, evidence_url, verified) on public.check_seasons to authenticated;
grant update (position, title_id, label, peak_rank, wins, losses, kd, evidence_url, verified) on public.check_seasons to authenticated;
grant execute on function public.stamp_season() to authenticated, service_role;
grant select on public.checks to service_role;
revoke all on function public.rv_transition(uuid, uuid, text[], text, jsonb, text, text, text, date) from public, anon, authenticated;
grant execute on function public.rv_transition(uuid, uuid, text[], text, jsonb, text, text, text, date) to service_role;
revoke all on function public.player_update(uuid, text, jsonb), public.my_checks() from public, anon;
grant execute on function public.player_update(uuid, text, jsonb), public.my_checks() to authenticated;
revoke all on function public.public_leagues() from public;
grant execute on function public.public_leagues() to anon, authenticated, service_role;
grant execute on function public.prepare_check() to authenticated, service_role;

commit;
