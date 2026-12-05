// RankVerify screening rules. Shared by the website (live preview and the
// public requirements page) and the server function (the official result
// saved on submit). Edit here, then run `node tools/build-function.mjs`.

export const RANKS = ['Unknown', ...['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Crimson'].flatMap(r => ['I', 'II', 'III'].map(t => r + ' ' + t)), 'Iridescent', 'Top 250'];

// Divisions are stored as A (top, no rank cap), B and C (lowest); names are per league.
// countTitles: titles whose seasons count. Empty = only the check's own title.
// countSeasons: if set, ONLY these seasons count (e.g. "BO7 S2"); others are history.
// reviewOnly: seasons shown and flagged but never counted.
// rules[A|B|C]: cmgRequired, faceitRequired, cmgLifetimeMax, cmgTitleMax, proTitleMax,
//   proLifetimeMax (numbers; 0 = none allowed), declarations: [keys], notes: [text].
// declarations: [{ key, label }] yes/no questions every player answers.
// scanSeasons: seasons (e.g. "BO7 S2") that need a Combat Record screenshot the site has read;
//   players can't type W/L or K/D for these, and can't send until each one is read.
export const DEFAULT_SETTINGS = {
  names: { A: 'Group A', B: 'Group B', C: 'Group C' },
  capB: 'Crimson III', capC: 'Diamond III', minB: 100, minC: 150, minS: 2, minCombinedB: 0, minCombinedC: 0, threshold: 65, kdReview: 0,
  reviewOnly: [], countTitles: [], countSeasons: [], scanSeasons: [], vodRequired: false, rules: { A: {}, B: {}, C: {} }, declarations: [], announcement: '',
};
export const DETAIL_KEYS = ['noHistory', 'cmgUrl', 'cmgLifetime', 'cmgTitle', 'faceitUrl', 'proTitle', 'proLifetime', 'otherAccounts', 'decl'];

export const withDefaults = settings => {
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  s.names = { ...DEFAULT_SETTINGS.names, ...(settings?.names || {}) };
  s.rules = { A: {}, B: {}, C: {}, ...(settings?.rules || {}) };
  return s;
};
export const divName = (settings, g) => withDefaults(settings).names[g] || 'Group ' + g;

export function seasonKey(v) {
  return String(v ?? '').trim().toLowerCase().replace(/season\s*/g, 's').replace(/[^a-z0-9]/g, '');
}
export const fullKey = (title, label) => seasonKey(`${title || ''} ${label || ''}`);

// 'Count' | 'Review only' | 'History only'
export function seasonPolicy(season, settings, checkTitle) {
  const s = withDefaults(settings);
  const t = season.title || checkTitle;
  const key = fullKey(t, season.label);
  if (season.label && (s.reviewOnly || []).map(seasonKey).includes(key)) return 'Review only';
  if (Array.isArray(s.countSeasons) && s.countSeasons.length) return season.label && s.countSeasons.map(seasonKey).includes(key) ? 'Count' : 'History only';
  // A check always counts its own title; extra titles only apply alongside it.
  const counts = Array.isArray(s.countTitles) && s.countTitles.includes(checkTitle) ? s.countTitles : [checkTitle];
  return counts.includes(t) ? 'Count' : 'History only';
}

const isCount = x => Number.isInteger(x) && x >= 0;
const num = v => (v === '' || v == null) ? NaN : Number(v);
const money = n => '$' + Number(n).toLocaleString('en-US');

// VOD rank checks: a public or unlisted video on Twitch, YouTube or Medal.
export const VOD_HOSTS = 'Twitch, YouTube or Medal';
export const isVodUrl = u => /^https:\/\/([a-z0-9-]+\.)*(twitch\.tv|youtube\.com|youtu\.be|medal\.tv)\/\S+$/i.test(String(u ?? '').trim());

