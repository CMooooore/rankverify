-- Screenshot reading: BO7 Season 2 and Season 3 need a Combat Record screenshot that the
-- site reads before a player can send. Players can't type W/L or K/D for these seasons; they
-- come from the screenshot, and the screenshot must have the matching season tab selected.
-- Run once in Supabase → SQL Editor. To change the seasons later, edit the list and run it again.
-- No new tables: the reading is stored in the screenshot's file name, and the server checks it on send.
update public.leagues
set settings = settings || '{"scanSeasons": ["BO7 S2", "BO7 S3"]}'::jsonb
where id in ('focus', 'blacksite');

select id, settings -> 'scanSeasons' as scan_seasons from public.leagues;
