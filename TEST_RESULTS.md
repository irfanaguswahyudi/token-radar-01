# TEST_RESULTS — token-radar-01 rebuild (radar-2)

All results below are from real runs of this package on this machine
(Node v24.22.1; the entry targets the Node 22 runtime and uses only erasable
TypeScript and the standard library). Snapshot: the kit's sealed
`input/snapshot.json` (758 protocols, watchlist 40, as_of 2026-11-14).

## The program runs

```
$ node main.ts --input <kit>/input/snapshot.json --output <out>
token radar: 758 protocols, 40 on the watchlist, 200 rows on the board (160 early, 128 live-token protocols set aside)
token radar: wrote board.json, data.js, dashboard/ (3 files), screenshots/ (3 images), dossier.json
```

The board's 160 early rows are 138 admitted by the strict launch-candidate
rule and 22 relaxed fills — the strict pool below the floor holds only 138
protocols on this snapshot, so the fill the brief provides for is exercised
and every such row is marked `relaxed`. The strict rule excludes bridged
products by name as documented (`wrapped|staked|staking|bridged`); on this
snapshot no protocol's name contains "bridged", so the rule changes no row
here — the implemented rule is the documented one.

## Determinism

Two consecutive runs into separate directories, compared recursively:

```
$ node main.ts --input <kit>/input/snapshot.json --output final1
$ node main.ts --input <kit>/input/snapshot.json --output final2
$ diff -r final1 final2
(no output)
DETERMINISM: byte-identical
```

board.json, data.js, dashboard/, screenshots/ and dossier.json are all
byte-identical across runs. The model reads no clock and no randomness; the
only date it uses is the snapshot's own `as_of`.

## The gate, restated and run

The kit's own `grade-local` cannot grade this competition from the published
kit — running it answers: "token-radar-01 is a program/v1 competition: its
scorer and reference data are not published in the kit, so the house grades
it from its competition directory". The seven gate rows were therefore
restated from competition.yaml ("The gate") and run against the program's
output by an independent checker:

```
PASS  dashboard_files — 3 files, 49823 bytes, index+css+js present, no network address anywhere in the source
PASS  board_file — 200 rows, 812866 bytes, every slug one of the snapshot's protocols
PASS  sorted_by_value — ranks exactly 1..200, implied value never rises as rank ascends, values not all equal
PASS  coverage — all 40 watchlist slugs present; 160 rows outside the watchlist (60 required)
PASS  farm_steps — every row: 8 steps, each 20..600 chars once trimmed
PASS  screenshots — 1-board.png 246694B 1440x900; 2-detail.png 268128B 1440x900; 3-filtered.png 247416B 1440x900
PASS  dossier_matches — recomputed buildDossier equals the filed dossier.json; dossier is 1068105 bytes (cap 1.5 MiB)
PASS  dossier_text_complete — dossier text is 50089 of 65536 bytes; every dashboard source file is shown whole, nothing cut
```

Notes on the rows:

- **dashboard_files** — 3 files (index.html 3,318 B, app.css 5,801 B,
  app.js 40,704 B), far inside 400 files / 4 MiB. The no-network rule was
  checked in its strong form: the dashboard sources contain no `http://` or
  `https://` anywhere at all, in any context.
- **board_file** — 200 rows inside 100..4000; 812,866 bytes inside 8 MiB.
  Farm steps measure 255–596 characters trimmed across all 1,600 steps.
- **screenshots** — each is a whole PNG (IEND verified), 241–262 KiB, inside
  the 512 KiB cap; long side 1440 at the cap, short side 900 above the 800
  floor. Taken with chrome-headless-shell from the dashboard the program
  itself generated, at 1440×900: the board, the rank-1 protocol's detail
  view (Steakhouse Financial), and the board filtered to the watchlist
  (the page reports "40 of 200 rows"). All three were read back and checked
  by eye: the board renders with the listing-age proxy wording, the detail
  view shows the "Listing age" label and the current plan (its step 3 is
  the corrected vault wording below), the filtered view shows the 40
  watchlist rows.
- **dossier** — 1,068,105 bytes, inside the 1.5 MiB cap; the text is 50,089
  of the 65,536 bytes allowed, so the judge reads every dashboard source
  file whole — nothing is cut.

## Dashboard ↔ board agreement

The dashboard recomputes every farm plan from the same derivation the
program runs (its own copy of the derivation in app.js, fed by data.js).
Verified by loading app.js without a DOM and comparing its output against
board.json for every row:

```
plan agreement: 200/200 rows identical
```

The detail view's figures were also checked against the board by eye from
the screenshots: rank 1, Steakhouse Financial — implied $557,351,909, TVL
$2,753,981,495, −2.19% over seven days, sector multiple ×0.2138 via the
global fallback (1 live-token peer in Risk Curators, unclamped ×0.2138),
growth ×0.9694, maturity ×0.8537 (543 days), breadth ×1.1439 (11 chains).

## Plan accounting, verified from the texts

Each plan's step 1 states a budgeted transaction count, a total network
fee and (where the family has them) a total of estimated non-network
charges. An independent checker parses the eight step texts of every row
and adds up what the steps themselves state — per-step transaction counts,
per-step network fees, the weekly step's across-the-hold figure, and every
itemised charge — and compares the sums with step 1's totals:

```
accounting: all 200 rows reconcile (tx, gas, charges)
```

Spot-checked by hand, in full:

