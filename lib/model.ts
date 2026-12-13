export interface Protocol {
  slug: string; name: string; category: string; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: Protocol[]; watchlist: string[] }
export interface Calibration { name: string; multiple: number; n_live: number; tokenization: number }
export interface Row extends Protocol {
  rank: number; token_status: 'pre-token'; age_days: number | null; implied_value_usd: number;
  model: { base_multiple: number; growth_pct: number; growth_multiplier: number; maturity_multiplier: number; age_days: number | null };
  farm_steps: string[];
}
export const MODEL_VERSION = 'radar-1.0';
export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
export const median = (values: number[]) => {
  if (!values.length) throw new Error('Cannot take an empty median');
  const a = [...values].sort((x, y) => x - y), k = Math.floor(a.length / 2);
  return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
};
const cmp = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const round4 = (n: number) => Math.round(n * 1e4) / 1e4;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function dateOK(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function parseSnapshot(input: unknown): Snapshot {
  let value: unknown = input;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { throw new Error('Snapshot must be valid JSON'); }
  }
  const fail = (message: string): never => { throw new Error(`Invalid snapshot: ${message}`); };
  if (!object(value)) return fail('expected an object');
  if (!dateOK(value.as_of) || typeof value.source !== 'string' || !value.source.trim()) return fail('as_of/source');
  if (!Number.isSafeInteger(value.floor_usd) || (value.floor_usd as number) <= 0) return fail('floor_usd must be a positive safe integer');
  if (!Array.isArray(value.protocols) || !value.protocols.length || !Array.isArray(value.watchlist)) return fail('protocols/watchlist arrays required');
  const slugs = new Set<string>();
  for (const [i, p] of value.protocols.entries()) {
    if (!object(p)) return fail(`protocol ${i} must be an object`);
    for (const k of ['slug', 'name', 'category']) if (typeof p[k] !== 'string' || !(p[k] as string).trim()) return fail(`protocol ${i}: ${k}`);
    if (slugs.has(p.slug as string)) return fail(`duplicate slug ${p.slug}`);
    slugs.add(p.slug as string);
    if (!Array.isArray(p.chains) || p.chains.some(c => typeof c !== 'string' || !c.trim()) || new Set(p.chains).size !== p.chains.length) return fail(`protocol ${i}: chains`);
    if (!Number.isSafeInteger(p.tvl_usd) || (p.tvl_usd as number) < 0) return fail(`protocol ${i}: tvl_usd`);
    // Providers may use a negative market-cap sentinel. Preserve it verbatim;
    // isLive requires >0 and isPreToken requires null, so it enters neither cohort.
    if (p.mcap_usd !== null && !Number.isSafeInteger(p.mcap_usd)) return fail(`protocol ${i}: mcap_usd`);
    if (p.change_7d !== null && (typeof p.change_7d !== 'number' || !Number.isFinite(p.change_7d))) return fail(`protocol ${i}: change_7d`);
    if (p.listed_at !== null && !dateOK(p.listed_at)) return fail(`protocol ${i}: listed_at`);
    for (const k of ['gecko_id', 'symbol']) if (p[k] !== null && (typeof p[k] !== 'string' || !(p[k] as string).trim())) return fail(`protocol ${i}: ${k}`);
  }
  if (value.watchlist.some(s => typeof s !== 'string' || !slugs.has(s)) || new Set(value.watchlist).size !== value.watchlist.length) return fail('watchlist must contain unique, known slugs');
  return value as unknown as Snapshot;
}
export const isPreToken = (p: Protocol) => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
export const isLive = (p: Protocol) => (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0 && p.category !== 'CEX';
export const isEarly = (p: Protocol, floor: number) => isPreToken(p) && p.category !== 'CEX' && !/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(p.name) && p.tvl_usd < floor;
export function ageDays(p: Protocol, asOf: string): number | null {
  return p.listed_at === null ? null : Math.max(0, Math.floor((Date.parse(asOf) - Date.parse(p.listed_at)) / 86400000));
}
export function calibrate(snapshot: Snapshot): { global_multiple: number; categories: Calibration[] } {
  const live = snapshot.protocols.filter(isLive);
  // No observed live peers: explicit neutral 1x prior, never a protocol-specific constant.
  const logs = live.map(p => Math.log(clamp(p.mcap_usd! / p.tvl_usd, 0.02, 8)));
  const globalLog = logs.length ? median(logs) : 0;
  const categories = [...new Set(snapshot.protocols.map(p => p.category))].sort(cmp).map(name => {
    const peers = live.filter(p => p.category === name);
    const pre = snapshot.protocols.filter(p => p.category === name && isPreToken(p)).length;
    const n = peers.length, w = n >= 3 ? n / (n + 8) : 0;
    const localLog = n >= 3 ? median(peers.map(p => Math.log(clamp(p.mcap_usd! / p.tvl_usd, 0.02, 8)))) : globalLog;
    return { name, multiple: Math.exp(w * localLog + (1 - w) * globalLog), n_live: n, tokenization: n + pre > 0 ? n / (n + pre) : 0 };
  });
  return { global_multiple: Math.exp(globalLog), categories };
}
export function propensitySignals(p: Protocol, age: number | null, tokenization: number) {
  // All signals in [0,1]. Age: Gaussian sweet spot at one year (unknown=.5).
  // Momentum: bounded tanh; breadth and TVL: diminishing logarithms.
  return {
    age: age === null ? 0.5 : Math.exp(-0.5 * ((age - 365) / 540) ** 2),
    momentum: 0.5 + 0.5 * Math.tanh(clamp(p.change_7d ?? 0, -60, 120) / 45),
    breadth: clamp(Math.log1p(p.chains.length) / Math.log(9), 0, 1),
    tokenization: clamp(tokenization, 0, 1),
    scale: clamp(Math.log1p(p.tvl_usd / 1e6) / Math.log(1001), 0, 1),
  };
}
export function launchPropensity(p: Protocol, age: number | null, tokenization: number): number {
  const s = propensitySignals(p, age, tokenization);
  // Transparent convex weights: age 30%, momentum 20%, breadth 15%, tokenization 20%, scale 15%.
  return clamp(0.30 * s.age + 0.20 * s.momentum + 0.15 * s.breadth + 0.20 * s.tokenization + 0.15 * s.scale, 0, 1);
}
export function valueComponents(p: Protocol, age: number | null, multiple: number, propensity: number) {
  const growth_pct = clamp(p.change_7d ?? 0, -60, 120);
  const growth_multiplier = 1 + 0.5 * growth_pct / 100;
  const maturity_multiplier = 0.6 + 0.4 * clamp(age ?? 365, 0, 1095) / 1095;
  const implied_value_usd = Math.max(1, Math.round(p.tvl_usd * multiple * (0.35 + 0.65 * propensity) * growth_multiplier * maturity_multiplier));
  if (!Number.isSafeInteger(implied_value_usd)) throw new Error(`Unsafe implied value for ${p.slug}`);
  return { growth_pct, growth_multiplier, maturity_multiplier, implied_value_usd };
}
export function farmPlan(p: Protocol, age: number | null): string[] {
  const capital = p.tvl_usd < 1e7 ? 50 : p.tvl_usd < 5e7 ? 100 : p.tvl_usd < 2e8 ? 150 : 250;
  const chain = p.chains[0] ?? 'a supported chain verified in the official documentation';
  const category = p.category.toLowerCase();
  let action = 'test the core product with the smallest supported deposit, after reading its withdrawal rules';
  if (/lend|cdp|collateral/.test(category)) action = 'supply a liquid asset to a lending market; avoid borrowing and liquidation exposure';
  else if (/dex|liquidity/.test(category)) action = 'make a small spot swap; add liquidity only if you understand impermanent loss';
  else if (/bridge/.test(category)) action = 'bridge a small amount once, verify receipt and retain enough native gas to return';
  else if (/staking|restaking|btc/.test(category)) action = 'stake the minimum supported amount after checking slashing, custody and withdrawal queues';
  else if (/derivative|option|synthetic|prediction/.test(category)) action = 'explore the documented market with minimal unleveraged exposure; skip if leverage is mandatory';
  else if (/yield|farm|allocator|curator|trading/.test(category)) action = 'make a small vault deposit after reviewing strategy, audits and withdrawal liquidity';
  else if (/rwa|cedefi/.test(category)) action = 'check jurisdiction and eligibility first; deposit only if custody and redemption terms are acceptable';
  const weeks = age === null ? 4 : age < 180 ? 8 : age < 730 ? 6 : 4;
  return [
    'Prepare a fresh dedicated wallet, bookmark verified documentation, test a tiny transfer and cap approvals. Keep your main holdings separate and revoke unused permissions. Cost: network gas only. Time: 15–20 minutes.',
    `For this ${p.category} protocol on ${chain}, ${action}. Treat $${capital} as a maximum test budget, not a required deposit or a reward guarantee. Cost: up to $${capital} principal at risk plus fees. Time: 20–30 minutes.`,
    `Return weekly on ${chain} only when there is a genuine product need. Prefer one useful action over repetitive volume; check fees before signing and never manufacture trades. Cost: variable gas; skip if uneconomic. Time: 10 minutes per week.`,
    `Review the position over ${weeks} weeks (${age === null ? 'listing age unknown' : `${age} days since listing`}). Read lockups before depositing; holding time earns no guaranteed eligibility. Cost: capital opportunity cost and market risk. Time: ${weeks} weeks, with weekly checks.`,
    'Check announcements through official links you independently verified. Never share seed phrases, pay an unlock fee or sign a blind claim. Use one honest identity and respect anti-sybil rules. Cost: $0 to verify; only verified claim gas if applicable. Time: 10 minutes.',
    'Log dates, transaction hashes, deposits, fees and approvals. Set an affordable loss limit; exit if fees outweigh utility, liquidity deteriorates or the thesis fails. No token launch or allocation is promised. Cost: exit gas and possible losses. Time: 5 minutes after each action.',
  ];
}
function selectedProtocols(snapshot: Snapshot): Protocol[] {
  const watch = new Set(snapshot.watchlist);
  const early = snapshot.protocols.filter(p => isEarly(p, snapshot.floor_usd)).sort((a, b) => b.tvl_usd - a.tvl_usd || cmp(a.slug, b.slug)).slice(0, 160);
  const selected = new Set([...watch, ...early.map(p => p.slug)]);
  return snapshot.protocols.filter(p => selected.has(p.slug));
}
export function buildRadar(input: Snapshot) {
  const snapshot = parseSnapshot(input), calibration = calibrate(snapshot);
  const byCategory = new Map(calibration.categories.map(c => [c.name, c]));
  const watch = new Set(snapshot.watchlist);
  const scores = new Map<string, number>();
  const rows: Row[] = selectedProtocols(snapshot).map(p => {
    const c = byCategory.get(p.category)!, age = ageDays(p, snapshot.as_of);
    const propensity = launchPropensity(p, age, c.tokenization);
    scores.set(p.slug, propensity);
    const v = valueComponents(p, age, c.multiple, propensity);
    return {
      rank: 0, slug: p.slug, name: p.name, category: p.category, chains: [...p.chains], tvl_usd: p.tvl_usd,
      change_7d: p.change_7d, mcap_usd: p.mcap_usd, listed_at: p.listed_at, gecko_id: p.gecko_id, symbol: p.symbol,
      token_status: 'pre-token', age_days: age, implied_value_usd: v.implied_value_usd,
      model: { base_multiple: round4(c.multiple), growth_pct: v.growth_pct, growth_multiplier: v.growth_multiplier, maturity_multiplier: v.maturity_multiplier, age_days: age },
      farm_steps: farmPlan(p, age),
    };
  }).sort((a, b) => b.implied_value_usd - a.implied_value_usd || cmp(a.slug, b.slug));
  rows.forEach((r, i) => { r.rank = i + 1; });
  const issue = boardIssue({ rows }, snapshot);
  if (issue) throw new Error(`Board gate: ${issue}`);
  const data = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: MODEL_VERSION,
    watchlist_size: watch.size, board_size: rows.length, early_size: rows.filter(r => !watch.has(r.slug)).length,
    live_size: snapshot.protocols.filter(isLive).length, ...calibration,
    rows: rows.map(r => ({
      rank: r.rank, slug: r.slug, name: r.name, category: r.category, chains: r.chains, tvl_usd: r.tvl_usd,
      change_7d: r.change_7d, listed_at: r.listed_at, age_days: r.age_days, implied_value_usd: r.implied_value_usd,
      base_multiple: byCategory.get(r.category)!.multiple, propensity: scores.get(r.slug)!,
      growth_multiplier: r.model.growth_multiplier, maturity_multiplier: r.model.maturity_multiplier, watchlist: watch.has(r.slug),
    })),
    live: snapshot.protocols.filter(isLive).sort((a, b) => b.mcap_usd! - a.mcap_usd! || cmp(a.slug, b.slug)).slice(0, 24).map(p => ({
      name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd,
      change_7d: p.change_7d, ratio: p.mcap_usd! / p.tvl_usd,
    })),
  };
  return { board: { rows }, data };
}
export function boardIssue(board: unknown, snapshot?: Snapshot): string | null {
  if (!object(board) || Object.keys(board).join(',') !== 'rows' || !Array.isArray(board.rows) || !board.rows.length) return 'expected nonempty {rows}';
  const keys = ['rank','slug','name','category','chains','tvl_usd','change_7d','mcap_usd','listed_at','gecko_id','symbol','token_status','age_days','implied_value_usd','model','farm_steps'].sort().join(',');
  const seen = new Set<string>();
  let previous = Infinity;
  for (const [i, r] of board.rows.entries()) {
    if (!object(r) || Object.keys(r).sort().join(',') !== keys) return `row ${i + 1}: unexpected fields`;
    if (r.rank !== i + 1 || typeof r.slug !== 'string' || seen.has(r.slug)) return `row ${i + 1}: rank or slug`;
    seen.add(r.slug);
    if (!Number.isSafeInteger(r.implied_value_usd) || (r.implied_value_usd as number) < 1 || (r.implied_value_usd as number) > previous) return `row ${i + 1}: implied value or sort`;
    previous = r.implied_value_usd as number;
    if (r.token_status !== 'pre-token' || !object(r.model)) return `row ${i + 1}: model/status`;
    if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12 || r.farm_steps.some(s => typeof s !== 'string' || s.length < 20 || s.length > 600)) return `row ${i + 1}: farm steps`;
  }
  if (board.rows.length > 1 && new Set(board.rows.map(r => r.implied_value_usd)).size < 2) return 'implied values are all equal';
  if (snapshot) {
    const expected = new Set(selectedProtocols(snapshot).map(p => p.slug));
    if (seen.size !== expected.size || [...expected].some(s => !seen.has(s))) return 'watchlist/early selection mismatch';
  }
  return null;
}
export function dataScript(data: ReturnType<typeof buildRadar>['data']): string {
  return `window.RADAR=${JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')};\n`;
}