// What a season still needs before it can count: a name, a peak rank, W/L and proof.
// ranks: pass the title's rank list to also check the rank belongs to that title.
// settings: pass the league's settings so a required VOD link is checked too (x.vodUrl).
export function seasonGaps(x, ranks, settings) {
  const gaps = [];
  if (!String(x.label ?? '').trim()) gaps.push('season name');
  if (!x.rank || x.rank === 'Unknown' || (ranks && !ranks.includes(x.rank))) gaps.push('peak rank');
  if (!isCount(x.w) || !isCount(x.l)) gaps.push('W/L');
  if (!x.proof) gaps.push('a screenshot');
  if (settings && withDefaults(settings).vodRequired && !isVodUrl(x.vodUrl)) gaps.push(`a VOD link (${VOD_HOSTS})`);
  return gaps;
}

// ---------- screenshot scans ----------
// A screenshot the site has read is saved as <time>--season-<id>--scan-s<NN>-<W>-<L>-<E>-<D>-<wl×100|x>-<kd×100|x>--<name>.
const zeroless = k => k.replace(/s0+(\d)/g, 's$1');
export const needsScan = (settings, title, label) => !!label && (withDefaults(settings).scanSeasons || []).map(x => zeroless(seasonKey(x))).includes(zeroless(fullKey(title, label)));
export const seasonNumber = label => { const m = String(label ?? '').match(/(\d+)\s*$/); return m ? Number(m[1]) : null; };
export const scanKd = x => x.deaths > 0 ? Math.round(x.elims / x.deaths * 100) / 100 : null;
export const scanTag = x => `scan-s${String(x.season).padStart(2, '0')}-${x.wins}-${x.losses}-${x.elims}-${x.deaths}-${x.wl != null ? Math.round(x.wl * 100) : 'x'}-${x.kd != null ? Math.round(x.kd * 100) : 'x'}`;
export function scanOfFile(name) {
  const m = String(name).match(/--season-([0-9a-f-]{36})--scan-s(\d{1,2})-(\d+)-(\d+)-(\d+)-(\d+)-(\d+|x)-(\d+|x)--/i);
  if (!m) return null;
  const r = v => v === 'x' ? null : Number(v) / 100;
  return { seasonId: m[1], season: Number(m[2]), wins: Number(m[3]), losses: Number(m[4]), elims: Number(m[5]), deaths: Number(m[6]), wl: r(m[7]), kd: r(m[8]), file: name };
}
// The newest read screenshot for a season row that shows the right season tab.
export function scanFor(row, files) {
  const want = seasonNumber(row.label);
  return (files || []).filter(n => !row.id || String(n).includes(`--season-${row.id}--`)).sort().reverse().map(scanOfFile).find(x => x && x.seasonId === row.id && x.season === want) || null;
}
// A phone photo or video of the screen the site couldn't read: accepted as proof, but staff check W/L and K/D by hand.
// Saved as <time>--season-<id>--photo--<name>.
export const photoFor = (row, files) => !!row.id && (files || []).some(n => String(n).includes(`--season-${row.id}--photo--`));
export function photoManual(rows, files, settings, checkTitle) {
  return (rows || []).filter(r => needsScan(settings, r.title_id || checkTitle, r.label) && !scanFor(r, files) && photoFor(r, files))
    .map(r => `${String(r.label).trim()}: phone photo or video, not read by the site. Staff will check W/L and K/D against it by hand.`);
}
// What stops a submission being sent: every scan season listed, each with a screenshot the site has read
// for that season and W/L and K/D exactly as read, or else a phone photo/video staff check by hand. Links don't count here. rows: { id, title_id, label, wins, losses, kd }.
export function scanGaps(rows, files, settings, checkTitle, extras) {
  const s = withDefaults(settings), out = [];
  for (const need of s.scanSeasons || []) {
    const row = (rows || []).find(r => zeroless(fullKey(r.title_id || checkTitle, r.label)) === zeroless(seasonKey(need)));
    if (!row) { if (!extras?.noHistory) out.push(`${need}: add this season and attach your Combat Record screenshot with Season ${String(seasonNumber(need)).padStart(2, '0')} selected.`); continue; }
    const scan = scanFor(row, files), name = String(row.label).trim();
    if (!scan) { if (!photoFor(row, files)) out.push(`${name}: attach a Combat Record screenshot or video with Season ${String(seasonNumber(row.label)).padStart(2, '0')} selected. The site has to read it before you can send.`); continue; }
    if (row.wins !== scan.wins || row.losses !== scan.losses || (row.kd == null ? null : Number(row.kd)) !== scanKd(scan)) out.push(`${name}: wins, losses and K/D must match your screenshot (${scan.wins}–${scan.losses}, K/D ${scanKd(scan)}).`);
  }
  return out;
}

