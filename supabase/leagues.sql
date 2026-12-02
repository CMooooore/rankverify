-- Add or update your leagues. Replace every PASTE_ value, then run in
-- Supabase → SQL Editor. Safe to run again whenever IDs change.
--
-- How to copy IDs in Discord: Settings → Advanced → turn on Developer Mode.
--   Server ID: long-press the server icon → Copy Server ID.
--   Role ID:   Server Settings → Roles → long-press a role → Copy Role ID.
-- admin_role_ids:  can sign off, change policy, see the activity log.
-- staff_role_ids:  can review submissions and run checks.
-- player_role_ids: leave as '{}' to let ANY member of the server sign in as a
--                  player, or list role IDs to limit it (e.g. a "Registered" role).
-- List several roles by separating them with commas inside the array.

insert into public.leagues (id, name, guild_id, admin_role_ids, staff_role_ids, player_role_ids, current_title) values
  ('focus', 'FOCUS League', 'PASTE_FOCUS_SERVER_ID',
     array['PASTE_FOCUS_ADMIN_ROLE_ID'], array['PASTE_FOCUS_STAFF_ROLE_ID'], '{}', 'mw4')
on conflict (id) do update set name = excluded.name, guild_id = excluded.guild_id, admin_role_ids = excluded.admin_role_ids,
  staff_role_ids = excluded.staff_role_ids, player_role_ids = excluded.player_role_ids;

insert into public.leagues (id, name, guild_id, admin_role_ids, staff_role_ids, player_role_ids, current_title) values
  ('blacksite', 'Blacksite COD League', 'PASTE_BLACKSITE_SERVER_ID',
     array['PASTE_BLACKSITE_ADMIN_ROLE_ID'], array['PASTE_BLACKSITE_STAFF_ROLE_ID'], '{}', 'mw4')
on conflict (id) do update set name = excluded.name, guild_id = excluded.guild_id, admin_role_ids = excluded.admin_role_ids,
  staff_role_ids = excluded.staff_role_ids, player_role_ids = excluded.player_role_ids;

-- Optional: Discord log channel for each league (Channel settings → Integrations
-- → Webhooks → New Webhook → Copy Webhook URL). Remove the -- to use a line pair.
-- insert into public.league_secrets (league_id, webhook_url) values ('focus', 'PASTE_FOCUS_WEBHOOK_URL')
--   on conflict (league_id) do update set webhook_url = excluded.webhook_url;
-- insert into public.league_secrets (league_id, webhook_url) values ('blacksite', 'PASTE_BLACKSITE_WEBHOOK_URL')
--   on conflict (league_id) do update set webhook_url = excluded.webhook_url;
