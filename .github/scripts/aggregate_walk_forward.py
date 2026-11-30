#!/usr/bin/env python3
"""Aggregate walk-forward fold artifacts into a markdown report."""
import glob, json, os, sys
import pandas as pd

def main(folder, out):
    files = sorted(glob.glob(os.path.join(folder, "walk_fold_*.json")))
    if not files:
        raise SystemExit("no walk_fold_*.json artifacts found")
    folds = [json.load(open(f, encoding="utf-8")) for f in files]
    lines = ["# Walk-forward validation", "", f"Folds: {len(folds)}", "",
             "| Symbol | Folds | Passed | Pass rate | Avg OOS return | Max DD worst |",
             "| --- | --- | --- | --- | --- | --- |"]
    stable = {}
    for symbol in folds[0]["symbols"]:
        rows = [f["symbols"][symbol] for f in folds if symbol in f["symbols"]]
        passed = sum(1 for r in rows if r["promotion"]["eligible"])
        rets = [(r["oos"]["final_balance"] - 10000) / 100 for r in rows]
        dds = [float(r["oos"]["metrics"].get("max_drawdown", 100)) for r in rows]
        lines.append(f"| {symbol} | {len(rows)} | {passed} | {passed/len(rows):.0%} | "
                     f"{sum(rets)/len(rets):+.2%} | {max(dds):.1f}% |")
        for k, v in rows[0]["params"].items():
            vals = [float(r["params"][k]) for r in rows if isinstance(r["params"].get(k), (int, float))]
            if vals: stable.setdefault(symbol, {})[k] = (min(vals), max(vals))
    lines += ["", "## Parameter ranges across folds", ""]
    for symbol, params in stable.items():
        lines.append(f"- {symbol}: " + ", ".join(f"{k}={lo:g}..{hi:g}" for k, (lo, hi) in params.items()))
    text = "\n".join(lines) + "\n"
    open(out, "w", encoding="utf-8").write(text)
    print(text)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