export const SEND_BACK = [
  { key: 'vod-missing', season: true, text: 'Add a VOD link for this season (Twitch, YouTube or Medal) showing your rank and record.' },
  { key: 'vod-private', season: true, text: 'Your VOD link is private, deleted or won’t play. Make it public or unlisted.' },
  { key: 'vod-cut', season: true, text: 'Your VOD is cut or edited. Record it in one continuous take.' },
  { key: 'vod-no-id', season: true, text: 'Your VOD doesn’t show your Activision ID on your profile. Start the video on your profile.' },
  { key: 'vod-wrong-season', season: true, text: 'Your VOD doesn’t show this season’s rank and Combat Record. Open this season in the video.' },
  { key: 'proof-missing', season: true, text: 'Add a screenshot for this season showing your rank and record.' },
  { key: 'proof-no-id', season: true, text: 'Your proof doesn’t show your Activision ID. Use one where your ID is visible.' },
  { key: 'proof-wrong-season', season: true, text: 'Your proof is from a different season. Attach proof for this season.' },
  { key: 'proof-unclear', season: true, text: 'Your screenshot is blurry, cropped or won’t open. Upload a clear, full-screen screenshot.' },
  { key: 'proof-no-peak', season: true, text: 'Your proof doesn’t show your peak rank. Add one that does.' },
  { key: 'proof-no-record', season: true, text: 'Your proof doesn’t show your wins and losses. Add one that does.' },
  { key: 'rank-mismatch', season: true, text: 'The peak rank you entered doesn’t match your proof. Enter the rank shown.' },
  { key: 'wl-mismatch', season: true, text: 'The wins/losses you entered don’t match your proof. Enter the W/L shown.' },
  { key: 'kd-mismatch', season: true, text: 'The K/D you entered doesn’t match your proof. Enter the K/D shown.' },
  { key: 'name-mismatch', season: true, text: 'The season name doesn’t match your proof. Use the season shown (e.g. S2).' },
  { key: 'duplicate', season: true, text: 'This season is listed twice. Remove the duplicate row.' },
  { key: 'not-ranked', season: true, text: 'This isn’t ranked play. Only list ranked seasons.' },
  { key: 'missing-seasons', text: 'List every ranked season the league counts (see Requirements).' },
  { key: 'id-mismatch', text: 'The Activision ID on your proof doesn’t match your profile. Use proof from this account or update your ID.' },
  { key: 'cmg-missing', text: 'Add your CMG profile link under Player details.' },
  { key: 'faceit-missing', text: 'Add your FACEIT profile link under Player details.' },
  { key: 'earnings-mismatch', text: 'Your CMG earnings or Pro Points don’t match your profiles. Update them.' },
  { key: 'other-accounts', text: 'List all your Activision accounts under Other accounts.' },
  { key: 'questions', text: 'Answer every yes/no question under Player details.' },
  { key: 'wrong-division', text: 'Your entries don’t fit the division you picked. Choose the division that matches your rank.' },
  { key: 'link-private', text: 'One of your links is private or broken. Make it public or upload a screenshot.' },
];

