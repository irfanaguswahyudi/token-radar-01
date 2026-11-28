// lib/model.ts — the radar-2 model for token-radar-01.
//
// Everything on the board is derived from the sealed snapshot's own figures:
// no hand-kept list of names, no outside data. A protocol's implied value is
//
//   implied = round(tvl x sector_multiple x growth_factor x maturity_factor
//                   x breadth_factor)
//
// where the sector multiple is the median market-cap-to-TVL ratio of the
// snapshot's own live-token protocols in the same category (the global median
// when a category has fewer than three live peers), clamped to [0.05, 1.20].
// The board holds all 40 watchlist protocols plus the 160 highest-implied
// early protocols below the watchlist floor that pass the launch-candidate
// rule (the watchlist's own exclusions without the floor); when the strict
// pool runs short, the board fills from the relaxed pool and says so on the
// row. Protocols whose token already trades are never board rows: they are
// set aside as the live set, shown at the market's own value.
//
// The farm plan for a protocol is derived here, from its category family,
// its first chain, a capital tier set by its TVL, and a hold set by its age.
// The dashboard carries the same derivation and recomputes the same steps,
// so the page and board.json agree word for word.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export type Admission = 'watchlist' | 'strict' | 'relaxed';

export interface Scored {
  protocol: Protocol;
  sectorMultiple: number;
  sectorMultipleRaw: number;
  sectorPeers: number;
  sectorFallback: boolean;
  growthFactor: number;
  maturityFactor: number;
  breadthFactor: number;
  ageDays: number;
  ageKnown: boolean;
  implied: number;
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  admission: Admission;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number;
  age_known: boolean;
  model: {
    sector_multiple: number;
    sector_multiple_raw: number;
    sector_peers: number;
    sector_fallback: boolean;
    growth_factor: number;
    maturity_factor: number;
    breadth_factor: number;
  };
}

export interface Radar {
  as_of: string;
  floor_usd: number;
  protocol_count: number;
  watchlist_count: number;
  live_count: number;
  early_size: number;
  live_size: number;
  rows: BoardRow[];
  live: LiveRow[];
}

export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
}

// ---------------------------------------------------------------- snapshot

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (typeof raw.as_of !== 'string' || !Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: not the sealed token-radar snapshot');
  }
  return raw;
}

/** A protocol records no token when both of DefiLlama's token fields are null. */
export function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

// The watchlist's own exclusions, without its TVL floor: the launch-candidate
// rule for the early pool below the floor.
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking|bridged)\b/i;

export function launchCandidate(p: Protocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  for (const prefix of EXCHANGE_PREFIXES) {
    if (p.name.startsWith(prefix)) return false;
  }
  return true;
}

// ---------------------------------------------------------------- the model

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function round6(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}

const DAY_MS = 86_400_000;

/**
 * Whole days from a protocol's listing day to the snapshot's day; 365 when
 * unlisted. This is a listing age only: the snapshot's token fields are read
 * at the snapshot date, and nothing in the data shows the interval between
 * listing and snapshot, so the age is a proxy for — never proof of —
 * continuous history of any kind.
 */
export function ageInDays(p: Protocol, asOf: string): { days: number; known: boolean } {
  if (p.listed_at === null) return { days: 365, known: false };
  const days = Math.floor((Date.parse(asOf) - Date.parse(p.listed_at)) / DAY_MS);
  return { days: Math.max(0, days), known: true };
}

interface SectorTable {
  byCategory: Map<string, number[]>;
  globalMedian: number;
}

/**
 * A protocol can price a sector when it records a token and the snapshot
 * carries a real market value for it: a missing cap is no price, and a
 * recorded cap of zero is no price either, so neither enters a median.
 */
export function pricedLive(p: Protocol): boolean {
  return !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

/** Market-cap-to-TVL ratios of the snapshot's priced live-token protocols, by category and overall. */
function sectorTable(snapshot: Snapshot): SectorTable {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (!pricedLive(p)) continue;
    const ratio = p.mcap_usd! / p.tvl_usd;
    all.push(ratio);
    const key = p.category ?? '';
    const list = byCategory.get(key);
    if (list === undefined) byCategory.set(key, [ratio]);
    else list.push(ratio);
  }
  return { byCategory, globalMedian: median(all) };
}

/** Score one protocol with the radar-2 model against the snapshot's sector table. */
export function scoreProtocol(p: Protocol, snapshot: Snapshot, table: SectorTable): Scored {
  const peers = table.byCategory.get(p.category ?? '') ?? [];
  const fallback = peers.length < 3;
  const rawMultiple = fallback ? table.globalMedian : median(peers);
  const sectorMultiple = clamp(rawMultiple, 0.05, 1.2);

  const change = clamp(p.change_7d ?? 0, -100, 500);
  const growthFactor = 1 + 0.35 * Math.tanh(change / 25);

  const age = ageInDays(p, snapshot.as_of);
  const maturityFactor = 0.6 + 0.4 * (1 - Math.exp(-age.days / 540));

  const breadthFactor = Math.min(1.3, 1 + 0.06 * Math.log(Math.max(1, p.chains.length)));

  const implied = Math.max(
    1,
    Math.round(p.tvl_usd * sectorMultiple * growthFactor * maturityFactor * breadthFactor),
  );
  return {
    protocol: p,
    sectorMultiple,
    sectorMultipleRaw: rawMultiple,
    sectorPeers: peers.length,
    sectorFallback: fallback,
    growthFactor,
    maturityFactor,
    breadthFactor,
    ageDays: age.days,
    ageKnown: age.known,
    implied,
  };
}

