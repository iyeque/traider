# Trading loop: cadence & cost model (2026-12-09)

Purpose: document how often the strategy evaluates/trades per account, how often
sentiment updates, what each tick costs (DO duration + external API calls), and
how to set the numbers to stay within the Cloudflare Workers **free** DO quota.

## Current behavior (as deployed)

- **Control loop:** each account = 1 Durable Object (DO) with `scheduleEvery(60, "tick")`.
  The 60s tick runs a **full strategy pass**: fetch 15m candles + sentiment, compute
  indicators, apply the sentiment gate, then either (a) place/manage an order
  (breakout needs a 1m kline for ATR; grid builds a ladder) or (b) manage open
  positions / check the equity DD breaker, then persist state.
- **Data timeframes:** main regime/indicators = **15m** candles (`cfg.interval`);
  breakout ATR = **1m** candles (fetched only when a breakout entry is evaluated).
- **Sentiment:** fetched **every tick (per account)** via `getLiveSentiment` =
  CryptoPanic + NewsAPI + GDELT + RSS feeds, aggregated. GDELT cached 5 min
  (and itself rate-limited to ~1 request/5s). Staleness limit `SENTIMENT_STALE_MINUTES`
  default 60.
- **Sentiment redundancy:** currently each of the 4 DOs fetches sentiment independently
  per tick (only GDELT has a per-isolate 5-min cache) → up to 4×/min duplicate fetches.
- **Fees/slippage/min-notional:** fee 0.1% (`0.001`), slippage 0.05% (`0.0005`),
  min-notional $5 (per level / per order per exchange).
- **DO free tier:** 101,562,500,000 **duration** units/day (resets 2026-12-09 00:00 UTC).
  DO "duration" ≈ request count × execution time (ms-ish unit), so it scales with
  wake frequency × per-tick work.

## The two-tier model (recommended)

Split the single 60s full-pass into a **cheap watch tick** + a **conditional trade tick**:

### Tier 1 — watch tick (cheap; the heartbeat)
- Cadence: **every 60s** (default; see tuning table — 2–5 min is cheaper).
- Work: refresh **sentiment** (+ Fear & Greed) and evaluate the **gate**
  (`isMarketSafe`: sentiment >= threshold, F&G ok). **No klines/indicators/orders.**
- If gate OPEN → signal the trade tier to run (per coin).
- If gate BLOCKED (sentiment below threshold) → stay in watch/idle (optionally pause
  the heavy path); keep the watch tick (or a slower watch cadence) to detect recovery.
- Purpose: cheap "am I ready?" sensor; drives resume/idle.

### Tier 2 — trade tick (only when ready)
- Runs **per account (per coin)** when the watch says ready.
- Cadence: **strategy-aligned** — entries evaluated on the **15m candle** boundary
  (or every N minutes), not every 60s; **breakout** fetches 1m ATR at entry time.
- Work: candles → indicators → strategy select → order/OCO (breakout) or ladder
  (grid), or **manage** open positions (TP/SL/invalidation) and check the DD breaker.
- This is where the heavy fetches/orders happen; it should be sparse relative to the watch tick.

