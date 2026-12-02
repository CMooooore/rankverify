-- When a new Call of Duty title launches:
-- 1. Edit the id, name and rank list below (keep 'Unknown' first, lowest rank to highest), then run it.
-- 2. In the website, each league admin opens Policy → Current title and switches to it.
-- New checks then start fresh on the new title; every past check stays on the player's profile.

insert into public.titles (id, name, ranks, sort) values
  ('newid', 'New Title Name', array['Unknown','Bronze I','Bronze II','Bronze III','Silver I','Silver II','Silver III',
    'Gold I','Gold II','Gold III','Platinum I','Platinum II','Platinum III','Diamond I','Diamond II','Diamond III',
    'Crimson I','Crimson II','Crimson III','Iridescent','Top 250'], 3)
on conflict (id) do update set name = excluded.name, ranks = excluded.ranks, sort = excluded.sort;