/** The board's order: implied value first, then TVL, then slug — total, so ranks never wobble. */
function byImplied(a: Scored, b: Scored): number {
  if (b.implied !== a.implied) return b.implied - a.implied;
  if (b.protocol.tvl_usd !== a.protocol.tvl_usd) return b.protocol.tvl_usd - a.protocol.tvl_usd;
  return a.protocol.slug < b.protocol.slug ? -1 : 1;
}

const EARLY_ROWS = 160;

/** Build the ranked board and the dashboard's radar data from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const table = sectorTable(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));

  const picked: { scored: Scored; admission: Admission }[] = [];
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) picked.push({ scored: scoreProtocol(p, snapshot, table), admission: 'watchlist' });
  }

  const strict: Scored[] = [];
  const relaxed: Scored[] = [];
  for (const p of snapshot.protocols) {
    if (watchlist.has(p.slug) || !recordsNoToken(p) || p.tvl_usd >= snapshot.floor_usd) continue;
    (launchCandidate(p) ? strict : relaxed).push(scoreProtocol(p, snapshot, table));
  }
  strict.sort(byImplied);
  relaxed.sort(byImplied);
  let early = 0;
  for (const scored of strict) {
    if (early >= EARLY_ROWS) break;
    picked.push({ scored, admission: 'strict' });
    early++;
  }
  for (const scored of relaxed) {
    if (early >= EARLY_ROWS) break;
    picked.push({ scored, admission: 'relaxed' });
    early++;
  }

  picked.sort((a, b) => byImplied(a.scored, b.scored));
  const board: BoardRow[] = picked.map(({ scored, admission }, i) => {
    const p = scored.protocol;
    return {
      slug: p.slug,
      name: p.name,
      rank: i + 1,
      implied_value_usd: scored.implied,
      farm_steps: farmPlan({
        name: p.name,
        category: p.category,
        chain: p.chains[0] ?? 'Ethereum',
        tvl_usd: p.tvl_usd,
        ageDays: scored.ageDays,
        ageKnown: scored.ageKnown,
      }),
      admission,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: scored.ageDays,
      age_known: scored.ageKnown,
      model: {
        sector_multiple: round6(scored.sectorMultiple),
        sector_multiple_raw: round6(scored.sectorMultipleRaw),
        sector_peers: scored.sectorPeers,
        sector_fallback: scored.sectorFallback,
        growth_factor: round6(scored.growthFactor),
        maturity_factor: round6(scored.maturityFactor),
        breadth_factor: round6(scored.breadthFactor),
      },
    };
  });

  const liveAll = snapshot.protocols
    .filter(pricedLive)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1));
  const live: LiveRow[] = liveAll.slice(0, 30).map((p) => ({
    slug: p.slug,
    name: p.name,
    symbol: p.symbol,
    category: p.category,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd ?? 0,
  }));

  const radar: Radar = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    protocol_count: snapshot.protocols.length,
    watchlist_count: snapshot.watchlist.length,
    live_count: liveAll.length,
    early_size: early,
    live_size: liveAll.length,
    rows: board,
    live,
  };
  return { board, radar };
}

/**
 * The dashboard's data, written beside the page as data.js: the board's rows
 * without their farm steps. The page recomputes every plan from the row's own
 * figures with the same derivation lib/model.ts uses, so the two agree.
 */
export function dataScript(radar: Radar): string {
  const view = {
    ...radar,
    rows: radar.rows.map((row) => {
      const { farm_steps: _steps, ...rest } = row;
      return rest;
    }),
  };
  return `window.RADAR = ${JSON.stringify(view)};\n`;
}

// ---------------------------------------------------------------- the gate, self-checked

