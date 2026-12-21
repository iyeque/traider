# Live trial roadmap — single e2e coin → scale (2026-12-09)

Goal: prove the strategy works end-to-end (e2e) on ONE coin, then expand.
Principle: simple, staged, prove before scaling. Don't overbuild.

## Why one coin first
- Validate the full loop (sentiment gate -> entry -> fill -> ledger -> PnL) on one
  symbol before multiplying DOs/coins/cost. If the single coin doesn't prove e2e,
  adding coins only multiplies unknowns.
- Pick the coin on evidence: strongest backtest OOS AND high volatility.
  Measured realized annualized vol: ADA 92.9%, SOL 60.7%, ETH 54.2%, BTC 41.7%, BNB 43.2%.
  Re-tuned holdout OOS (2026, 70/30): SOL +2.31 (best), BTC +0.86, ETH +0.53,
  2-yr return: BTC +13.6, SOL +12.3, ETH +6.5, BNB +1.2, ADA tuning +7.01 (2026-only).
  => SOLUSDT is the best single e2e candidate (strong OOS + high vol, liquid major).
  ADA is most volatile but its OOS is a 2026-only window + small-cap + earlier
  stale-symbol history; pick ADA only if max volatility is the priority.

## Current state (2026-12-09)
- 4 accounts running (btc/eth/sol/ada-demo), all 1-level, v3-rekey config.
- ALL gate-blocked: sentiment -0.115 (BTC/ETH/SOL) / -0.165 (ADA) vs thresholds
  0.0/0.1 -> 0 trades. e2e proof is waiting on sentiment recovery.
- DO quota: free-tier daily duration limit hit (resets 2026-12-09 00:00 UTC).
  4 DOs at 60s ticks = 5,760 ticks/day; tick-driven duration is the cost driver.

## Stage 0 — Single e2e coin (SOL)
1. Focus e2e on SOLUSDT (sol-demo). Pause/idle the other 3 to reduce DO cost and
   remove them from the active set (they are gate-blocked anyway; pausing is explicit).
   - Decide: pause (flag) vs cancel schedule. NOTE: a plain pause() early-returns in
     tick() but the 60s schedule still wakes the DO -> little duration saving. To
     actually cut wakes, need schedule control (cancel/reschedule) or longer cadence.
2. Confirm the gate: poll sol-demo sentiment vs threshold; understand WHEN it opens.
3. Prove e2e on SOL when gate opens:
   - first fill (entry -> OCO -> ledger -> PnL), position management (TP/SL/invalidation),
     fee/slippage reflected, DD breaker behavior.
   - Compare live fills/PnL to backtest expectations (1-level SOL params, $100).
4. Define "proof" criteria BEFORE running: e.g. >=1 completed round trip, PnL after
   fees > 0 over N trades/observations, no halts/crashes, parity with backtest.
   Time-box it (gate-dependent, may take hours-days).

## Stage 1 — Scale to a 2nd coin (testnet/live)
- Repeat the e2e on coin #2 (candidate: ADA highest vol, or BTC/ETH). Validate its
  gate, fills, PnL on the same basis before keeping it live.
- Then activate a 3rd, then 4th — one at a time, each proved.

## Stage 2 — All 4 live profitably
- Only when each coin has demonstrated e2e + positive after-fee PnL over a window.
- Watch DO cost as coins scale (more DOs = more wakes). Premium plan removes the
  cap; per-DO wake cost still scales -> manage cadence/window as needed.

## Stage 3 — Scale to as many coins as practical
- Grow by proved stages, not all at once. Watch DO cost, sentiment coverage,
  ops load. Consider Premium for capacity.

## Open items / decisions
- "Profitable" threshold + observation window to define proof (set before Stage 0).
- What to do while gate is closed: observe only, or temporarily lower threshold
  for the test (changes what you're proving - decide deliberately).
- Tick cadence: 60s (current) vs 5min (cost) - set per Stage needs.
- Sentiment cadence/sharing: per-DO vs shared fetch (cost).

## Notes
- Backtest OOS is modest (+0.5 to +2.3 on holdout); 2-yr returns larger but not
  OOS. Backtest promising != live proven. Live proof needs real fills.
- Sentiment gate currently blocks all (sentiment -0.115/-0.165 vs 0.0/0.1).
