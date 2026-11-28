'use strict';

/* Token Launch Radar — page logic.
 *
 * The first half is the farm-plan derivation, the same one the program's
 * lib/model.ts runs: given a protocol's category, first chain, TVL and age
 * it rebuilds the eight steps board.json carries, so the plan a reader sees
 * here is the plan the board filed. The second half renders the board, the
 * detail view for every protocol, and the live set, from ../data.js. */

function familyOf(category) {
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

var GAS_BY_CHAIN = {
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

function gasFor(chain) {
  return Object.prototype.hasOwnProperty.call(GAS_BY_CHAIN, chain) ? GAS_BY_CHAIN[chain] : 0.35;
}

function budgetFor(tvl) {
  if (tvl >= 250000000) return 250;
  if (tvl >= 50000000) return 150;
  return 100;
}

function holdFor(ageDays) {
  if (ageDays >= 1500) return 30;
  if (ageDays >= 900) return 40;
  if (ageDays >= 400) return 50;
  return 60;
}

function usd(n) {
  return '$' + n;
}

function usd2(n) {
  return '$' + n.toFixed(2);
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/* How the plan speaks of a listing age: a proxy, never a proven history. */
function agePhrase(days, known) {
  if (!known) return 'unknown — no listing date in the snapshot; 365 days assumed';
  if (days >= 365) {
    var years = Math.round((days / 365) * 10) / 10;
    return 'about ' + years + ' years';
  }
  return 'about ' + days + ' days';
}

/* The amount a lending-family plan borrows against its collateral: a quarter of its value. */
function borrowAmount(c) {
  return Math.round(c.budget * 0.25);
}

/* Interest on the borrow over the hold at an assumed 6% a year (the snapshot carries no rate). */
function borrowInterest(c) {
  return round2((borrowAmount(c) * 0.06 * c.hold) / 365);
}

/* The bridge family's charge on one crossing, at an assumed 0.15% of the amount crossed. */
function bridgeCharge(amount) {
  return round2(0.0015 * amount);
}

/* The amount a bridge plan sends back in step 3 and holds on the far chain until the exit. */
function bridgeBack(c) {
  return Math.round(c.budget * 0.1);
}

/* The bridge plan's allowance for its step-3 swap: 0.5% of the amount swapped, fee and slippage. */
function bridgeSwapCharge(c) {
  return round2(0.005 * bridgeBack(c));
}

/* The quote ceiling on that swap: if the quoted fee and price impact pass 1% of the amount, the swap is skipped. */
function bridgeSwapCeiling(c) {
  return round2(0.01 * bridgeBack(c));
}

/* The general plan's second-action deposit, held back out of the budget by step 1. */
var GENERAL_ACT2_DEPOSIT = 10;

/* What each of the general plan's weekly repeats spends, likewise held back by step 1. */
var GENERAL_WEEKLY_DEPOSIT = 5;

/* The principal step 1 holds back for the general plan's later deposits. */
function generalHeld(c) {
  return GENERAL_ACT2_DEPOSIT + GENERAL_WEEKLY_DEPOSIT * c.weeks;
}

/* The general plan's initial deposit: the budget less what step 1 holds back, so the deposits sum to the budget. */
function generalInitial(c) {
  return c.budget - generalHeld(c);
}

var FAMILIES = {
  liquidity: {
    split: true,
    txAct1: 3,
    txAct2: 2,
    txWeekly: 3,
    txWeeklyFixed: 0,
    txUnwind: 3,
    charges: function (c) {
      return 2 * round2(0.005 * Math.round(c.budget / 2));
    },
    act1: function (c) {
      var swapped = Math.round(c.budget / 2);
      return `Swap ${usd(swapped)} of the budget into the pair's second asset, approve it, and add ${usd(c.first)} of liquidity in all to ${c.name}'s busiest pool on ${c.chain}. In a concentrated-liquidity pool, open the position across the active range around the current price; in a full-range pool, add across the whole range. The step is complete when the position receipt shows in the wallet with ${usd(c.first)} deposited. Cost: 3 transactions, about ${usd2(3 * c.gas)} in network fees, plus swap charges estimated at ${usd2(round2(0.005 * swapped))} (0.5% of the amount swapped, covering the pool's fee and slippage). Time: about 30 minutes.`;
    },
    act2: function (c) {
      return `Check the pool type first — it decides this step. If ${c.name}'s second pool takes ranged positions, add the remaining ${usd(c.rest)} in a narrower range than step 2's: it earns a larger fee share while the price stays inside, nothing outside. If it is full-range — or ${c.name} runs only one pool — add the ${usd(c.rest)} as ordinary liquidity across the whole range; no range is set. Complete when the addition confirms — a new position receipt or a higher balance on the existing position. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 20 minutes.`;
    },
    cadence: function (c) {
      return `collect a position's fees only where its pool pays them out separately (one transaction per position), and rebalance only a ranged position that has drifted out of its range — the two checks are independent, and each budgeted transaction a visit does not need goes unspent`;
    },
    unwind: function (c) {
      var swapped = Math.round(c.budget / 2);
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
    charges: function (c) {
      return borrowInterest(c);
    },
    reserve: function (c) {
      return { amount: Math.max(1, Math.ceil(borrowInterest(c) * 1.5)), purpose: "the borrow's interest" };
    },
    act1: function (c) {
      return `Supply the full ${usd(c.budget)} as collateral in ${c.name}'s main market on ${c.chain} — the market the protocol itself lists first for that asset. The step is complete when the market shows the full amount as supplied collateral. Cost: 2 transactions (the approval and the deposit), about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes.`;
    },
    act2: function (c) {
      return `Check the market's page: the collateral must be borrowable, ${usd(borrowAmount(c))} must meet the market's minimum, and the displayed collateral factor and liquidation threshold must support borrowing a quarter of its value. If any check fails, borrow less or not at all — step 2's supply stands alone. Then borrow ${usd(borrowAmount(c))} and redeposit it in the same market; if the market refuses it, hold them in the wallet. Interest at an assumed 6% a year (the snapshot carries no rate) comes to about ${usd2(borrowInterest(c))} over the ${c.hold}-day hold, from step 1's reserve. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes.`;
    },
    cadence: function () {
      return `read the health the market shows for the collateral and compare it with the liquidation band`;
    },
    unwind: function (c) {
      return `At the end of the hold, exit in this order: first withdraw the redeposited borrowed asset from step 3 (if it was redeposited), then repay the borrow in full if one was taken — the interest accrued is paid from the reserve set aside in step 1, topped up from the wallet's remaining fee money if the real bill passes the reserve — and only then withdraw the collateral from step 2 to your wallet. Never withdraw collateral while a borrow is still open against it. Cost: 3 transactions, about ${usd2(3 * c.gas)} in network fees. Time: about 20 minutes.`;
    },
  },
  cdp: {
    split: false,
    txAct1: 2,
    txAct2: 1,
    txWeekly: 0,
    txWeeklyFixed: 1,
    txUnwind: 2,
    charges: function (c) {
      return borrowInterest(c);
    },
    reserve: function (c) {
      return { amount: Math.max(1, Math.ceil(borrowInterest(c) * 1.5)), purpose: "the debt's stability fee" };
    },
    act1: function (c) {
      return `Deposit the full ${usd(c.budget)} as collateral in ${c.name}'s main vault type on ${c.chain} — the collateral type the protocol itself lists first. The step is complete when the vault shows the full amount as its collateral. Cost: 2 transactions (the approval and the deposit), about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes.`;
    },
    act2: function (c) {
      return `Check the vault's page: the collateral must be drawable, ${usd(borrowAmount(c))} must meet its minimum, and the displayed collateral ratio and liquidation threshold must support drawing a quarter of its value. If any check fails, draw less or not at all — step 2's deposit stands alone. Then draw ${usd(borrowAmount(c))} and hold it in the wallet, unredeposited — no destination market for it exists. The debt accrues a stability fee — at an assumed 6% a year (the snapshot carries no rate), about ${usd2(borrowInterest(c))} over the ${c.hold}-day hold, met by step 1's reserve. Cost: 1 transaction, about ${usd2(c.gas)} in network fees. Time: about 10 minutes.`;
    },
    cadence: function () {
      return `read the vault's collateral ratio and compare it with the liquidation band`;
    },
    unwind: function (c) {
      return `At the end of the hold, repay the debt from step 3 in full from the wallet (if no draw was made, there is nothing to repay) — the drawn funds are still there, and the stability fee accrued is paid from the reserve set aside in step 1 — then withdraw the collateral from step 2 to your wallet. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes.`;
    },
  },
  staking: {
    split: false,
    txAct1: 2,
    txAct2: 1,
    txWeekly: 1,
    txWeeklyFixed: 0,
    txUnwind: 2,
    act1: function (c) {
      return `Stake the full ${usd(c.budget)} through ${c.name} on ${c.chain}, picking the default validator set or pool the protocol offers a first-time staker. The step is complete when the receipt or shares it issues show in the wallet. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes.`;
    },
    act2: function (c) {
      return `Set the term on the stake from step 2: choose the longest lock or delegation term on offer whose end date still falls inside this plan's ${c.hold}-day activity period. If the shortest term runs past day ${c.hold}, either take it knowing recovery waits for that end date plus any unbonding after it, on a date this snapshot does not give, or stake with no lock at all; never let a lock move the plan's end date by accident. If ${c.name} offers no lock or term, this step is already done. Cost: 1 transaction budgeted (about ${usd2(c.gas)}), spent only where the term is set separately. Time: about 10 minutes.`;
    },
    cadence: function () {
      return `claim any rewards the stake has paid and restake them into the same position; in a week with none paid there is nothing to claim and that week's budgeted transaction goes unspent`;
    },
    unwind: function (c) {
      return `Exit in the order the position allows. The activity period ends on day ${c.hold}; if step 3 set a lock, the unstake cannot be requested until that lock expires; then request the unstake, wait out the unbonding period ${c.name} sets, and withdraw the released funds to your wallet. The earliest recovery is the later of day ${c.hold} and the lock's end, plus the unbonding after it — and since neither length is in this snapshot, where either applies the recovery date is unknown. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 15 minutes of work, plus the waits.`;
    },
  },
  bridge: {
    split: false,
    txAct1: 2,
    txAct2: 2,
    txWeekly: 2,
    txWeeklyFixed: 0,
    txUnwind: 2,
    charges: function (c) {
      return round2(
        bridgeCharge(c.budget) +
          bridgeCharge(bridgeBack(c)) +
          bridgeSwapCharge(c) +
          bridgeCharge(20) * c.weeks +
          bridgeCharge(c.budget - bridgeBack(c)),
      );
    },
    costNote: function (c) {
      return `Far-chain transactions are priced at ${c.chain}'s per-transaction estimate; the far chain's real fee will differ.`;
    },
    weeklyExtra: function (c) {
      return `The two transfers cross $20 a week in all; the bridge's charges on them are estimated at ${usd2(bridgeCharge(20))} a week, ${usd2(round2(bridgeCharge(20) * c.weeks))} across the hold.`;
    },
    act1: function (c) {
      return `Bridge the full ${usd(c.budget)} across ${c.name} from ${c.chain} to the far chain it serves most, using the protocol's own route rather than an aggregator, so the crossing is recorded by ${c.name} itself. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees, plus the bridge's own charge, estimated at ${usd2(bridgeCharge(c.budget))} (0.15% of the amount crossed; if the quoted charge passes 1% of the amount, do not cross — take the next route ${c.name} serves instead). Time: about 20 minutes, most of it waiting for the crossing to settle.`;
    },
    act2: function (c) {
      return `On the far chain, swap ${usd(bridgeBack(c))} of the funds into its working asset, then bridge that amount back over the same route, so both directions carry traffic; the rest stays on the far chain until step 8. The swap is priced apart from the bridge's charges: a fee-and-slippage allowance estimated at ${usd2(bridgeSwapCharge(c))} (0.5% of the amount). If the quoted fee and price impact pass ${usd2(bridgeSwapCeiling(c))} (1%), skip the swap and bridge back unswapped; the crossing counts either way. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees, plus the bridge's charge on the return crossing, estimated at ${usd2(bridgeCharge(bridgeBack(c)))}. Time: about 20 minutes.`;
    },
    cadence: function () {
      return `send one small transfer of $10 each way across the route, so both directions stay in regular use`;
    },
    unwind: function (c) {
      return `At the end of the hold, bridge what remains on the far chain — about ${usd(c.budget - bridgeBack(c))} — back across ${c.name} to ${c.chain} and withdraw it to your wallet, keeping the crossing receipts with your log. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees, plus the bridge's charge on the return crossing, estimated at ${usd2(bridgeCharge(c.budget - bridgeBack(c)))}. Time: about 25 minutes.`;
    },
  },
  trading: {
    split: true,
    txAct1: 3,
    txAct2: 1,
    txWeekly: 0,
    txWeeklyFixed: 0,
    txUnwind: 2,
    charges: function (c) {
      return 2 * round2(0.0015 * c.first);
    },
    reserve: function (c) {
      return { amount: Math.max(1, Math.round(0.02 * c.first)), purpose: 'funding charges on the position' };
    },
    weeklyExtra: function (c) {
      return `Funding is charged by the venue at a rate this snapshot does not carry; where step 2 opened a position, it is paid out of the reserve set aside in step 1, and if the funding paid reaches that reserve, close the position under step 8 early rather than feed it more.`;
    },
    act1: function (c) {
      return `Read ${c.name}'s margin and loss rules first: they, not position size, set what a losing position owes, and the snapshot does not carry them. If losses can exceed the margin, shrink or skip it; a skip ends the plan — the budget stays in the wallet, and steps 3 to 5 and 8 stand down. Otherwise deposit ${usd(c.first)} as margin on ${c.chain} and open one position in its main market at that size or less — no leverage past the margin, no offsetting pair. Cost: 3 transactions, about ${usd2(3 * c.gas)} in network fees, plus venue charges estimated at ${usd2(round2(0.0015 * c.first))} (0.05% fee plus 0.1% slippage). Time: about 25 minutes.`;
    },
    act2: function (c) {
      return `If step 2 opened the position, deposit the remaining ${usd(c.rest)} into the same margin account as a buffer and leave it uncommitted: it absorbs a margin call without new funds arriving, and step 8 withdraws it untouched if the hold runs clean. If step 2 skipped the position, deposit nothing — the ${usd(c.rest)} stays in the wallet, and this step's budgeted transaction goes unspent. Cost: 1 transaction, about ${usd2(c.gas)} in network fees. Time: about 10 minutes.`;
    },
    cadence: function () {
      return `if step 2 opened a position, read its margin health and add up the funding it has paid so far; if step 2 skipped it, there is nothing to check`;
    },
    holdLine: function () {
      return `The hold keeps step 2's position in place throughout — or, if step 2 skipped it, the budget untouched in the wallet; whether a launch counts such a position is the protocol's own rule, which the snapshot does not carry.`;
    },
    unwind: function (c) {
      return `At the end of the hold, if step 2 opened a position, close it in one order and withdraw the whole margin balance, buffer included. If funding or losses have eaten into the buffer, the amount withdrawn is whatever the account shows — the plan never adds funds at the exit. If step 2 skipped the position, there is nothing to close or withdraw, and this step's transactions and charges go unspent. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees, plus venue charges estimated at ${usd2(round2(0.0015 * c.first))} on the close (the same fee and slippage estimates as step 2). Time: about 20 minutes.`;
    },
  },
  vault: {
    split: false,
    txAct1: 2,
    txAct2: 2,
    txWeekly: 0,
    txWeeklyFixed: 0,
    txUnwind: 2,
    costNote: function () {
      return `The vault's own deposit or withdrawal fee, if it charges one, is not in this snapshot; the plan proceeds only where a quoted fee is $5 or less.`;
    },
    act1: function (c) {
      return `Deposit the full ${usd(c.budget)} into ${c.name}'s flagship vault or strategy on ${c.chain} and take the vault shares it issues; the deposit itself is the activity this plan is built on. The step is complete when the wallet holds the shares. Cost: 2 transactions (the approval and the deposit), about ${usd2(2 * c.gas)} in network fees. Time: about 10 minutes.`;
    },
    act2: function (c) {
      return `How ${c.name}'s vault pays yield decides this step. If it compounds internally, the step is read-only and spends nothing. If it pays yield out separately, claim and redeposit it: record the claimed amount and the shares it mints at the displayed rate — the first in the asset, the second in shares. The step completes when the deposit confirms and the share balance has risen by the minted shares. No claimable balance, no transaction; neither feature, and step 2's deposit stands alone. Cost: up to 2 transactions budgeted, about ${usd2(2 * c.gas)} in network fees. Time: about 10 minutes.`;
    },
    cadence: function () {
      return `check the vault's share price against the deposit value and leave the deposit as it is unless the price has fallen behind`;
    },
    unwind: function (c) {
      return `At the end of the hold, withdraw the deposit and its earnings, starting in good time if the vault runs a queue or a notice period: the queue's length is the vault's own and is not in this snapshot, so the earliest recovery date is the end of the hold plus any queue that applies. If the vault quotes a withdrawal fee above $5, leave the deposit in and reassess rather than pay it blind. Cost: 2 transactions budgeted (the withdrawal request and the claim after any queue), about ${usd2(2 * c.gas)} in network fees; a vault with instant withdrawals spends 1. Time: about 15 minutes, plus any queue.`;
    },
  },
  rwa: {
    split: false,
    txAct1: 2,
    txAct2: 0,
    txWeekly: 0,
    txWeeklyFixed: 0,
    txUnwind: 1,
    act1: function (c) {
      return `Complete ${c.name}'s onboarding on ${c.chain} — identity checks included where the issuer requires them — and buy in with the full ${usd(c.budget)}, taking the tokenised position it issues. The issuer's onboarding charge, if it makes one, is not in this snapshot: proceed only if it is quoted at $10 or less. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees, plus that charge if it applies. Time: about 40 minutes, longer if the issuer reviews documents by hand.`;
    },
    act2: function (c) {
      return `Register the holding for the issuer's distributions and statements, and record the position's identifier in your log; this step spends no new budget, it makes sure the holding from step 2 is fully on the issuer's books. Cost: no transaction and no network fee. Time: about 10 minutes.`;
    },
    cadence: function () {
      return `check the issuer's distribution calendar and confirm the holding still shows as registered`;
    },
    unwind: function (c) {
      return `Redemption runs on the issuer's timetable, not the plan's: redeem through ${c.name}'s own redemption window if one is open at the end of the hold, or hold the position to its maturity; never sell it on an unofficial venue. The redemption charge, if any, is not in this snapshot — proceed only if quoted at $10 or less. Earliest capital recovery is therefore unknown: the end of the hold at best, maturity at worst. Cost: 1 transaction, about ${usd2(c.gas)} in network fees, plus that charge if it applies. Time: about 20 minutes when a window is open.`;
    },
  },
  general: {
    split: false,
    txAct1: 2,
    txAct2: 1,
    txWeekly: 1,
    txWeeklyFixed: 0,
    txUnwind: 2,
    step1Extra: function (c) {
      return `Of the budget, ${usd(generalInitial(c))} goes in at step 2 and ${usd(generalHeld(c))} stays in the wallet — ${usd(GENERAL_ACT2_DEPOSIT)} for step 3's deposit, ${usd(GENERAL_WEEKLY_DEPOSIT)} for each weekly repeat — so every later deposit is already funded.`;
    },
    act1: function (c) {
      return `Put ${usd(generalInitial(c))} of the budget to work in ${c.name}'s core product on ${c.chain} — the deposit, pool or account the protocol itself leads with; the rest stays in the wallet, held back by step 1 for the later deposits. The step is complete when whatever receipt, share or balance it issues shows in the wallet. Any fee ${c.name} itself quotes for an action is not in this snapshot: skip any single action quoted above $5 in product fees. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 20 minutes.`;
    },
    act2: function (c) {
      return `Use step 2's position in a second way ${c.name} offers its holders — the first it supports: renew or extend it, vote with it where the product takes votes from holders, or deposit the ${usd(GENERAL_ACT2_DEPOSIT)} step 1 held back for this step. Complete when the product's own page shows the change: a new term, a recorded vote, or a higher balance. If it supports none of the three, skip this step and leave the ${usd(GENERAL_ACT2_DEPOSIT)} in the wallet; step 4's weekly use carries the plan. Cost: 1 transaction budgeted, about ${usd2(c.gas)} in network fees. Time: about 15 minutes.`;
    },
    cadence: function (c) {
      return `repeat the core action once at ${usd(GENERAL_WEEKLY_DEPOSIT)}, paid from the weekly amount step 1 held back; if the core action takes no money — a vote, a check-in — spend nothing that week and leave that week's ${usd(GENERAL_WEEKLY_DEPOSIT)} in the wallet`;
    },
    unwind: function (c) {
      return `At the end of the hold, withdraw the position from ${c.name} back to your wallet in the reverse order of the steps that built it, and keep the withdrawal receipt with your log. If step 3 renewed or extended the position, request the exit no earlier than the later of day ${c.hold} and that term's end, then complete any required withdrawal, unbonding or queue: the earliest recovery is that later date plus the applicable exit wait, and it is unknown wherever a required date or duration is unknown. Cost: 2 transactions, about ${usd2(2 * c.gas)} in network fees. Time: about 20 minutes.`;
    },
  },
};

/* The eight-step farm plan for one protocol: the same derivation, the same
   words, as the program's farmPlan in lib/model.ts. Every step states its own
   budgeted transaction count and network fees; step 1's totals are those
   statements added up, nothing else. */
function derivePlan(input) {
  var family = FAMILIES[familyOf(input.category)];
  var budget = budgetFor(input.tvl_usd);
  var hold = holdFor(input.ageDays);
  var weeks = Math.floor(hold / 7);
  var gas = gasFor(input.chain);
  var days = [];
  for (var w = 1; w <= weeks; w++) days.push(String(7 * w));
  var daysText = days.length > 1 ? days.slice(0, -1).join(', ') + ' and ' + days[days.length - 1] : days[0];
  var ctx = {
    name: input.name,
    chain: input.chain,
    budget: budget,
    first: family.split ? Math.round(budget * 0.7) : budget,
    rest: family.split ? budget - Math.round(budget * 0.7) : 0,
    gas: gas,
    hold: hold,
    weeks: weeks,
    daysText: daysText,
  };
  var weeklyTx = family.txWeekly * weeks + family.txWeeklyFixed;
  var totalTx = 1 + family.txAct1 + family.txAct2 + weeklyTx + 1 + family.txUnwind;
  var totalGas = round2(gas * totalTx);
  var charges = family.charges ? family.charges(ctx) : 0;
  var reserve = family.reserve ? family.reserve(ctx) : null;

  var reserveText = reserve ? ', plus a ' + usd(reserve.amount) + ' reserve for ' + reserve.purpose : '';
  var chargeText = charges > 0 ? ' Plus about ' + usd2(charges) + ' of estimated non-network charges, itemised where they fall.' : '';
  var noteText = family.costNote ? ' ' + family.costNote(ctx) : '';
  var allocText = family.step1Extra ? ' ' + family.step1Extra(ctx) : '';

  var weeklyCost;
  if (family.txWeekly === 0 && family.txWeeklyFixed === 0) {
    weeklyCost = 'Cost: nothing — the check is read-only, with no transaction and no network fee.';
  } else if (family.txWeekly === 0) {
    weeklyCost = 'Cost: nothing for the checks themselves — they are read-only; up to ' + family.txWeeklyFixed + ' adjustment transaction' + (family.txWeeklyFixed === 1 ? '' : 's') + ' are budgeted across the hold if they are needed, about ' + usd2(round2(gas * family.txWeeklyFixed)) + ' in network fees in all.';
  } else {
    weeklyCost = 'Cost: ' + family.txWeekly + ' transaction' + (family.txWeekly === 1 ? '' : 's') + ' a visit, about ' + usd2(round2(gas * family.txWeekly)) + ' a visit and ' + usd2(round2(gas * family.txWeekly * weeks)) + ' across the hold.';
  }
  var weeklyExtra = family.weeklyExtra ? ' ' + family.weeklyExtra(ctx) : '';

  return [
    `Set up a fresh wallet on ${ctx.chain} and fund it with this plan's ${usd(budget)} working budget plus about ${usd2(totalGas)} for network fees${reserveText}. The budget is principal, not a cost. Budgeted load: ${totalTx} transactions and about ${usd2(totalGas)} of network fees over ${hold} days — the steps' own counts add up to exactly these.${chargeText}${noteText}${allocText} Cost: one funding transfer, about ${usd2(gas)} (1 transaction). Time: about 20 minutes.`,
    family.act1(ctx),
    family.act2(ctx),
    `Weekly upkeep, on days ${daysText} (${weeks} visits): ${family.cadence(ctx)}.${weeklyExtra} ${weeklyCost} Time: about 15 minutes a visit.`,
    `Then hold the position steady to day ${hold}, the end of the activity period. ${input.name}'s listing age at the snapshot date is ${agePhrase(input.ageDays, input.ageKnown)} and the snapshot records no token for it at that date; nothing in the record covers the interval in between, so the age is a listing-age proxy, not a proven tokenless history. ${family.holdLine ? family.holdLine(ctx) : 'The hold keeps one real position in place throughout; whether a launch counts such a position is the protocol\'s own rule, which the snapshot does not carry.'} Cost: nothing beyond step 4. Time: ${hold} days in all.`,
    `If a launch or claim is announced, take the link only from ${input.name}'s own announcement and check the contract address against the one the protocol publishes before signing anything; never sign a claim sent by direct message. Cost: nothing to check; 1 transaction (about ${usd2(gas)}) is budgeted if a real claim opens, and goes unspent if none does. Time: about 15 minutes.`,
    `Keep a dated log of every transaction in this plan — the hash, the amount and the balance the screen showed — in a spreadsheet or a notebook file. The log is the record of the work if the position is ever questioned. Cost: nothing. Time: about 5 minutes per transaction, ${totalTx} entries in all if every budgeted transaction is spent.`,
    family.unwind(ctx),
  ];
}

/* ---------------------------------------------------------------- the page */

function money(n) {
  return '$' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function pct(x) {
  if (x === null || x === undefined) return '—';
  return (x > 0 ? '+' : '') + x.toFixed(2) + '%';
}

function ageLabel(days, known) {
  if (!known) return 'unknown (1y assumed)';
  if (days >= 365) return (Math.round((days / 365) * 10) / 10) + 'y';
  return days + 'd';
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

var ADMISSION_LABEL = {
  watchlist: 'Watchlist',
  strict: 'Early · strict',
  relaxed: 'Early · relaxed',
};

function initPage() {
  var R = window.RADAR;
  if (!R) return;
  var rows = R.rows;
  var bySlug = {};
  rows.forEach(function (r) {
    bySlug[r.slug] = r;
  });

  document.getElementById('stamp').innerHTML =
    'Snapshot ' + esc(R.as_of) + '<br>' + R.protocol_count + ' protocols · ' + R.watchlist_count + ' watchlist<br>' + rows.length + ' ranked · ' + R.live_count + ' already trading';

  document.getElementById('model-text').innerHTML =
    'Every row states an <b>implied value</b>: <code>TVL × sector multiple × growth × maturity × breadth</code>. ' +
    'The sector multiple is the median market-cap-to-TVL of this snapshot’s own live-token protocols in the same sector ' +
    '(the global median when a sector has fewer than three live peers), clamped to [0.05, 1.20] — priced by the snapshot’s ' +
    'own market, never by a hand-kept table. Growth reads the seven-day TVL change, maturity the protocol’s listing age ' +
    '(days since it was listed — a proxy: the snapshot records no token at its own date and shows nothing about the ' +
    'interval before it), breadth how many chains it spans. The board is all ' + R.watchlist_count + ' watchlist ' +
    'protocols plus the ' + R.early_size + ' highest-implied early protocols below the ' + money(R.floor_usd) + ' floor.';

  var catSel = document.getElementById('f-cat');
  var cats = [];
  rows.forEach(function (r) {
    var c = r.category === null ? 'Uncategorised' : r.category;
    if (cats.indexOf(c) < 0) cats.push(c);
  });
  cats.sort();
  cats.forEach(function (c) {
    var o = document.createElement('option');
    o.value = c;
    o.textContent = c;
    catSel.appendChild(o);
  });

  var state = { q: '', adm: '', cat: '', sort: 'rank', dir: 1 };

  var tbody = document.getElementById('rows');
  var count = document.getElementById('count');
  var empty = document.getElementById('empty');

  function visible() {
    var out = rows.filter(function (r) {
      if (state.adm && r.admission !== state.adm) return false;
      if (state.cat) {
        var c = r.category === null ? 'Uncategorised' : r.category;
        if (c !== state.cat) return false;
      }
      if (state.q) {
        var q = state.q.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      }
      return true;
    });
    var key = state.sort;
    var dir = state.dir;
    out.sort(function (a, b) {
      var v;
      if (key === 'rank') v = a.rank - b.rank;
      else if (key === 'implied') v = a.implied_value_usd - b.implied_value_usd;
      else if (key === 'tvl') v = a.tvl_usd - b.tvl_usd;
      else if (key === 'age') v = a.age_days - b.age_days;
      else if (key === 'name') v = a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
      else if (key === 'change') {
        var ca = a.change_7d === null ? -Infinity : a.change_7d;
        var cb = b.change_7d === null ? -Infinity : b.change_7d;
        v = ca - cb;
      } else v = 0;
      if (v === 0) v = a.rank - b.rank;
      return v * dir;
    });
    return out;
  }

  function render() {
    var list = visible();
    count.textContent = list.length + ' of ' + rows.length + ' rows';
    empty.hidden = list.length > 0;
    tbody.innerHTML = list
      .map(function (r) {
        var chg = r.change_7d === null ? '' : r.change_7d > 0 ? ' class="num up"' : r.change_7d < 0 ? ' class="num down"' : ' class="num"';
        return (
          '<tr data-slug="' + esc(r.slug) + '">' +
          '<td class="num">' + r.rank + '</td>' +
          '<td><span class="name">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) + '</span></td>' +
          '<td>' + esc(r.category === null ? '—' : r.category) + '</td>' +
          '<td class="num">' + money(r.tvl_usd) + '</td>' +
          '<td' + chg + '>' + pct(r.change_7d) + '</td>' +
          '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
          '<td><span class="badge ' + r.admission + '">' + ADMISSION_LABEL[r.admission] + '</span></td>' +
          '<td><span class="plan-link">Plan →</span></td>' +
          '</tr>'
        );
      })
      .join('');
  }

  tbody.addEventListener('click', function (ev) {
    var tr = ev.target.closest('tr[data-slug]');
    if (tr) location.hash = '#/p/' + tr.getAttribute('data-slug');
  });

  document.getElementById('q').addEventListener('input', function (ev) {
    state.q = ev.target.value;
    render();
  });
  document.getElementById('f-adm').addEventListener('change', function (ev) {
    state.adm = ev.target.value;
    render();
  });
  catSel.addEventListener('change', function (ev) {
    state.cat = ev.target.value;
    render();
  });
  var dirBtn = document.getElementById('dir');
  function syncDir() {
    dirBtn.textContent = state.dir === 1 ? '↑ Asc' : '↓ Desc';
  }
  document.getElementById('sort').addEventListener('change', function (ev) {
    state.sort = ev.target.value;
    state.dir = state.sort === 'rank' || state.sort === 'name' ? 1 : -1;
    syncDir();
    render();
  });
  dirBtn.addEventListener('click', function () {
    state.dir = -state.dir;
    syncDir();
    render();
  });

  var detail = document.getElementById('detail');

  function openDetail(r) {
    var m = r.model;
    var plan = derivePlan({
      name: r.name,
      category: r.category,
      chain: r.chains.length > 0 ? r.chains[0] : 'Ethereum',
      tvl_usd: r.tvl_usd,
      ageDays: r.age_days,
      ageKnown: r.age_known,
    });
    var sectorLine = m.sector_fallback
      ? 'Sector multiple ×' + m.sector_multiple.toFixed(4) + ' — only ' + m.sector_peers + ' live-token peer' + (m.sector_peers === 1 ? '' : 's') + ' in this sector (the model needs 3), so the global median across the snapshot’s live-token protocols stands in; its unclamped value is ×' + m.sector_multiple_raw.toFixed(4) + '.'
      : 'Sector multiple ×' + m.sector_multiple.toFixed(4) + ' — the median market-cap-to-TVL of the ' + m.sector_peers + ' live-token protocols in this sector, before clamping ×' + m.sector_multiple_raw.toFixed(4) + ' (clamped to [0.05, 1.20]).';
    detail.innerHTML =
      '<button type="button" class="back" id="back">← Back to the board</button>' +
      '<h2>' + esc(r.name) + ' <span class="badge ' + r.admission + '">' + ADMISSION_LABEL[r.admission] + '</span></h2>' +
      '<p class="sub">' + esc(r.slug) + ' · ' + esc(r.category === null ? 'Uncategorised' : r.category) + ' · records no token on its DefiLlama record</p>' +
      '<div class="grid">' +
      '<div><b>Rank</b><span>#' + r.rank + ' of ' + rows.length + '</span></div>' +
      '<div><b>Implied value</b><span>' + money(r.implied_value_usd) + '</span></div>' +
      '<div><b>TVL</b><span>' + money(r.tvl_usd) + '</span></div>' +
      '<div><b>7-day change</b><span>' + pct(r.change_7d) + '</span></div>' +
      '<div><b>Listing age</b><span>' + ageLabel(r.age_days, r.age_known) + '</span></div>' +
      '<div><b>Chains</b><span>' + r.chains.length + '</span></div>' +
      '</div>' +
      '<h3>Why this value</h3>' +
      '<p class="fine">' + esc(sectorLine) + '</p>' +
      '<p class="fine">Growth ×' + m.growth_factor.toFixed(4) + ' from the seven-day TVL change of ' + pct(r.change_7d) + '. ' +
      'Maturity ×' + m.maturity_factor.toFixed(4) + ' from a listing age of ' + r.age_days + ' days (days since listing; the snapshot records no token at its date, and the interval before it is not in the data)' + (r.age_known ? '' : ' (listing date not reported; 365 days assumed)') + '. ' +
      'Breadth ×' + m.breadth_factor.toFixed(4) + ' from ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + '.</p>' +
      '<p class="chains">Chains: ' + esc(r.chains.join(', ')) + '</p>' +
      '<h3>How to farm it — the plan the board filed</h3>' +
      '<ol>' + plan.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
    detail.hidden = false;
    document.body.classList.add('detail-open');
    document.getElementById('back').addEventListener('click', function () {
      history.pushState(null, '', location.pathname + location.search);
      detail.hidden = true;
      document.body.classList.remove('detail-open');
    });
    window.scrollTo(0, 0);
  }

  function route() {
    var h = location.hash;
    if (h.indexOf('#/p/') === 0) {
      var r = bySlug[h.slice(4)];
      if (r) {
        openDetail(r);
        return;
      }
    }
    if (h === '#/watchlist') {
      state.adm = 'watchlist';
      document.getElementById('f-adm').value = 'watchlist';
      render();
    }
    detail.hidden = true;
    document.body.classList.remove('detail-open');
  }
  window.addEventListener('hashchange', route);

  var liveBody = document.getElementById('live-rows');
  document.getElementById('live-note').textContent =
    R.live_count + ' protocols in the snapshot record a token with a market value of its own. They are not launches to farm, so the board leaves them out; the ' + R.live.length + ' largest are shown here at the market’s own value — the same figures the sector multiples are priced from.';
  liveBody.innerHTML = R.live
    .map(function (p) {
      return (
        '<tr><td><span class="name">' + esc(p.name) + '</span><br><span class="slug">' + esc(p.slug) + '</span></td>' +
        '<td>' + esc(p.symbol === null ? '—' : p.symbol) + '</td>' +
        '<td>' + esc(p.category === null ? '—' : p.category) + '</td>' +
        '<td class="num">' + money(p.tvl_usd) + '</td>' +
        '<td class="num">' + money(p.mcap_usd) + '</td></tr>'
      );
    })
    .join('');

  syncDir();
  render();
  route();
}

if (typeof document !== 'undefined' && document.getElementById('rows')) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}