/** Why the gate would refuse this board, or null when it passes: the board rows of score.ts, restated. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  let allEqual = true;
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (!known.has(row.slug)) return `row ${i + 1}: slug ${row.slug} is not one of the snapshot's protocols`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank !== i + 1) return `row ${i + 1}: rank is ${row.rank}, not ${i + 1}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `row ${row.slug}: implied value ${row.implied_value_usd} is not a positive whole number`;
    }
    if (row.implied_value_usd > 100_000_000_000_000) return `row ${row.slug}: implied value over the cap`;
    if (row.implied_value_usd > previous) return `row ${row.slug}: implied value rises as rank ascends`;
    if (row.implied_value_usd !== board[0]!.implied_value_usd) allEqual = false;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug}: ${row.farm_steps.length} farm steps, outside 3..12`;
    }
    for (const step of row.farm_steps) {
      const trimmed = step.trim();
      if (trimmed.length < 20 || trimmed.length > 600) {
        return `row ${row.slug}: a farm step of ${trimmed.length} characters, outside 20..600`;
      }
    }
  }
  if (allEqual && board.length > 1) return 'every implied value is the same: not a ranking';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  }
  const outside = board.filter((r) => r.admission !== 'watchlist').length;
  if (outside < 60) return `only ${outside} rows outside the watchlist, under the 60 the gate implies`;
  return null;
}

// ---------------------------------------------------------------- farm plans

export interface PlanInputs {
  name: string;
  category: string | null;
  chain: string;
  tvl_usd: number;
  ageDays: number;
  ageKnown: boolean;
}

type FamilyKey = 'liquidity' | 'lending' | 'cdp' | 'staking' | 'bridge' | 'trading' | 'vault' | 'rwa' | 'general';

function familyOf(category: string | null): FamilyKey {
  switch (category) {
    case 'Dexs':
    case 'Liquidity Manager':
      return 'liquidity';
    case 'Lending':
      return 'lending';
    case 'CDP':
      return 'cdp';
    case 'Liquid Staking':
    case 'Liquid Restaking':
    case 'Staking Pool':
    case 'Restaked BTC':
      return 'staking';
    case 'Bridge':
    case 'Canonical Bridge':
    case 'Cross Chain Bridge':
      return 'bridge';
    case 'Derivatives':
    case 'Leveraged Farming':
    case 'Basis Trading':
      return 'trading';
    case 'Yield':
    case 'Yield Aggregator':
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
      return 'vault';
    case 'RWA':
      return 'rwa';
    default:
      return 'general';
  }
}

/** A typical network fee per transaction, in dollars, on the chains the snapshot names most. */
const GAS_BY_CHAIN: Record<string, number> = {
  Ethereum: 3.8,
  'BNB Chain': 0.3,
  Solana: 0.03,
  Base: 0.06,
  Arbitrum: 0.1,
  Optimism: 0.08,
  Polygon: 0.02,
  Avalanche: 0.15,
  Linea: 0.07,
  Scroll: 0.09,
  'zkSync Era': 0.08,
  Mantle: 0.05,
  Blast: 0.05,
  Berachain: 0.1,
  Sonic: 0.03,
  Sui: 0.02,
  Aptos: 0.02,
  NEAR: 0.01,
  Tron: 0.6,
  Bitcoin: 1.2,
  Fantom: 0.03,
  Gnosis: 0.02,
  Celo: 0.02,
  Moonbeam: 0.05,
  Cronos: 0.05,
  Kava: 0.03,
  Metis: 0.05,
  Boba: 0.05,
  Aurora: 0.02,
  Harmony: 0.01,
  Hedera: 0.01,
  Algorand: 0.01,
  Stellar: 0.01,
  Cardano: 0.15,
  Polkadot: 0.05,
  Cosmos: 0.03,
  Osmosis: 0.02,
  Sei: 0.02,
  Injective: 0.02,
  TON: 0.03,
};

function gasFor(chain: string): number {
  return GAS_BY_CHAIN[chain] ?? 0.35;
}

/** The plan's working budget, set by the protocol's TVL tier. */
function budgetFor(tvl: number): number {
  if (tvl >= 250_000_000) return 250;
  if (tvl >= 50_000_000) return 150;
  return 100;
}

/** The hold in days, set by the protocol's age: the older it is, the less proving time it needs. */
function holdFor(ageDays: number): number {
  if (ageDays >= 1500) return 30;
  if (ageDays >= 900) return 40;
  if (ageDays >= 400) return 50;
  return 60;
}

function usd(n: number): string {
  return `$${n}`;
}

