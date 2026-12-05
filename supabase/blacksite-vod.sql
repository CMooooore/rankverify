-- Blacksite: every player must add a VOD rank check (Twitch, YouTube or Medal link) for every season.
-- Run once in Supabase → SQL Editor. To turn it off later, set it to false (or untick it in Policy).
update public.leagues
set settings = coalesce(settings, '{}'::jsonb) || '{"vodRequired": true}'::jsonb
where id = 'blacksite';