### Sentiment cadence (separate from decision cadence)
- Refresh sentiment on its **own** cadence (e.g. every 5 min, honoring GDELT's 5-min cap),
  **shared across the 4 accounts** (one fetch, cached in the worker) — not 4×/min per DO.
- Rationale: news sentiment doesn't change meaningfully in 60s; GDELT already caps at 5 min.
  Sharing cuts external API calls and duplicate work across DOs.
- The watch tick can consume the shared/cached sentiment (staleness-checked).

### Idling when the gate blocks
- When blocked: drop the **trade tick** to idle (skip heavy work) and rely on the
  watch tick (cheap) to detect recovery.
- To actually cut **DO duration**, reduce wake frequency while idle (longer watch
  cadence, e.g. 5 min) and/or **pause the DO / reschedule the alarm out** — note a
  plain `pause()` only early-returns in `tick()`; the 60s alarm still wakes the DO,
  so true cost reduction needs a longer alarm interval or alarm cancel (see caveats).

## Cost model (plug in your numbers)

Let:
- `N` = number of DOs (accounts) = 4
- `W` = watch interval (seconds) — e.g. 60 or 300
- `T_w` = watch work duration (ms) — sentiment+gate, no klines (small, maybe tens of ms + 1 sentiment fetch)
- `T_t` = trade tick work duration (ms) — full pass (klines 15m + sentiment + indicators + optional 1m + order)
- `F` = fraction of watch ticks that also run a trade tick (gate-open rate)
- `D_day` = DO duration units consumed per day (illustrative; actual unit = request × duration)

Rough per-day DO wakes:
- Watch wakes/day ≈ `N * 86400 / W`
- Trade wakes/day ≈ `N * 86400 / W * F` (if trade tick shares the watch cadence) or on a separate cadence.

Illustrative: at W=60s, N=4 → watch wakes ≈ 4*1440 = 5,760/day. Each wake incurs
request + execution duration; the full trade pass (klines+sentiment+indicators, plus
possible order/executor call) is heavier than a sentiment-only watch. That is why 4 DOs
ticking full passes 24/7 is what drove the free-tier duration quota.

To estimate your actual consumption: use the Cloudflare **Durable Objects usage
dashboard** (duration/requests) for the account, then tune `W`, `F`, and whether the
trade tick is per-coin-aligned vs shared, and measure.

### Levers to reduce cost (pick)
1. **Longer watch cadence** (60s → 5 min): fewer DO wakes. Sentiment doesn't need 60s
   freshness (GDELT capped at 5 min anyway). Trade-off: slower gate response.
2. **Share sentiment** across accounts (one fetch, cached): cuts external API calls &
   duplicate work; does not by itself cut DO wakes if each DO still wakes to read it.
3. **Gate-aware idling:** when blocked, drop to a long watch cadence / pause (and ideally
   cancel or greatly extend the alarm) — but note a plain `pause()` still lets the
   scheduled alarm wake the DO (early-return), so true savings need a longer alarm or
   cancel; the cheap win is the longer cadence + skipping heavy work.
4. **Fewer/cheaper DOs:** one DO per multiple symbols, or fewer live DOs outside a trial.
5. **Upgrade to Workers Paid** — removes the duration cap; simplest if always-on is wanted.
6. **Don't let sentiment-watching alone drive exits** — keep a position-management cadence
   (TP/SL/invalidation) so idling on the gate doesn't delay stops; exits can use last-known
   price on the watch tick if no new fetch is needed.

### Suggested starting numbers (trial, free tier)
- Watch tick: **5 min** (sentiment+gate, shared sentiment cache) — responds in minutes,
  enough for a news-sentiment gate, cuts DO wakes ~12× vs 60s.
- Trade tick: on gate-open, evaluate on the **15m candle** boundary (entry) and manage
  positions on a modest cadence (e.g. every 5 min or candle close) — not every 60s.
- Idling: when gate blocked, keep the 5-min watch (cheap) and skip trade work; optionally
  pause + extend alarm if your DO usage shows the wake overhead dominates.
- Upgrade to Paid only if you need always-on 24/7 and don't want to manage windows.

## Caveats
- A plain `pause()` early-returns in `tick()` but the scheduled alarm still fires; true
  duration reduction needs a longer alarm interval or cancel (Agent-managed lifecycle —
  handle carefully).
- "Ready to trade" = gate passes AND data/setup valid — sentiment alone is a permission,
  not a setup signal; don't enter on sentiment alone.
- Exits/position management still need a cadence so idling doesn't delay TP/SL/invalidation.
- Sentiment is per-symbol news; sharing the *fetch* is fine, but the scored value may
  differ per symbol — decide whether to share raw headlines (compute per symbol) or one
  aggregate.
- These are starting points; validate actual DO duration against the dashboard before
  committing to a cadence, and keep it tunable via env/config.

## Tunables (where the numbers live)
- Tick interval: `scheduleEvery(60, "tick")` in `account.ts` (and the alarm it drives).
- Candle interval: `StrategyConfig.interval` (default "15m").
- Breakout sub-interval: "1m" kline fetch (only on breakout entry).
- Sentiment staleness: `SENTIMENT_STALE_MINUTES` (default 60).
- GDELT cache: 5 min (in `sentiment.ts`).
- Fee/slippage/min-notional: `feeRate 0.001`, `baseSlippagePct 0.0005`, `minNotional 5`.