function usd2(n: number): string {
  return `$${n.toFixed(2)}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** How the plan speaks of a listing age: a proxy, never a proven history. */
function agePhrase(days: number, known: boolean): string {
  if (!known) return 'unknown — no listing date in the snapshot; 365 days assumed';
  if (days >= 365) {
    const years = Math.round((days / 365) * 10) / 10;
    return `about ${years} years`;
  }
  return `about ${days} days`;
}

interface PlanCtx {
  name: string;
  chain: string;
  budget: number;
  first: number;
  rest: number;
  gas: number;
  hold: number;
  weeks: number;
  daysText: string;
}

/**
 * One family's plan shape. The transaction counts are the plan's own budget:
 * farmPlan adds the steps' counts up and states that exact sum in step 1, and
 * every transaction is priced at the plan's per-transaction estimate, so the
 * steps' stated fees add up to the stated total to the cent. `charges` is the
 * family's estimated non-network charges (swap charges, interest, bridge
 * charges, venue fees), itemised in the steps that incur them and totalled in
 * step 1; a charge the snapshot cannot support an estimate for is never
 * totalled — the step that meets it states a limit instead. `reserve` is
 * money step 1 holds back in the wallet for a named purpose. `step1Extra`
 * is a further statement step 1 makes about the plan's own funding — the
 * general family uses it to split the budget between the initial deposit
 * and the later deposits it holds back for, so no step needs new money.
 * `holdLine` replaces step 5's default holding sentence where a family's
 * first action can end without a position to hold — the trading family
 * uses it so a skipped position leaves the budget, not a position, held.
 */
interface Family {
  split: boolean;
  txAct1: number;
  txAct2: number;
  txWeekly: number;
  txWeeklyFixed: number;
  txUnwind: number;
  act1: (c: PlanCtx) => string;
  act2: (c: PlanCtx) => string;
  cadence: (c: PlanCtx) => string;
  unwind: (c: PlanCtx) => string;
  charges?: (c: PlanCtx) => number;
  reserve?: (c: PlanCtx) => { amount: number; purpose: string };
  costNote?: (c: PlanCtx) => string;
  step1Extra?: (c: PlanCtx) => string;
  weeklyExtra?: (c: PlanCtx) => string;
  holdLine?: (c: PlanCtx) => string;
}

/** The amount a lending-family plan borrows against its collateral: a quarter of its value. */
function borrowAmount(c: PlanCtx): number {
  return Math.round(c.budget * 0.25);
}

/** Interest on the borrow over the hold at an assumed 6% a year (the snapshot carries no rate). */
function borrowInterest(c: PlanCtx): number {
  return round2((borrowAmount(c) * 0.06 * c.hold) / 365);
}

/** The bridge family's charge on one crossing, at an assumed 0.15% of the amount crossed. */
function bridgeCharge(amount: number): number {
  return round2(0.0015 * amount);
}

/** The amount a bridge plan sends back in step 3 and holds on the far chain until the exit. */
function bridgeBack(c: PlanCtx): number {
  return Math.round(c.budget * 0.1);
}

/** The bridge plan's allowance for its step-3 swap: 0.5% of the amount swapped, fee and slippage. */
function bridgeSwapCharge(c: PlanCtx): number {
  return round2(0.005 * bridgeBack(c));
}

/** The quote ceiling on that swap: if the quoted fee and price impact pass 1% of the amount, the swap is skipped. */
function bridgeSwapCeiling(c: PlanCtx): number {
  return round2(0.01 * bridgeBack(c));
}

/** The general plan's second-action deposit, held back out of the budget by step 1. */
const GENERAL_ACT2_DEPOSIT = 10;

/** What each of the general plan's weekly repeats spends, likewise held back by step 1. */
const GENERAL_WEEKLY_DEPOSIT = 5;

/** The principal step 1 holds back for the general plan's later deposits. */
function generalHeld(c: PlanCtx): number {
  return GENERAL_ACT2_DEPOSIT + GENERAL_WEEKLY_DEPOSIT * c.weeks;
}

/** The general plan's initial deposit: the budget less what step 1 holds back, so the deposits sum to the budget. */
function generalInitial(c: PlanCtx): number {
  return c.budget - generalHeld(c);
}

const FAMILIES: Record<FamilyKey, Family> = {
  liquidity: {
    split: true,
    txAct1: 3,
    txAct2: 2,
    txWeekly: 3,
    txWeeklyFixed: 0,
    txUnwind: 3,
    charges: (c) => 2 * round2(0.005 * Math.round(c.budget / 2)),
    act1: (c) => {
      const swapped = Math.round(c.budget / 2);
      return `Swap ${usd(swapped)} of the budget into the pair's second asset, approve it, and add ${usd(c.first)} of liquidity in all to ${c.name}'s busiest pool on ${c.chain}. In a concentrated-liquidity pool, open the position across the active range around the current price; in a full-range pool, add across the whole range. The step is complete when the position receipt shows in the wallet with ${usd(c.first)} deposited. Cost: 3 transactions, about ${usd2(3 * c.gas)} in network fees, plus swap charges estimated at ${usd2(round2(0.005 * swapped))} (0.5% of the amount swapped, covering the pool's fee and slippage). Time: about 30 minutes.`;
    },
    act2: (c) =>
      `Check the pool type first — it decides this step. If ${c.name}'s second pool takes ranged positions, add the remaining ${usd(c.rest)} in a narrower range than step 2's: it earns a larger fee share while the price stays inside, nothing outside. If it is full-range — or ${c.name} runs only one pool — add the ${usd(c.rest)} as ordinary liquidity across the whole range; no range is set. Complete when the addition confirms — a new position receipt or a higher balance on the existing position. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 20 minutes.`,
    cadence: (c) =>
      `collect a position's fees only where its pool pays them out separately (one transaction per position), and rebalance only a ranged position that has drifted out of its range — the two checks are independent, and each budgeted transaction a visit does not need goes unspent`,
    unwind: (c) => {
      const swapped = Math.round(c.budget / 2);
      return `At the end of the hold, remove every position steps 2 and 3 opened or increased, swap the proceeds back into one asset and withdraw them to your wallet; if both deposits grew one position, withdraw its combined balance in a single removal, and any budgeted transaction the exit does not need goes unspent. The capital is recoverable from this point, and if no launch has come the plan can be renewed from step 2 instead. Cost: 3 transactions, about ${usd2(3 * c.gas)} in network fees, plus swap charges estimated at ${usd2(round2(0.005 * swapped))} on the amount swapped back (the same 0.5% estimate as step 2). Time: about 30 minutes.`;
    },
  },
  lending: {
    split: false,
    txAct1: 2,
    txAct2: 2,
    txWeekly: 0,
    txWeeklyFixed: 2,
    txUnwind: 3,
    charges: (c) => borrowInterest(c),
    reserve: (c) => ({
      amount: Math.max(1, Math.ceil(borrowInterest(c) * 1.5)),
      purpose: "the borrow's interest",
    }),
    act1: (c) =>
      `Supply the full ${usd(c.budget)} as collateral in ${c.name}'s main market on ${c.chain} — the market the protocol itself lists first for that asset. The step is complete when the market shows the full amount as supplied collateral. Cost: 2 transactions (the approval and the deposit), about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes.`,
    act2: (c) =>
      `Check the market's page: the collateral must be borrowable, ${usd(borrowAmount(c))} must meet the market's minimum, and the displayed collateral factor and liquidation threshold must support borrowing a quarter of its value. If any check fails, borrow less or not at all — step 2's supply stands alone. Then borrow ${usd(borrowAmount(c))} and redeposit it in the same market; if the market refuses it, hold them in the wallet. Interest at an assumed 6% a year (the snapshot carries no rate) comes to about ${usd2(borrowInterest(c))} over the ${c.hold}-day hold, from step 1's reserve. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes.`,
    cadence: () =>
      `read the health the market shows for the collateral and compare it with the liquidation band`,
    unwind: (c) =>
      `At the end of the hold, exit in this order: first withdraw the redeposited borrowed asset from step 3 (if it was redeposited), then repay the borrow in full if one was taken — the interest accrued is paid from the reserve set aside in step 1, topped up from the wallet's remaining fee money if the real bill passes the reserve — and only then withdraw the collateral from step 2 to your wallet. Never withdraw collateral while a borrow is still open against it. Cost: 3 transactions, about ${usd2(3 * c.gas)} in network fees. Time: about 20 minutes.`,
  },
  cdp: {
    split: false,
    txAct1: 2,
    txAct2: 1,
    txWeekly: 0,
    txWeeklyFixed: 1,
    txUnwind: 2,
    charges: (c) => borrowInterest(c),
    reserve: (c) => ({
      amount: Math.max(1, Math.ceil(borrowInterest(c) * 1.5)),
      purpose: "the debt's stability fee",
    }),
    act1: (c) =>
      `Deposit the full ${usd(c.budget)} as collateral in ${c.name}'s main vault type on ${c.chain} — the collateral type the protocol itself lists first. The step is complete when the vault shows the full amount as its collateral. Cost: 2 transactions (the approval and the deposit), about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes.`,
    act2: (c) =>
      `Check the vault's page: the collateral must be drawable, ${usd(borrowAmount(c))} must meet its minimum, and the displayed collateral ratio and liquidation threshold must support drawing a quarter of its value. If any check fails, draw less or not at all — step 2's deposit stands alone. Then draw ${usd(borrowAmount(c))} and hold it in the wallet, unredeposited — no destination market for it exists. The debt accrues a stability fee — at an assumed 6% a year (the snapshot carries no rate), about ${usd2(borrowInterest(c))} over the ${c.hold}-day hold, met by step 1's reserve. Cost: 1 transaction, about ${usd2(c.gas)} in network fees. Time: about 10 minutes.`,
    cadence: () =>
      `read the vault's collateral ratio and compare it with the liquidation band`,
    unwind: (c) =>
      `At the end of the hold, repay the debt from step 3 in full from the wallet (if no draw was made, there is nothing to repay) — the drawn funds are still there, and the stability fee accrued is paid from the reserve set aside in step 1 — then withdraw the collateral from step 2 to your wallet. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes.`,
  },
  staking: {
    split: false,
    txAct1: 2,
    txAct2: 1,
    txWeekly: 1,
    txWeeklyFixed: 0,
    txUnwind: 2,
    act1: (c) =>
      `Stake the full ${usd(c.budget)} through ${c.name} on ${c.chain}, picking the default validator set or pool the protocol offers a first-time staker. The step is complete when the receipt or shares it issues show in the wallet. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes.`,
    act2: (c) =>
      `Set the term on the stake from step 2: choose the longest lock or delegation term on offer whose end date still falls inside this plan's ${c.hold}-day activity period. If the shortest term runs past day ${c.hold}, either take it knowing recovery waits for that end date plus any unbonding after it, on a date this snapshot does not give, or stake with no lock at all; never let a lock move the plan's end date by accident. If ${c.name} offers no lock or term, this step is already done. Cost: 1 transaction budgeted (about ${usd2(c.gas)}), spent only where the term is set separately. Time: about 10 minutes.`,
    cadence: () =>
      `claim any rewards the stake has paid and restake them into the same position; in a week with none paid there is nothing to claim and that week's budgeted transaction goes unspent`,
    unwind: (c) =>
      `Exit in the order the position allows. The activity period ends on day ${c.hold}; if step 3 set a lock, the unstake cannot be requested until that lock expires; then request the unstake, wait out the unbonding period ${c.name} sets, and withdraw the released funds to your wallet. The earliest recovery is the later of day ${c.hold} and the lock's end, plus the unbonding after it — and since neither length is in this snapshot, where either applies the recovery date is unknown. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes of work, plus the waits.`,
  },
  bridge: {
    split: false,
    txAct1: 2,
    txAct2: 2,
    txWeekly: 2,
    txWeeklyFixed: 0,
    txUnwind: 2,
    charges: (c) =>
      round2(
        bridgeCharge(c.budget) +
          bridgeCharge(bridgeBack(c)) +
          bridgeSwapCharge(c) +
          bridgeCharge(20) * c.weeks +
          bridgeCharge(c.budget - bridgeBack(c)),
      ),
    costNote: (c) =>
      `Far-chain transactions are priced at ${c.chain}'s per-transaction estimate; the far chain's real fee will differ.`,
    weeklyExtra: (c) =>
      `The two transfers cross $20 a week in all; the bridge's charges on them are estimated at ${usd2(bridgeCharge(20))} a week, ${usd2(round2(bridgeCharge(20) * c.weeks))} across the hold.`,
    act1: (c) =>
      `Bridge the full ${usd(c.budget)} across ${c.name} from ${c.chain} to the far chain it serves most, using the protocol's own route rather than an aggregator, so the crossing is recorded by ${c.name} itself. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees, plus the bridge's own charge, estimated at ${usd2(bridgeCharge(c.budget))} (0.15% of the amount crossed; if the quoted charge passes 1% of the amount, do not cross — take the next route ${c.name} serves instead). Time: about 20 minutes, most of it waiting for the crossing to settle.`,
    act2: (c) =>
      `On the far chain, swap ${usd(bridgeBack(c))} of the funds into its working asset, then bridge that amount back over the same route, so both directions carry traffic; the rest stays on the far chain until step 8. The swap is priced apart from the bridge's charges: a fee-and-slippage allowance estimated at ${usd2(bridgeSwapCharge(c))} (0.5% of the amount). If the quoted fee and price impact pass ${usd2(bridgeSwapCeiling(c))} (1%), skip the swap and bridge back unswapped; the crossing counts either way. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees, plus the bridge's charge on the return crossing, estimated at ${usd2(bridgeCharge(bridgeBack(c)))}. Time: about 20 minutes.`,
    cadence: () => `send one small transfer of $10 each way across the route, so both directions stay in regular use`,
    unwind: (c) =>
      `At the end of the hold, bridge what remains on the far chain — about ${usd(c.budget - bridgeBack(c))} — back across ${c.name} to ${c.chain} and withdraw it to your wallet, keeping the crossing receipts with your log. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees, plus the bridge's charge on the return crossing, estimated at ${usd2(bridgeCharge(c.budget - bridgeBack(c)))}. Time: about 25 minutes.`,
  },
  trading: {
    split: true,
    txAct1: 3,
    txAct2: 1,
    txWeekly: 0,
    txWeeklyFixed: 0,
    txUnwind: 2,
    charges: (c) => 2 * round2(0.0015 * c.first),
    reserve: (c) => ({
      amount: Math.max(1, Math.round(0.02 * c.first)),
      purpose: 'funding charges on the position',
    }),
    weeklyExtra: (c) =>
      `Funding is charged by the venue at a rate this snapshot does not carry; where step 2 opened a position, it is paid out of the reserve set aside in step 1, and if the funding paid reaches that reserve, close the position under step 8 early rather than feed it more.`,
    act1: (c) =>
      `Read ${c.name}'s margin and loss rules first: they, not position size, set what a losing position owes, and the snapshot does not carry them. If losses can exceed the margin, shrink or skip it; a skip ends the plan — the budget stays in the wallet, and steps 3 to 5 and 8 stand down. Otherwise deposit ${usd(c.first)} as margin on ${c.chain} and open one position in its main market at that size or less — no leverage past the margin, no offsetting pair. Cost: 3 transactions, about ${usd2(3 * c.gas)} in network fees, plus venue charges estimated at ${usd2(round2(0.0015 * c.first))} (0.05% fee plus 0.1% slippage). Time: about 25 minutes.`,
    act2: (c) =>
      `If step 2 opened the position, deposit the remaining ${usd(c.rest)} into the same margin account as a buffer and leave it uncommitted: it absorbs a margin call without new funds arriving, and step 8 withdraws it untouched if the hold runs clean. If step 2 skipped the position, deposit nothing — the ${usd(c.rest)} stays in the wallet, and this step's budgeted transaction goes unspent. Cost: 1 transaction, about ${usd2(c.gas)} in network fees. Time: about 10 minutes.`,
    cadence: () =>
      `if step 2 opened a position, read its margin health and add up the funding it has paid so far; if step 2 skipped it, there is nothing to check`,
    holdLine: () =>
      `The hold keeps step 2's position in place throughout — or, if step 2 skipped it, the budget untouched in the wallet; whether a launch counts such a position is the protocol's own rule, which the snapshot does not carry.`,
    unwind: (c) =>
      `At the end of the hold, if step 2 opened a position, close it in one order and withdraw the whole margin balance, buffer included. If funding or losses have eaten into the buffer, the amount withdrawn is whatever the account shows — the plan never adds funds at the exit. If step 2 skipped the position, there is nothing to close or withdraw, and this step's transactions and charges go unspent. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees, plus venue charges estimated at ${usd2(round2(0.0015 * c.first))} on the close (the same fee and slippage estimates as step 2). Time: about 20 minutes.`,
  },
  vault: {
    split: false,
    txAct1: 2,
    txAct2: 2,
    txWeekly: 0,
    txWeeklyFixed: 0,
    txUnwind: 2,
    costNote: () =>
      `The vault's own deposit or withdrawal fee, if it charges one, is not in this snapshot; the plan proceeds only where a quoted fee is $5 or less.`,
    act1: (c) =>
      `Deposit the full ${usd(c.budget)} into ${c.name}'s flagship vault or strategy on ${c.chain} and take the vault shares it issues; the deposit itself is the activity this plan is built on. The step is complete when the wallet holds the shares. Cost: 2 transactions (the approval and the deposit), about ${usd2(2 * c.gas)} in network fees. Time: about 10 minutes.`,
    act2: (c) =>
      `How ${c.name}'s vault pays yield decides this step. If it compounds internally, the step is read-only and spends nothing. If it pays yield out separately, claim and redeposit it: record the claimed amount and the shares it mints at the displayed rate — the first in the asset, the second in shares. The step completes when the deposit confirms and the share balance has risen by the minted shares. No claimable balance, no transaction; neither feature, and step 2's deposit stands alone. Cost: up to 2 transactions budgeted, about ${usd2(2 * c.gas)} in network fees. Time: about 10 minutes.`,
    cadence: () =>
      `check the vault's share price against the deposit value and leave the deposit as it is unless the price has fallen behind`,
    unwind: (c) =>
      `At the end of the hold, withdraw the deposit and its earnings, starting in good time if the vault runs a queue or a notice period: the queue's length is the vault's own and is not in this snapshot, so the earliest recovery date is the end of the hold plus any queue that applies. If the vault quotes a withdrawal fee above $5, leave the deposit in and reassess rather than pay it blind. Cost: 2 transactions budgeted (the withdrawal request and the claim after any queue), about ${usd2(2 * c.gas)} in network fees; a vault with instant withdrawals spends 1. Time: about 15 minutes, plus any queue.`,
  },
  rwa: {
    split: false,
    txAct1: 2,
    txAct2: 0,
    txWeekly: 0,
    txWeeklyFixed: 0,
    txUnwind: 1,
    act1: (c) =>
      `Complete ${c.name}'s onboarding on ${c.chain} — identity checks included where the issuer requires them — and buy in with the full ${usd(c.budget)}, taking the tokenised position it issues. The issuer's onboarding charge, if it makes one, is not in this snapshot: proceed only if it is quoted at $10 or less. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees, plus that charge if it applies. Time: about 40 minutes, longer if the issuer reviews documents by hand.`,
    act2: (c) =>
      `Register the holding for the issuer's distributions and statements, and record the position's identifier in your log; this step spends no new budget, it makes sure the holding from step 2 is fully on the issuer's books. Cost: no transaction and no network fee. Time: about 10 minutes.`,
    cadence: () => `check the issuer's distribution calendar and confirm the holding still shows as registered`,
    unwind: (c) =>
      `Redemption runs on the issuer's timetable, not the plan's: redeem through ${c.name}'s own redemption window if one is open at the end of the hold, or hold the position to its maturity; never sell it on an unofficial venue. The redemption charge, if any, is not in this snapshot — proceed only if quoted at $10 or less. Earliest capital recovery is therefore unknown: the end of the hold at best, maturity at worst. Cost: 1 transaction, about ${usd2(c.gas)} in network fees, plus that charge if it applies. Time: about 20 minutes when a window is open.`,
  },
  general: {
    split: false,
    txAct1: 2,
    txAct2: 1,
    txWeekly: 1,
    txWeeklyFixed: 0,
    txUnwind: 2,
    step1Extra: (c) =>
      `Of the budget, ${usd(generalInitial(c))} goes in at step 2 and ${usd(generalHeld(c))} stays in the wallet — ${usd(GENERAL_ACT2_DEPOSIT)} for step 3's deposit, ${usd(GENERAL_WEEKLY_DEPOSIT)} for each weekly repeat — so every later deposit is already funded.`,
    act1: (c) =>
      `Put ${usd(generalInitial(c))} of the budget to work in ${c.name}'s core product on ${c.chain} — the deposit, pool or account the protocol itself leads with; the rest stays in the wallet, held back by step 1 for the later deposits. The step is complete when whatever receipt, share or balance it issues shows in the wallet. Any fee ${c.name} itself quotes for an action is not in this snapshot: skip any single action quoted above $5 in product fees. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 20 minutes.`,
    act2: (c) =>
      `Use step 2's position in a second way ${c.name} offers its holders — the first it supports: renew or extend it, vote with it where the product takes votes from holders, or deposit the ${usd(GENERAL_ACT2_DEPOSIT)} step 1 held back for this step. Complete when the product's own page shows the change: a new term, a recorded vote, or a higher balance. If it supports none of the three, skip this step and leave the ${usd(GENERAL_ACT2_DEPOSIT)} in the wallet; step 4's weekly use carries the plan. Cost: 1 transaction budgeted, about ${usd2(c.gas)} in network fees. Time: about 15 minutes.`,
    cadence: (c) =>
      `repeat the core action once at ${usd(GENERAL_WEEKLY_DEPOSIT)}, paid from the weekly amount step 1 held back; if the core action takes no money — a vote, a check-in — spend nothing that week and leave that week's ${usd(GENERAL_WEEKLY_DEPOSIT)} in the wallet`,
    unwind: (c) =>
      `At the end of the hold, withdraw the position from ${c.name} back to your wallet in the reverse order of the steps that built it, and keep the withdrawal receipt with your log. If step 3 renewed or extended the position, request the exit no earlier than the later of day ${c.hold} and that term's end, then complete any required withdrawal, unbonding or queue: the earliest recovery is that later date plus the applicable exit wait, and it is unknown wherever a required date or duration is unknown. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 20 minutes.`,
  },
};

