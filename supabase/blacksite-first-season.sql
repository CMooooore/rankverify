-- Blacksite, first MW4 season: count BO7 seasons as evidence, keep BO7 S4 review-only.
-- Run once in Supabase → SQL Editor after leagues.sql. Admins can change this later in Policy.
update public.leagues
set settings = settings || '{"countTitles": ["mw4", "bo7"], "reviewOnly": ["BO7 S4"]}'::jsonb
where id = 'blacksite';

select id, current_title, settings from public.leagues where id = 'blacksite';
