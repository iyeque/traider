# Tuning caveat: risk_per_trade_percent = 10.0

All four symbols in `cloudflare/src/tuned_params.json` were tuned with
`risk_per_trade_percent = 10.0` (10% of equity per trade). That is very
aggressive for a grid/breakout system and is a live risk concern independent
of the sentiment question.

Observed in backtest (2026 long data, tuned params):
- BTCUSDT at 10% risk: balance goes to exactly $0.00 (total ruin) across the
  window, even with a 97%-win-rate-looking trade set — i.e. a single fat loss
  or one adverse gap wipes the account.
- At 1% risk the same config is healthy (BTC ~$10,016 / 97% win).

`max_trades` is 0 for BTC and SOL (treated as unlimited), 50 BNB, 100 ETH.

This matters for the sentiment-gate work in two ways:
1. When comparing policies (neutral / skip-missing / gate-below-threshold),
   run at a sane risk floor (e.g. 1%). At the tuned 10% the comparison is
   dominated by blow-up, not by policy.
2. The 10% risk itself deserves a separate decision: it was Optuna's pick on
   tiny OOS samples (~10 trades), so it is very likely overfit and is a
   plausible live-blowup risk. Consider capping risk far below 10% and
   re-tuning risk separately from the sentiment threshold.

The sentiment threshold (0.1/0.2) and the risk setting are tuned
independently in the JSON; do not conflate them.
