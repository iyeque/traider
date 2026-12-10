#!/usr/bin/env python3
"""One fold of rolling walk-forward validation.

Each fold has an independent Optuna study trained only on its train window and
evaluated once on the following held-out window. Run one fold per job.

    python3 backtest/walk_forward.py --fold 0 --trials 25
"""
import argparse, datetime, json, os, sys
import optuna, pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT); sys.path.insert(0, HERE)
from backtest import load_data
from run_per_symbol import objective, evaluate, effective_params, promotion_check, OfflineClient, SYMBOLS

optuna.logging.set_verbosity(optuna.logging.WARNING)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fold", type=int, required=True)
    ap.add_argument("--train-days", type=int, default=45)
    ap.add_argument("--test-days", type=int, default=14)
    ap.add_argument("--step-days", type=int, default=14)
    ap.add_argument("--trials", type=int, default=25)
    ap.add_argument("--symbols", nargs="*", default=SYMBOLS)
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    sentiment = os.path.join(ROOT, "data_acquisition", "historical_sentiment_long.csv")
    first = load_data(os.path.join(HERE, "BTCUSDT_1h_long.csv"))
    start = pd.to_datetime(first.timestamp.min())
    train_start = start + pd.Timedelta(days=args.fold * args.step_days)
    train_end = train_start + pd.Timedelta(days=args.train_days)
    test_end = train_end + pd.Timedelta(days=args.test_days)
    client = OfflineClient()
    result = {"fold": args.fold, "train_window": [str(train_start), str(train_end)],
              "test_window": [str(train_end), str(test_end)], "trials": args.trials, "symbols": {}}

    for symbol in args.symbols:
        df = load_data(os.path.join(HERE, f"{symbol}_1h_long.csv"))
        train = df[(df.timestamp >= str(train_start)) & (df.timestamp < str(train_end))]
        test = df[(df.timestamp >= str(train_end)) & (df.timestamp < str(test_end))]
        if len(train) < 100 or len(test) < 100:
            raise RuntimeError(f"{symbol}: insufficient fold data ({len(train)}/{len(test)})")
        study = optuna.create_study(direction="maximize")
        study.optimize(lambda t: objective(t, train, client, symbol, sentiment), n_trials=args.trials)
        best = effective_params(study.best_params)
        oos = evaluate(test, client, symbol, sentiment, best)
        result["symbols"][symbol] = {"params": best, "train_candles": len(train),
                                     "oos": oos, "promotion": promotion_check(oos)}
        print(f"[fold {args.fold}] {symbol}: OOS ${oos['final_balance']:.2f}, "
              f"{oos['trades']} trades, eligible={result['symbols'][symbol]['promotion']['eligible']}", flush=True)

    out = args.out or f"walk_fold_{args.fold}.json"
    with open(out, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=2)
    print(f"[fold {args.fold}] wrote {out}", flush=True)


if __name__ == "__main__":
    main()