// reasons: [{ key, season }] (season = a season row id). seasons: [{ id, title_id, label }].
// Returns the exact message the player sees, or null if nothing valid was picked. Callers enforce the 500-character limit.
export function sendBackMessage(reasons, seasons, checkTitle) {
  const lines = [];
  for (const r of (Array.isArray(reasons) ? reasons : []).slice(0, 12)) {
    const def = SEND_BACK.find(x => x.key === r?.key);
    if (!def) continue;
    let who = '';
    if (def.season) {
      const s = (seasons || []).find(x => x.id === r.season);
      if (!s) continue;
      who = (s.title_id && s.title_id !== checkTitle ? String(s.title_id).toUpperCase() + ' ' : '') + (String(s.label || '').trim() || 'Unnamed season') + ': ';
    }
    const line = '• ' + who + def.text;
    if (!lines.includes(line)) lines.push(line);
  }
  return lines.length ? 'Please fix the following, then send again:\n' + lines.join('\n') : null;
}

// Shown to players before they send. Bump the version when the wording changes.
export const DECLARATION = {
  version: '2026-12-v1',
  text: 'I confirm that everything in this submission is accurate and belongs to my own account: my seasons, peak ranks, wins, losses, K/D, proof and player details. I understand that league staff will review my proof before my submission goes to an admin for the final decision, that I may be asked to fix or explain anything, and that false or misleading information can lead to denial, removal from a division or the league, or other action under league rules.',
};

// Player-facing checklist: only the public rules (the Requirements page), applied to what the player typed.
// Never includes staff-only checks such as win rate or K/D. Returns [{ ok, text }].
export function playerChecklist(input, g) {
  const s = withDefaults(input.settings), r = s.rules[g] || {}, e = input.extras || {};
  const ranks = Array.isArray(input.ranks) && input.ranks.length ? input.ranks : RANKS;
  const title = input.title || '', name = divName(s, g), items = [];
  const add = (ok, text) => items.push({ ok: !!ok, text });
  const all = (input.seasons || []).map((x, i) => ({ ...x, _n: i + 1, title: x.title || title, policy: seasonPolicy(x, s, title) }));
  const label = x => (x.title !== title ? x.title.toUpperCase() + ' ' : '') + (x.label || `Season row ${x._n}`);
  if (!all.length) add(e.noHistory, e.noHistory ? 'No ranked history: staff will apply the placement policy' : 'Add your ranked seasons, or tick “I have no ranked history to show”');
  for (const x of all) {
    const gaps = seasonGaps(x, x.policy === 'Count' ? ranks : null, s);
    add(!gaps.length, gaps.length ? `${label(x)}: add ${gaps.join(', ')}` : `${label(x)}: name, peak rank, W/L and proof added${s.vodRequired ? ', including the VOD' : ''}`);
  }
  if (g !== 'A' && all.length) {
    const count = all.filter(x => x.policy === 'Count' && !seasonGaps(x, ranks, s).length);
    const cap = s['cap' + g], capIdx = ranks.indexOf(cap);
    if (capIdx > 0) {
      const over = all.filter(x => x.policy === 'Count' && ranks.indexOf(x.rank) > capIdx);
      add(!over.length, over.length ? `Peak above the ${name} cap (${cap}): ${over.map(x => `${label(x)} ${x.rank}`).join(', ')}` : `Peak rank ${cap} or lower`);
    }
    const min = num(s['min' + g]) || 0, minS = num(s.minS);
    if (minS >= 1) {
      const q = new Set(count.filter(x => x.w + x.l >= min).map(x => fullKey(x.title, x.label))).size;
      add(q >= minS, `${q} of ${minS} season${minS == 1 ? '' : 's'}${min > 1 ? ` with ${min}+ games` : ''}`);
    }
    const combinedMin = num(s['minCombined' + g]) || 0;
    if (combinedMin > 0) {
      const n = count.reduce((t, x) => t + x.w + x.l, 0);
      add(n >= combinedMin, `${n} of ${combinedMin} ranked games across counted seasons`);
    }
  }
  if (r.cmgRequired) add(!!e.cmgUrl, 'CMG profile link added');
  if (r.faceitRequired) add(!!e.faceitUrl, 'FACEIT profile link added');
  const lim = (max, val, what, fmt) => {
    if (max === '' || max == null || !Number.isFinite(Number(max))) return;
    const v = num(val);
    add(Number.isFinite(v) && v <= Number(max), Number.isFinite(v) ? `${what}: ${fmt(v)} (limit ${fmt(Number(max))})` : `${what}: not filled in (limit ${fmt(Number(max))})`);
  };
  lim(r.cmgLifetimeMax, e.cmgLifetime, 'Lifetime CMG earnings', money);
  lim(r.cmgTitleMax, e.cmgTitle, 'CMG earnings, current title', money);
  lim(r.proTitleMax, e.proTitle, 'Pro Points, current title', String);
  lim(r.proLifetimeMax, e.proLifetime, 'Lifetime Pro Points', String);
  for (const key of r.declarations || []) {
    const d = (s.declarations || []).find(x => x.key === key);
    if (d) add(e.decl?.[key] === false, e.decl?.[key] === true ? `${d.label}: answered Yes (not allowed in ${name})` : e.decl?.[key] === false ? `${d.label}: No` : `${d.label}: not answered`);
  }
  return items;
}

