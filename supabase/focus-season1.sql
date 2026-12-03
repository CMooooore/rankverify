-- FOCUS League Season 1: division names, restrictions and announcement.
-- Run in Supabase → SQL Editor AFTER the FOCUS league has been added in leagues.sql
-- and after update-2.sql. Admins can edit all of this later on the Policy tab.

update public.leagues
set current_title = 'mw4',
    settings = $settings${
  "names": {
    "A": "Open",
    "B": "Uppers",
    "C": "Lowers"
  },
  "capB": "Crimson III",
  "capC": "Diamond III",
  "minB": 1,
  "minC": 1,
  "minS": 2,
  "minCombinedB": 150,
  "minCombinedC": 150,
  "threshold": 65,
  "reviewOnly": [],
  "countTitles": [
    "mw4",
    "bo7"
  ],
  "countSeasons": [
    "BO7 S2",
    "BO7 S3"
  ],
  "declarations": [
    {
      "key": "ccl",
      "label": "Active or former CCL or U18 player"
    },
    {
      "key": "lan",
      "label": "Has played in a LAN event"
    }
  ],
  "rules": {
    "A": {
      "cmgRequired": true,
      "faceitRequired": true,
      "cmgLifetimeMax": 3000,
      "notes": [
        "Maximum of 800 combined Pro Points per team on the current title (checked when rosters lock)"
      ]
    },
    "B": {
      "cmgRequired": true,
      "cmgTitleMax": 200,
      "proTitleMax": 0,
      "notes": [
        "Ranked Play weapon camos must verify your peak rank in both Season 2 and Season 3"
      ]
    },
    "C": {
      "cmgRequired": true,
      "cmgLifetimeMax": 50,
      "proLifetimeMax": 0,
      "declarations": [
        "ccl",
        "lan"
      ],
      "notes": [
        "Ranked Play weapon camos must verify your peak rank in both Season 2 and Season 3"
      ]
    }
  },
  "announcement": "# FOCUS LEAGUE | SEASON 1\n\nWe’re excited to officially announce the division buy-ins, prize pools, league format and registration timeline for **FOCUS League Season 1!** Our goal is to provide a competitive, structured environment for teams across all skill levels.\n\n---\n\n## 💰 Division buy-ins & prize pools\n- **Open Division:** $60 per team · Prize pool **$670**\n- **Uppers Division:** $45 per team · Prize pool **$490**\n- **Lowers Division:** $35 per team · Prize pool **$370**\n\n*Prize pools are based on a full 12-team division. $50 per division is held for playoff Grand Finals casting. This league is nonprofit, built by players, for players.*\n\nEach division is capped at **12 teams**. Team spots are secured once registration and payment are complete.\n\n---\n\n## Season 1 format\n- Maximum of 12 teams per division\n- 12-team round robin regular season\n- 5 weeks with 2 matches per week, plus Christmas week with 1 match\n- Each team plays **11 regular-season matches**\n- **Double-elimination playoffs** over a two-day weekend\n- **Playoffs:** January 30th & 31st, 8:00 PM EST\n\n---\n\n## 📅 Registration & important dates\n- Partnered organizations: invitations go out first; invited teams have until **November 28th** to register\n- After that, registration opens to the public for any remaining spots\n- **Rank checks are due by end of day December 5th**\n- **Season 1 starts December 7th**\n- Questions about partnered orgs? Open a ticket in our Discord\n\nAll rank restrictions for Uppers and Lowers are based on **Black Ops 7 Ranked Play** ranks (Seasons 2 and 3). See each division's full requirements below.\n\n#StayFOCUSED"
}$settings$::jsonb
where id = 'focus';

select id, name, settings->'names' as divisions from public.leagues where id = 'focus';
