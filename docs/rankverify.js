// RankVerify screening rules. Shared by the website (live preview) and the
// server function (the official result saved on submit). Edit here, then run
// `node tools/build-function.mjs` to copy the rules into the server function.

export const RANKS = ['Unknown', ...['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Crimson'].flatMap(r => ['I', 'II', 'III'].map(t => r + ' ' + t)), 'Iridescent', 'Top 250'];

// countTitles: titles whose seasons count toward eligibility. Empty = only the check's own title.
// reviewOnly: specific seasons ("BO7 S4") that are shown and flagged but never count.
export const DEFAULT_SETTINGS = { capB: 'Crimson III', capC: 'Diamond III', minB: 100, minC: 150, minS: 2, threshold: 65, reviewOnly: [], countTitles: [] };

export function seasonKey(v) {
  return String(v ?? '').trim().toLowerCase().replace(/season\s*/g, 's').replace(/[^a-z0-9]/g, '');
}
export const fullKey = (title, label) => seasonKey(`${title || ''} ${label || ''}`);

// 'Count' | 'Review only' | 'History only'
export function seasonPolicy(season, settings, checkTitle) {
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const t = season.title || checkTitle;
  // A check always counts its own title; extra titles only apply alongside it.
  const counts = Array.isArray(s.countTitles) && s.countTitles.includes(checkTitle) ? s.countTitles : [checkTitle];
  if (!counts.includes(t)) return 'History only';
  const key = fullKey(t, season.label);
  if (season.label && (s.reviewOnly || []).map(seasonKey).includes(key)) return 'Review only';
  return 'Count';
}

const isCount = x => Number.isInteger(x) && x >= 0;
const num = v => (v === '' || v == null) ? NaN : Number(v);

// input: { player, title, ranks, settings, seasons: [{ title, label, rank, w, l, verified }] }
export function assess(input, g) {
  const s = { ...DEFAULT_SETTINGS, ...(input.settings || {}) };
  const ranks = Array.isArray(input.ranks) && input.ranks.length ? input.ranks : RANKS;
  const title = input.title || '';
  const flags = [], capped = g !== 'A';
  const all = (input.seasons || []).map(x => ({ ...x, title: x.title || title, policy: seasonPolicy(x, s, title) }));
  const name = x => (x.title !== title ? x.title.toUpperCase() + ' ' : '') + (x.label || '(unlabelled)');
  const count = all.filter(x => x.policy === 'Count');
  const valid = x => !!x.label && !!x.verified && x.rank !== 'Unknown' && (x.policy !== 'Count' || ranks.includes(x.rank)) && isCount(x.w) && isCount(x.l);
  const known = count.filter(x => x.label && x.verified && ranks.indexOf(x.rank) > 0);
  const capIdx = capped ? ranks.indexOf(s['cap' + g]) : ranks.length;
  const capOK = !capped || capIdx > 0;
  const peak = Math.max(0, ...known.map(x => ranks.indexOf(x.rank)));
  const minimum = capped ? num(s['min' + g]) : 0, minS = num(s.minS), thr = num(s.threshold);
  const thrOK = Number.isFinite(thr) && thr >= 0 && thr <= 100;
  const qual = new Set(count.filter(x => valid(x) && x.w + x.l >= minimum).map(x => fullKey(x.title, x.label))).size;
  const hard = capped && capOK && peak > capIdx;

  if (!String(input.player ?? '').trim()) flags.push('Player ID missing.');
  const keys = all.map(x => fullKey(x.title, x.label));
  if (new Set(keys).size !== keys.length) flags.push('Duplicate season labels need reconciling.');
  if (!count.length || all.some(x => x.policy !== 'History only' && !valid(x))) flags.push('Missing or unverified evidence.');
  if (capped && qual < minS) flags.push(`Insufficient qualifying seasons: ${qual} of ${minS}; each needs at least ${minimum} verified games.`);
  for (const x of all) {
    const n = isCount(x.w) && isCount(x.l) ? x.w + x.l : 0;
    if (thrOK && x.policy !== 'History only' && valid(x) && n >= 30 && 100 * x.w / n >= thr) flags.push(`${name(x)}: elevated win rate (${(100 * x.w / n).toFixed(1)}%); review opposition and performance.`);
    if (capped && capOK && x.policy !== 'Count' && x.verified && ranks.indexOf(x.rank) > capIdx)
      flags.push(`${name(x)}: ${x.policy === 'History only' ? 'earlier-title' : 'review-only'} peak (${x.rank}) exceeds the Group ${g} ceiling.`);
  }
  if (hard) flags.unshift(`Verified counted peak (${ranks[peak]}) exceeds the Group ${g} ceiling (${s['cap' + g]}).`);

  const bad = [];
  if (!thrOK) bad.push('win-rate threshold');
  if (capped && !isCount(minimum)) bad.push(`Group ${g} minimum games`);
  if (capped && !(Number.isInteger(minS) && minS >= 1)) bad.push('qualifying seasons');
  if (capped && !capOK) bad.push(`Group ${g} ceiling`);
  if (capped && ranks.indexOf(s.capB) < ranks.indexOf(s.capC)) bad.push('Group B ceiling is below Group C');
  if (bad.length) flags.push('Invalid policy settings: ' + bad.join(', ') + '.');

  return { decision: hard ? 'Ineligible' : flags.length ? 'Manual review' : 'Preliminary pass', peak: ranks[peak], qual, flags };
}

export function assessAll(input) {
  return { A: assess(input, 'A'), B: assess(input, 'B'), C: assess(input, 'C') };
}

export function totals(input) {
  const title = input.title || '';
  const v = (input.seasons || []).filter(x => seasonPolicy({ ...x, title: x.title || title }, input.settings, title) === 'Count' && x.verified && isCount(x.w) && isCount(x.l));
  const w = v.reduce((n, x) => n + x.w, 0), l = v.reduce((n, x) => n + x.l, 0);
  return { w, l, rate: w + l ? (100 * w / (w + l)).toFixed(1) + '%' : 'Unknown' };
}