- **Upshift (vault, Ethereum, 50-day hold)** — transactions
  1+2+2+0+0+1+0+2 = 8; fees $3.80+$7.60+$7.60+$0+$0+$3.80+$0+$7.60 =
  $30.40 — step 1 states 8 and $30.40. The weekly step is a read-only
  share-price check and states no transaction and no fee; the cadence days
  are 7, 14, …, 49, inside the hold. Its step 3 keeps the two units apart:
  the claimed amount is recorded in the asset, the minted shares in shares,
  and the step completes on the minted shares.
- **Flux Finance (lending, Ethereum, 40-day hold)** — transactions
  1+2+2+2 budgeted adjustments+0+1+0+3 = 11; fees $41.80 as stated. The
  borrow is $25 (a quarter of the $100 collateral); step 3 now opens with
  the preflight — the collateral must be borrowable, $25 must meet the
  market's minimum, and the displayed collateral factor and liquidation
  threshold must support the borrow, else less is borrowed or none — and
  interest at the assumed 6% over 40 days is $0.16, the figure step 3
  states and step 1 totals, with a $1 reserve held in step 1. The exit
  withdraws the redeposited borrow first, repays (if one was taken), then
  withdraws collateral.
- **PulseChain Bridge (bridge, Ethereum, 60-day hold)** — transactions
  1+2+2+16 (two per weekly visit × 8)+0+1+0+2 = 24; fees $91.20 as stated.
  Bridge charges itemise to $0.15 + $0.02 + $0.05 (the step-3 swap's
  fee-and-slippage allowance, new in this round) + $0.24 (weekly) + $0.14
  = $0.60, the total step 1 states; the swap also carries a quote ceiling
  — if the quoted fee and price impact pass $0.10 (1% of the amount), the
  swap is skipped and the amount crosses back unswapped. Both directions
  are budgeted every week.
- **Apex Omni (trading, Arbitrum, 50-day hold)** — transactions
  1+3+1+0+0+1+0+2 = 8; fees $0.80 as stated; venue charges $0.11 + $0.11 =
  $0.22 as totalled. One direction only, and no maximum-loss promise:
  step 2 now opens with the preflight — the venue's margin and loss rules
  are read before any margin is posted, since they, not position size,
  set what a losing position owes, and the snapshot does not carry them.
  If losses can exceed the margin, the position shrinks or is skipped;
  a skip ends the plan — the budget stays in the wallet, and the buffer
  deposit, the weekly margin check, the hold and the close all stand
  down, as steps 3, 4, 5 and 8 each state in their own branch. Run at
  full size, step 2 posts $70 margin for a position at that size or
  less, and step 3 holds the $30 remainder as a buffer in the same
  account; funding is covered by a $1 reserve with an early-close rule.
- **Arrakis Modular (liquidity, Ethereum, 50-day hold)** — transactions
  1+3+2+21 (three per weekly visit × 7)+0+1+0+3 = 31; fees $117.80 as
  stated; swap charges $0.25 + $0.25 = $0.50 as totalled. The weekly
  step's two checks now carry independent conditions — fees are
  collected only where the pool pays them out separately, a rebalance
  happens only for a ranged position that has drifted out of range, and
  each budgeted transaction a visit does not need goes unspent. The
  exit removes every position steps 2 and 3 opened or increased: where
  both deposits grew one position, its combined balance comes out in a
  single removal, and a budgeted transaction the exit does not need
  goes unspent — no step any longer speaks of two positions the plan
  may not hold.
- **Valantis stHYPE Restaking (general, Hyperliquid L1, 60-day hold)** —
  the general plan's deposits now sum to the budget by construction: step 1
  puts $50 in at step 2 and holds $50 back — $10 for step 3's deposit and
  $5 for each of the 8 weekly repeats — $50 + $10 + $40 = $100. Step 4
  spends its $5 from that held-back amount, and a week whose core action
  takes no money spends nothing. Transactions 1+2+1+8+0+1+0+2 = 15; fees
  $5.25 as stated. Its exit also states the renewal rule in full: where
  step 3 renewed or extended the position, the exit is requested no
  earlier than the later of day 60 and that term's end, any required
  withdrawal, unbonding or queue is completed, and the earliest recovery
  is that later date plus the applicable exit wait — unknown wherever a
  required date or duration is unknown; no step promises that a term's
  end itself returns the capital.
- **Starknet BTC Staking (staking, Starknet, 60-day hold)** — the exit now
  runs in the order the position allows: the activity period ends on day
  60, an unstake cannot be requested until any lock set in step 3 expires,
  then unbonding runs; the earliest recovery is the later of day 60 and the
  lock's end, plus unbonding, and is stated as unknown where either
  applies. Step 3's longer-lock branch now says the same thing from the
  other side: taking a term that runs past day 60 means recovery waits for
  that end date plus any unbonding after it, on a date this snapshot does
  not give — no step promises the capital on the term's end date itself.
  Transactions 1+2+1+8+0+1+0+2 = 15; fees $5.25 as stated.

## Model spot checks

- Rank 1: Steakhouse Financial — implied $557,351,909 (watchlist).
- Rank 200: Nucleus — implied $538,520.
- Sector fallback applies to 94 of the 200 rows (categories with fewer than
  three priced live-token peers); 106 rows price from their own category's
  median.
- Priced live set: 128 protocols (a token recorded and a market cap above
  zero). Fifteen protocols record a market cap of exactly zero and fourteen
  record none; neither enters a median, and the dashboard's live panel is
  drawn from the same priced set, the 30 largest by market value.