// input: { player, title, ranks, settings, extras, seasons: [{ title, label, rank, w, l, kd, verified, proof }] }
// proof: the season has a proof link or a screenshot attached to that season.
// extras: player details plus `verified` (staff confirmed them).
export function assess(input, g) {
  const s = withDefaults(input.settings);
  const r = s.rules[g] || {};
  const e = input.extras || {};
  const ranks = Array.isArray(input.ranks) && input.ranks.length ? input.ranks : RANKS;
  const title = input.title || '';
  const name = divName(s, g);
  const flags = [], hardReasons = [], capped = g !== 'A';
  const all = (input.seasons || []).map((x, i) => ({ ...x, _n: i + 1, title: x.title || title, policy: seasonPolicy(x, s, title) }));
  const label = x => (x.title !== title ? x.title.toUpperCase() + ' ' : '') + (x.label || `Season row ${x._n} (no name)`);
  const count = all.filter(x => x.policy === 'Count');
  const valid = x => !!x.verified && !seasonGaps(x, x.policy === 'Count' ? ranks : null, s).length;
  const known = count.filter(x => x.label && x.verified && ranks.indexOf(x.rank) > 0);
  const capIdx = capped ? ranks.indexOf(s['cap' + g]) : ranks.length;
  const capOK = !capped || capIdx > 0;
  const peak = Math.max(0, ...known.map(x => ranks.indexOf(x.rank)));
  const minimum = capped ? num(s['min' + g]) : 0, minS = num(s.minS), thr = num(s.threshold);
  const combinedMin = capped ? num(s['minCombined' + g]) || 0 : 0;
  const thrOK = Number.isFinite(thr) && thr >= 0 && thr <= 100;
  const qualifying = count.filter(x => valid(x) && x.w + x.l >= minimum);
  const qual = new Set(qualifying.map(x => fullKey(x.title, x.label))).size;
  const combined = count.filter(valid).reduce((n, x) => n + x.w + x.l, 0);

  if (!String(input.player ?? '').trim()) flags.push('Player ID missing.');
  const keys = all.map(x => fullKey(x.title, x.label));
  if (new Set(keys).size !== keys.length) flags.push('Duplicate season labels need reconciling.');
  const needsRanked = capped || all.length > 0;
  if (needsRanked && !count.length) flags.push(all.length ? 'None of the listed seasons count under this league’s policy; add the counted seasons.' : 'No ranked seasons listed.');
  for (const x of all) {
    if (x.policy === 'History only') continue;
    const miss = seasonGaps(x, x.policy === 'Count' ? ranks : null, s);
    if (!x.verified) miss.push('staff verification');
    if (miss.length) flags.push(`${label(x)}: missing ${miss.join(', ')}.`);
  }
  if (capped && qual < minS) {
    flags.push(`Insufficient qualifying seasons: ${qual} of ${minS}${minimum > 1 ? ` with ${minimum}+ verified games each` : ''}.`);
    for (const x of count) if (valid(x) && x.w + x.l < minimum) flags.push(`${label(x)}: ${x.w + x.l} verified games; ${name} needs ${minimum} per qualifying season.`);
  }
  if (capped && combinedMin > 0 && combined < combinedMin) flags.push(`Only ${combined} verified ranked games across counted seasons; ${name} needs ${combinedMin}.`);
  for (const x of all) {
    const n = isCount(x.w) && isCount(x.l) ? x.w + x.l : 0;
    const rate = n ? 100 * x.w / n : 0;
    if (n >= 10 && rate >= 97) flags.push(`${label(x)}: near-perfect record (${x.w}–${x.l}, ${rate.toFixed(1)}%); check for a boosted or shared account, or a mistyped W/L.`);
    else if (thrOK && n >= 30 && rate >= thr) flags.push(`${label(x)}: elevated win rate (${rate.toFixed(1)}%); review opposition and performance.`);
    const kdMax = num(s.kdReview);
    if (kdMax > 0 && x.policy !== 'History only' && x.verified && Number.isFinite(num(x.kd)) && num(x.kd) >= kdMax) flags.push(`${label(x)}: high K/D (${Number(x.kd).toFixed(2)}); review against the division.`);
    if (capped && capOK && x.policy !== 'Count' && x.verified && ranks.indexOf(x.rank) > capIdx)
      flags.push(`${label(x)}: ${x.policy === 'History only' ? 'uncounted' : 'review-only'} peak (${x.rank}) exceeds the ${name} ceiling.`);
  }
  if (capped && capOK && peak > capIdx) hardReasons.push(`Verified counted peak (${ranks[peak]}) exceeds the ${name} ceiling (${s['cap' + g]}).`);
  if (capped && e.noHistory) flags.push('Player says they have no ranked history: apply the placement or provisional policy.');
  if (e.sent?.warnings?.length) flags.push(`Player was warned before sending and sent anyway: ${e.sent.warnings.join('; ')}.`);

  // Player details: CMG, FACEIT, Pro Points, declarations.
  let detailsNeeded = false;
  if (r.cmgRequired) { detailsNeeded = true; if (!e.cmgUrl) flags.push('CMG profile required.'); }
  if (r.faceitRequired) { detailsNeeded = true; if (!e.faceitUrl) flags.push('FACEIT profile required.'); }
  const limit = (max, val, what, fmt) => {
    if (max === '' || max == null || !Number.isFinite(Number(max))) return;
    detailsNeeded = true;
    const v = num(val);
    if (!Number.isFinite(v)) { flags.push(`${what} not provided.`); return; }
    if (v > Number(max)) (e.verified ? hardReasons : flags).push(`${what} ${fmt(v)} is over the ${name} limit of ${fmt(Number(max))}${e.verified ? '.' : ' (not yet verified).'}`);
  };
  limit(r.cmgLifetimeMax, e.cmgLifetime, 'Lifetime CMG earnings', money);
  limit(r.cmgTitleMax, e.cmgTitle, 'CMG earnings on the current title', money);
  limit(r.proTitleMax, e.proTitle, 'Pro Points on the current title', String);
  limit(r.proLifetimeMax, e.proLifetime, 'Lifetime Pro Points', String);
  for (const key of r.declarations || []) {
    const d = (s.declarations || []).find(x => x.key === key);
    if (!d) continue;
    detailsNeeded = true;
    const ans = e.decl?.[key];
    if (ans === true) (e.verified ? hardReasons : flags).push(`Declared: ${d.label}. Not allowed in ${name}${e.verified ? '.' : ' (not yet verified).'}`);
    else if (ans !== false) flags.push(`Not answered: ${d.label}.`);
  }
  if (detailsNeeded && !e.verified) flags.push('Player details (CMG / FACEIT / Pro Points / declarations) not yet verified by staff.');

  const bad = [];
  if (!thrOK) bad.push('win-rate threshold');
  if (capped && !isCount(minimum)) bad.push(`${name} minimum games`);
  if (capped && !(Number.isInteger(minS) && minS >= 1)) bad.push('qualifying seasons');
  if (capped && !capOK) bad.push(`${name} ceiling`);
  if (capped && ranks.indexOf(s.capB) < ranks.indexOf(s.capC)) bad.push(`${divName(s, 'B')} ceiling is below ${divName(s, 'C')}`);
  if (bad.length) flags.push('Invalid policy settings: ' + bad.join(', ') + '.');

  const hard = hardReasons.length > 0;
  return { decision: hard ? 'Ineligible' : flags.length ? 'Manual review' : 'Preliminary pass', peak: ranks[peak], qual, combined, minS: capped ? minS : null, minGames: capped ? minimum : null, flags: [...hardReasons, ...flags] };
}

