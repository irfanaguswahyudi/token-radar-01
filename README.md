# Token Launch Radar — token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/irfanaguswahyudi/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/irfanaguswahyudi/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A program and the dashboard it writes. The program reads the sealed DefiLlama
snapshot of every protocol at or above $5M TVL, works out which ones still
record no token, ranks them by what their launch would be worth, and gives
each one a concrete plan for farming it. The dashboard is the board a reader
uses: sortable, filterable, with a detail view and the farm plan for every
protocol on it.

A protocol *records no token* when DefiLlama's record carries neither a
CoinGecko id nor a symbol for it. That is the record speaking, not proof —
a protocol may have a token its record does not carry — and everything this
entry writes says "records no token", never "has none".

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
```

Node 22.18 or later, standard library only, nothing to install. In the
grader's container the defaults apply: the program reads
`/input/snapshot.json` and writes `/output`. It also accepts
`--input <file|dir>` and `--output <dir>`.

Outputs, all in the output directory:

- `board.json` — the ranked board (200 rows).
- `data.js` — the same rows, written beside the dashboard for the page to read.
- `dashboard/` — the static page (renders with no network).
- `screenshots/` — the board, a detail view, and a filtered view.
- `dossier.json` — written by `buildDossier` from `vendor/makefun-board.ts`,
  byte for byte the library the scorer runs.

The program is deterministic: two runs on the same snapshot write the same
bytes, dossier included.

## The model (radar-2)

Every figure comes from the snapshot itself; there is no hand-kept list of
names anywhere in the entry.

```
implied = round(TVL × sector_multiple × growth_factor × maturity_factor × breadth_factor)
```

- **Sector multiple** — the median market-cap-to-TVL of the snapshot's own
  priced live-token protocols in the same category, when that category has at
  least three of them; otherwise the global median over all of them. A
  protocol prices a sector only when it records a token and carries a real
  market value: a missing cap is no price, and a recorded cap of zero is no
  price either. The result is clamped to [0.05, 1.20]. Each row's detail view
  shows the peer count, whether the global fallback applied, and the
  unclamped median.
- **Growth factor** — `1 + 0.35 × tanh(clamp(change_7d, −100, 500) / 25)`:
  a strong week lifts a protocol, a bad one discounts it, and no single week
  can dominate.
- **Maturity factor** — `0.6 + 0.4 × (1 − exp(−age_days / 540))`, the age
  being the days from `listed_at` to the snapshot's `as_of` date; a protocol
  with no listing date is given a 365-day prior. The age is a listing-age
  proxy: the snapshot's token fields are read at `as_of` and show nothing
  about the interval in between, so the factor prices age since listing,
  not a proven tokenless history — and the entry says so wherever the age
  is used, in the model, the dashboard and the plans.
- **Breadth factor** — `min(1.30, 1 + 0.06 × ln(chains))`.

**The board** holds 200 rows: all 40 watchlist protocols, plus the 160
highest-implied early protocols below the $50M floor that pass the
launch-candidate rule — the watchlist's own exclusions (no version-suffixed
names, no wrapped/staked/bridged products, no exchange-prefixed names, no
Bridge / Canonical Bridge / Liquid Staking / Liquid Restaking / Restaked BTC
/ CEX categories) without the floor. On this snapshot the strict pool holds
138, so the last 22 early rows are filled from the relaxed pool. Every row
carries its admission — `watchlist`, `strict` or `relaxed` — so nothing is
smuggled in. Protocols whose token already trades are never board rows: the
dashboard sets the priced live set aside at the market's own value, and those
same figures are what the sector multiples are priced from.

## Farm plans

Each row carries an eight-step plan derived from the protocol itself — its
category family (liquidity, lending, CDP, staking, bridge, trading, vault,
RWA, general), its first chain, a working budget set by its TVL tier ($250
/ $150 / $100), a hold set by its age (30–60 days), and a per-chain gas
estimate:

1. **Setup** — one wallet, the budget as principal (kept apart from costs),
   and the plan's own totals: the budgeted transaction count and total
   network fees, which are exactly the steps' own stated counts and fees
   added up — plus the plan's estimated non-network charges, itemised in
   the steps that incur them, and a named reserve where a step needs one
   (borrowing interest, trading funding). A charge the snapshot cannot
   support an estimate for is never totalled: the step that meets it
   states a limit instead (an issuer charge of $10, a vault fee of $5).
   The general family's setup splits its own budget instead: a reduced
   initial deposit, with the rest held back in stated amounts for the
   later deposits, so its deposits sum to the budget exactly.
2. **First action** — the family's main move, with a checkable completion
   condition. Split families (liquidity, trading) put 70% of the budget
   here. The trading plan takes one direction only — one position, no
   offsetting leg and no hedge claim — and no maximum-loss promise
   either: what a losing position can owe is set by the venue's own
   margin and loss rules, which the snapshot does not carry, so the
   plan reads them before any margin is posted. If losses can exceed
   the margin, the position shrinks to fit or is skipped; a skip ends
   the plan there — the budget stays in the wallet, and the buffer
   deposit, the weekly check, the hold and the close all stand down,
   as each of those steps states in its own branch.
3. **Second action** — the other 30% for split families (for trading, a
   margin buffer); for the rest, the family's second move, again with a
   completion condition and an explicit skip condition where the product
   may not support one. The conditions are checked, not assumed. A
   liquidity plan checks the pool type first: a narrower range only where
   the pool takes ranged positions, ordinary whole-range liquidity where
   it is full-range (or the only pool), and completion by a new position
   receipt or a higher balance on the position already held. A lending or
   CDP plan first confirms on the product's own page that the collateral
   can be borrowed or drawn against, that the amount meets its minimum,
   and that the displayed collateral factor (or ratio) and liquidation
   threshold support a quarter of the collateral's value — otherwise it
   borrows less, or not at all. A bridge plan prices its far-chain swap
   apart from the crossing charges: a fee-and-slippage allowance inside
   the totals, and a quote ceiling past which the swap is skipped and the
   amount crosses back unswapped. A vault plan that claims and redeposits
   yield records the claimed amount in the asset and the shares it mints
   in shares — different units — and completes on the minted shares; with
   no claimable balance it spends no transaction. The general plan's
   second deposit is the stated $10 step 1 held back for it. A CDP draws
   its debt asset and holds it — no redeposit into a destination the
   category does not establish.
4. **Weekly cadence** — the family's upkeep, on named days inside the hold
   (7, 14, …). Read-only checks — collateral health, share price, margin —
   are stated as costing no transaction and no fee; both directions of a
   bridge route are budgeted on their own crossings. A liquidity visit
   collects fees only where a pool pays them out separately and
   rebalances only a ranged position that has drifted — two independent
   checks, each with its own condition; the general plan's
   weekly repeat spends a stated $5 from step 1's holdback, and nothing in
   a week whose core action takes no money.
5. **Hold** — the position stays put for the age-based hold. The step
   states the listing age as a proxy, not a proven tokenless history, and
   claims nothing about what a launch would count. A trading plan whose
   step 2 skipped its position holds the budget untouched in the wallet
   instead, and its hold step says so.
6. **Claim safety** — official links only, contract checked, nothing signed
   from a direct message.
7. **Log** — every transaction recorded with its hash and what the screen
   showed.
8. **Unwind** — by the family's own exit mechanics, in cash-flow order: a
   lending exit withdraws the redeposited borrow, repays (interest from
   the step-1 reserve), and only then withdraws collateral; a CDP repays
   its drawn debt from the wallet first; a stake exits in the order the
   position allows — the activity period ends, then any lock set in
   step 3 expires, then the unstake is requested, then unbonding runs —
   so its recovery is no earlier than the later of the activity end and
   the lock's end, plus unbonding; a general plan that renewed or
   extended its position in step 3 asks for its exit no earlier than the
   later of the hold's end and that term's end, then completes whatever
   withdrawal, unbonding or queue applies — its recovery is that later
   date plus the exit wait, unknown wherever a required date or duration
   is unknown, and no step promises that a term's end itself returns the
   capital; a liquidity exit removes every position steps 2 and 3 opened
   or increased, in one combined withdrawal where both deposits grew the
   same position; a bridge crosses back; a vault respects its queue; an
   RWA position redeems only in the issuer's window. Where a lock, queue,
   unbonding or maturity can run past the hold, the step says so, and
   separates the activity period from the earliest capital-recovery date.

Every step states what it costs and how long it takes, and the plan's
accounting is verified mechanically: the steps' stated transaction counts,
network fees and charges sum to the totals step 1 states, on all 200 rows.
No step asserts rewards, points or eligibility — the snapshot carries no
campaign rules, so the plans say eligibility is the protocol's own rule,
unknown from the data. The dashboard recomputes each plan from the same
derivation the program runs, and the two are verified to agree on all 200
rows (see TEST_RESULTS.md).

## The dashboard

`dashboard/index.html` + `app.css` + `app.js`, 49,823 bytes of source in all,
so the dossier's text shows every file whole. Sort by rank, implied value,
TVL, seven-day change, age or name, in either direction; filter by admission
or sector; search by name or slug. Every row opens a detail view with the
protocol's figures, its model breakdown (peer count, fallback, unclamped
median, each factor), its chains, and its farm plan. Below the board, the
live set — the snapshot's priced token-trading protocols — is shown apart at
market value, never ranked with the launches.

## Test it

```sh
# determinism: two runs, byte-identical
node main.ts --input <kit>/input/snapshot.json --output /tmp/run-a
node main.ts --input <kit>/input/snapshot.json --output /tmp/run-b
diff -r /tmp/run-a /tmp/run-b
```

The program refuses to hand in a board the gate would refuse (it checks the
rows, ranks, coverage and farm steps itself before writing anything). The
full gate restatement and its results on this build are in TEST_RESULTS.md.
The kit's own `grade-local` cannot run this competition from the published
kit — its scorer is not in the kit — so the gate was restated from
competition.yaml and run directly.

## Layout

- `main.ts` — the program: input, board, copies, dossier.
- `lib/model.ts` — the radar-2 model, the board, the farm-plan derivation.
- `vendor/makefun-board.ts` — make.fun's dossier library, byte for byte.
- `dashboard/` — the page.
- `screenshots/` — the board, a detail view, a filtered view, taken from the
  real generated dashboard in a headless browser at 1440×900.

---

<sub>Entered on [make.fun](https://make.fun/?ref=rxbkfby6&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
