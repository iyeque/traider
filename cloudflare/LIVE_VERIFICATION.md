# Cloudflare Demo — Live Verification

Read-only check of the deployed Traider Cloudflare demo Worker.
Answers: "is the bot ticking, are there trades, and if not, why?"

## Why this exists

The deployed demo can show `tradeCount: 0` for two completely different reasons:
(a) a bug, or (b) the sentiment gate correctly refusing to trade during a
bearish window. Without this check the two look identical. This script
distinguishes them by reporting the live sentiment, the threshold, and the
worker's own `lastError`.

NOTE: the `wrangler` CLI is not installed/authenticated in most environments.
This script hits the Worker's HTTP API directly, which is sufficient and
more reliable than the CLI for read-only state.

## Usage

    python3 cloudflare/check_live_demo.py [base-url]

Default base URL: https://traider-cloudflare.mmmaximus18.workers.dev

## What it prints

For each demo account: sentiment, fear & greed, the configured
`sentimentThresholdPositive`, trade count, last signal, open positions,
`sentimentStale`, and the worker's `lastError`.

## Interpreting "0 trades"

This is the important part. `tradeCount: 0` is EXPECTED and CORRECT when:

  lastError matches /sentiment too bearish/  AND  sentiment < threshold

The worker gate (`isMarketSafe` in `cloudflare/src/core/strategy.ts`) requires
`sentiment >= sentimentThresholdPositive`, and the buy signal
(`generateSignal`) additionally requires `sentiment > sentimentThresholdPositive`.
Current sentiment is negative (-0.11 to -0.20), so no buy is possible.
That is the gate working, not a failure.

F&G is NOT blocking: the TS port deliberately allows low Fear & Greed
("Python quirk preserved" in `isMarketSafe`).

## Where the threshold comes from (the 0.1 vs 0.2 question)

It is NOT the `.env.example` (which says 0.1). The deployed per-account
thresholds come from `cloudflare/src/tuned_params.json` via
`tunedConfigFor()` (Optuna Phase 1b output):

    symbol    sentiment_threshold_positive   negative
    BTCUSDT   0.2                           -0.2
    ETHUSDT   0.2                           -0.1
    BNBUSDT   0.1                           -0.2
    SOLUSDT   0.1                           -0.1

So 0.1 vs 0.2 is per-symbol Optuna tuning, not a bug. Caveat: that tuning
ran on 2026-10-19..11-30 with only ~4-12 OOS trades per symbol and OOS
returns of +0.10%..+0.19%, so treat the exact threshold as low-confidence.
All four used risk_per_trade_percent=10.0 (aggressive; BTC blew to exactly
$0.00 at 10% in backtest — see cloudflare/TUNING_CAVEAT.md).

## Exit codes

  0 = worker reachable, report generated (regardless of trade count)
  1 = worker unreachable / unexpected response

This is a monitoring/diagnostic tool, not a pass/fail gate: zero trades is
a valid state during bearish sentiment.