/**
 * The eight-step farm plan for one protocol, derived from its category family,
 * its first chain, its TVL capital tier and its listing age. Every step states
 * its own budgeted transaction count and network fees; step 1's totals are
 * those statements added up, nothing else. The dashboard recomputes these very
 * steps from the same inputs, so page and board never disagree.
 */
export function farmPlan(input: PlanInputs): string[] {
  const family = FAMILIES[familyOf(input.category)];
  const budget = budgetFor(input.tvl_usd);
  const hold = holdFor(input.ageDays);
  const weeks = Math.floor(hold / 7);
  const gas = gasFor(input.chain);
  const days: string[] = [];
  for (let w = 1; w <= weeks; w++) days.push(String(7 * w));
  const daysText =
    days.length > 1 ? `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]!}` : days[0]!;
  const ctx: PlanCtx = {
    name: input.name,
    chain: input.chain,
    budget,
    first: family.split ? Math.round(budget * 0.7) : budget,
    rest: family.split ? budget - Math.round(budget * 0.7) : 0,
    gas,
    hold,
    weeks,
    daysText,
  };
  const weeklyTx = family.txWeekly * weeks + family.txWeeklyFixed;
  const totalTx = 1 + family.txAct1 + family.txAct2 + weeklyTx + 1 + family.txUnwind;
  const totalGas = round2(gas * totalTx);
  const charges = family.charges ? family.charges(ctx) : 0;
  const reserve = family.reserve ? family.reserve(ctx) : null;

  const reserveText = reserve ? `, plus a ${usd(reserve.amount)} reserve for ${reserve.purpose}` : '';
  const chargeText =
    charges > 0
      ? ` Plus about ${usd2(charges)} of estimated non-network charges, itemised where they fall.`
      : '';
  const noteText = family.costNote ? ` ${family.costNote(ctx)}` : '';
  const allocText = family.step1Extra ? ` ${family.step1Extra(ctx)}` : '';

  let weeklyCost: string;
  if (family.txWeekly === 0 && family.txWeeklyFixed === 0) {
    weeklyCost = 'Cost: nothing — the check is read-only, with no transaction and no network fee.';
  } else if (family.txWeekly === 0) {
    weeklyCost = `Cost: nothing for the checks themselves — they are read-only; up to ${family.txWeeklyFixed} adjustment transaction${family.txWeeklyFixed === 1 ? '' : 's'} are budgeted across the hold if they are needed, about ${usd2(round2(gas * family.txWeeklyFixed))} in network fees in all.`;
  } else {
    weeklyCost = `Cost: ${family.txWeekly} transaction${family.txWeekly === 1 ? '' : 's'} a visit, about ${usd2(round2(gas * family.txWeekly))} a visit and ${usd2(round2(gas * family.txWeekly * weeks))} across the hold.`;
  }
  const weeklyExtra = family.weeklyExtra ? ` ${family.weeklyExtra(ctx)}` : '';

  return [
    `Set up a fresh wallet on ${ctx.chain} and fund it with this plan's ${usd(budget)} working budget plus about ${usd2(totalGas)} for network fees${reserveText}. The budget is principal, not a cost. Budgeted load: ${totalTx} transactions and about ${usd2(totalGas)} of network fees over ${hold} days — the steps' own counts add up to exactly these.${chargeText}${noteText}${allocText} Cost: one funding transfer, about ${usd2(gas)} (1 transaction). Time: about 20 minutes.`,
    family.act1(ctx),
    family.act2(ctx),
    `Weekly upkeep, on days ${daysText} (${weeks} visits): ${family.cadence(ctx)}.${weeklyExtra} ${weeklyCost} Time: about 15 minutes a visit.`,
    `Then hold the position steady to day ${hold}, the end of the activity period. ${input.name}'s listing age at the snapshot date is ${agePhrase(input.ageDays, input.ageKnown)} and the snapshot records no token for it at that date; nothing in the record covers the interval in between, so the age is a listing-age proxy, not a proven tokenless history. ${family.holdLine ? family.holdLine(ctx) : `The hold keeps one real position in place throughout; whether a launch counts such a position is the protocol's own rule, which the snapshot does not carry.`} Cost: nothing beyond step 4. Time: ${hold} days in all.`,
    `If a launch or claim is announced, take the link only from ${input.name}'s own announcement and check the contract address against the one the protocol publishes before signing anything; never sign a claim sent by direct message. Cost: nothing to check; 1 transaction (about ${usd2(gas)}) is budgeted if a real claim opens, and goes unspent if none does. Time: about 15 minutes.`,
    `Keep a dated log of every transaction in this plan — the hash, the amount and the balance the screen showed — in a spreadsheet or a notebook file. The log is the record of the work if the position is ever questioned. Cost: nothing. Time: about 5 minutes per transaction, ${totalTx} entries in all if every budgeted transaction is spent.`,
    family.unwind(ctx),
  ];
}
