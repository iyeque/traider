# Grid strategy validation (2026-12-08)

## Question
Is the grid strategy profitable after fees, and what's the minimum viable
account / config? Which grid level count and params actually work?

## Method
- Data: ~2 years hourly (2024-12 .. 2026-12), 4 symbols, plus 2026-only slice.
- Backtests with 0.1% fee + 0.05% slippage, per-grid-level min-notional
  enforced (matches live `bot/grid.py` / worker), equity-based DD breaker.
- 60-run sweep: 5 starting balances x 3 grid levels x 4 symbols.
- Re-tune: Optuna, 70/30 train/OOS on 2026 data, `grid_levels` bounded to 1.

## Key findings
1. **1-level grid beats 2/3-level** on average across every balance:
   - 1-level: +8.40% avg return, 19/20 profitable configs, 0.94% avg DD
   - 2-level: +2.89%, 13/20 profitable
   - 3-level: +1.23%, 10/20 profitable
   Extra grid levels are a fee/slippage tax that outpaces the benefit.
2. **Small-size viability:** 1-level profitable on all 4 symbols at $100+
   per coin. At $50 only 3/4 (BNB -6.85%, 10% DD). $50 2/3-level grids
   do not trade (below $5 min-notional per level).
3. **Per-symbol (1-level):** BTC +13.6%, SOL +12.3%, ETH +6.5%, BNB +1.2%
   (weakest, 2.3% DD).
4. **Re-tune (2026, 70/30):** re-tuned 1-level +1.48% OOS avg vs current
   3-level +1.32% OOS avg (marginal; 1L wins BTC/SOL, 3L wins ETH).
   Params are NOT the bottleneck - structure (1-level) is.
5. Re-tuned 1-level OOS on the 70% holdout: BTC +0.86, ETH +0.53, SOL +2.31
   (low DD ~5.5%). Modest in absolute terms - the strategy's edge is small.

## Changes adopted (cloudflare/src/tuned_params.json)
- grid_levels: 3 -> 1 for all symbols (validated best).
- BNBUSDT removed (weakest: +1.2% avg, 2.3% DD).
- BTC/ETH/SOL params re-tuned (risk 5%, per-symbol ATR/RSI).
- Replacement for BNB: **ADAUSDT chosen** (see "4th coin assessment" below).

## Minimum account
- 1-level: min ~50 to place one trade (10% = 5 = min notional); reliable
  profitability ~100+ per coin (4/4). 2/3-level need ~100/150+ (min
  notional per level: levels x $5).
- Recommended start: 1-level, ~$100 per coin (validated 4/4) or ~$100
  total on one strong coin (BTC/SOL), rotate/scale as it compounds.

## Caveats
- One ~2yr window; not multi-regime walk-forward. Re-tune was 60 trials
  (underfit) and gains were marginal.
- Tuned params (built for 3-level) were re-run at 1-level; the re-tune
  used 60 trials. Treat as directional, not production-optimal.
- Live/CLOUDFLARE demo is separate; deploy config via the worker (params
  baked at build / per-account tuned config), verify after deploy.

## 4th coin assessment (2026-12-08)

Tuned 1-level on each candidate (70/30 train/OOS on 2026 data), then
verified the best params on a third window (last 15%):

| candidate | 1L OOS | proxy-3L | DD | trades | 3-window check |
|---|---|---|---|---|---|
| ADAUSDT | +7.01% | +2.77% | 5.76% | 168 | +17.0 / +1.7 / +2.75 |
| LINKUSDT | +5.33% | +2.15% | 6.38% | 136 | - |
| AVAXUSDT | +3.57% | +3.52% | 7.64% | 138 | - |
| DOGEUSDT | +2.46% | +1.34% | 6.42% | 114 | - |

All four beat the BTC-proxy baseline and are stronger than current BTC/ETH
OOS. **ADAUSDT chosen** (best OOS, lowest DD, most trades, consistent
positive across all three windows; +4.64% on the 70/30 holdout, 182 trades).

NOTE: ADA tuning set sentiment_threshold_positive=0.0 (tuned to >=0 vs 0.1
default) - trades whenever sentiment is non-negative. Kept as tuned; flag
if you prefer the 0.1 threshold for live conservatism.

## Config now: BTC/ETH/SOL/ADA, all 1-level

## Live deployment (2026-12-08, Cloudflare Worker)

Deployed `traider-cloudflare` (version e6423a92). `/api/accounts` =
btc-demo / eth-demo / sol-demo / ada-demo (BNB removed from the set).
All four confirmed at gridLevels=1 on configVersion `pr4-46406339415-v3-rekey`:

| account | symbol | gridLevels | RSI | ATR |
|---|---|---|---|---|
| btc-demo | BTCUSDT | 1 | 38/64 | 18 |
| eth-demo | ETHUSDT | 1 | 34/78 | 15 |
| sol-demo | SOLUSDT | 1 | 24/74 | 20 |
| ada-demo | ADAUSDT | 1 | 23/69 | 18 |

**Cleanup / self-heal (v3-rekey):** early `ada-demo` and `bnb-demo` DOs were
initialized before the ADA mapping existed, so their cached symbol was stale
(ada-demo=BTCUSDT, bnb-demo=BNBUSDT). The v3 migration in `account.ts`
re-derives the symbol from the account name on next wake, but ONLY when the
account is flat and trade-free (0 trades, 0 open positions) - so it can never
orphan open positions. Result: ada-demo re-keyed BTCUSDT -> ADAUSDT. This is
why cleanup was possible without platform DO access.

bnb-demo is NOT in ACCOUNTS (functionally retired) but its DO object still
exists and ticks (0 trades / 0 positions - inert). Physically deleting the DO
is platform-level only: wrangler has no DO-instance delete command (only
`wrangler delete` removes a whole Worker), so it needs the Cloudflare
dashboard/API if you want it gone. Leaving it inert is zero-risk.

Note: resetAccount() does NOT re-derive the symbol (keeps this.state.symbol);
the v3 migration is what fixes stale symbols.