export function assessAll(input) {
  return { A: assess(input, 'A'), B: assess(input, 'B'), C: assess(input, 'C') };
}

export function totals(input) {
  const title = input.title || '';
  const v = (input.seasons || []).filter(x => seasonPolicy({ ...x, title: x.title || title }, input.settings, title) === 'Count' && x.verified && x.proof && String(x.label ?? '').trim() && isCount(x.w) && isCount(x.l));
  const w = v.reduce((n, x) => n + x.w, 0), l = v.reduce((n, x) => n + x.l, 0);
  return { w, l, rate: w + l ? (100 * w / (w + l)).toFixed(1) + '%' : 'Unknown' };
}

// Plain-language requirements for one division, generated from the same settings the screening uses.
export function requirements(settings, g) {
  const s = withDefaults(settings);
  const r = s.rules[g] || {};
  const out = [];
  const where = s.countSeasons?.length ? s.countSeasons.join(' and ') : 'counted seasons';
  if (g !== 'A') {
    const cap = s['cap' + g];
    const next = RANKS[RANKS.indexOf(cap) + 1];
    if (next) out.push(`No peak rank of ${next} or higher in ${where}`);
    const combined = num(s['minCombined' + g]);
    if (combined > 0) out.push(`At least ${combined} ranked games across ${where}`);
    const per = num(s['min' + g]);
    if (num(s.minS) >= 1) out.push(per > 1 ? `At least ${s.minS} seasons with ${per}+ ranked games each` : `Proof of peak rank for ${s.countSeasons?.length ? 'each of ' + where : `at least ${s.minS} season${s.minS > 1 ? 's' : ''}`}`);
  }
  if (s.vodRequired) out.push(`A VOD rank check for every season: one continuous video on ${VOD_HOSTS}, starting on your profile with your Activision ID, then each season’s rank and Combat Record`);
  if (r.cmgRequired) out.push('CMG account required');
  if (r.faceitRequired) out.push('FACEIT account required');
  const lim = (max, zero, some) => { if (max !== '' && max != null && Number.isFinite(Number(max))) out.push(Number(max) === 0 ? zero : some(Number(max))); };
  lim(r.cmgLifetimeMax, 'No lifetime CMG earnings', m => `Maximum ${money(m)} lifetime CMG earnings`);
  lim(r.cmgTitleMax, 'No CMG earnings on the current title', m => `Maximum ${money(m)} CMG earnings on the current title`);
  lim(r.proTitleMax, 'No Pro Points on the current title', m => `Maximum ${m} Pro Points on the current title`);
  lim(r.proLifetimeMax, 'No Pro Points on any title', m => `Maximum ${m} lifetime Pro Points`);
  for (const key of r.declarations || []) { const d = (s.declarations || []).find(x => x.key === key); if (d) out.push(`Not allowed: ${d.label}`); }
  for (const n of r.notes || []) if (String(n).trim()) out.push(String(n).trim());
  return out;
}
