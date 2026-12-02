-- Add or update your leagues, then run in Supabase → SQL Editor.
-- Safe to run again whenever IDs change.
--
-- How to copy IDs in Discord: Settings → Advanced → turn on Developer Mode.
--   Server ID: long-press the server icon → Copy Server ID.
--   Role ID:   tap a member with the role → tap the role → Copy Role ID.
-- admin_role_ids:  can sign off, change policy, see the activity log.
-- staff_role_ids:  can review submissions and run checks.
-- player_role_ids: '{}' lets ANY member of the server sign in as a player,
--                  or list role IDs to limit it (e.g. a "Registered" role).
-- List several roles by separating them with commas inside the array.

-- Blacksite COD League (admin: League admin · staff: Jr staff)
insert into public.leagues (id, name, guild_id, admin_role_ids, staff_role_ids, player_role_ids, current_title) values
  ('blacksite', 'Blacksite COD League', '1491867658692333708',
     array['1504258579119476847'], array['1564483531315347557'], '{}', 'mw4')
on conflict (id) do update set name = excluded.name, guild_id = excluded.guild_id, admin_role_ids = excluded.admin_role_ids,
  staff_role_ids = excluded.staff_role_ids, player_role_ids = excluded.player_role_ids;

-- FOCUS League: not added yet. Send the IDs and this block gets filled in.
-- insert into public.leagues (id, name, guild_id, admin_role_ids, staff_role_ids, player_role_ids, current_title) values
--   ('focus', 'FOCUS League', 'FOCUS_SERVER_ID',
--      array['FOCUS_ADMIN_ROLE_ID'], array['FOCUS_STAFF_ROLE_ID'], '{}', 'mw4')
-- on conflict (id) do update set name = excluded.name, guild_id = excluded.guild_id, admin_role_ids = excluded.admin_role_ids,
--   staff_role_ids = excluded.staff_role_ids, player_role_ids = excluded.player_role_ids;

-- Optional: Discord log channel webhooks (keep these links private).
-- insert into public.league_secrets (league_id, webhook_url) values ('blacksite', 'PASTE_BLACKSITE_WEBHOOK_URL')
--   on conflict (league_id) do update set webhook_url = excluded.webhook_url;
