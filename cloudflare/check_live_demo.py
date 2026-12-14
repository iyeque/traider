#!/usr/bin/env python3
"""
Read-only check of the deployed Traider Cloudflare demo Worker.

Answers: is the bot ticking, are there trades, and if not, WHY (bug vs the
sentiment gate correctly refusing during bearish sentiment).

Does not require the wrangler CLI -- queries the Worker HTTP API directly.

Usage:
    python3 cloudflare/check_live_demo.py [base-url]

Exit 0 = reachable + report generated; 1 = unreachable/unexpected.
Zero trades is a valid state (see LIVE_VERIFICATION.md), not a failure.
"""
import json
import os
import sys
import urllib.request

DEFAULT_BASE = "https://traider-cloudflare.mmmaximus18.workers.dev"


def get_json(base, path):
    url = base.rstrip("/") + path
    # Some Workers/WAFs reject the default python-urllib User-Agent; send a browser UA.
    req = urllib.request.Request(url, headers={
        "Accept": "application/json",
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
    })
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode())


def main():
    base = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_BASE
    try:
        accounts = get_json(base, "/api/accounts")
    except Exception as e:
        print(f"UNREACHABLE: {base} ({type(e).__name__}: {e})")
        return 1

    print(f"Traider demo: {base}")
    print(f"accounts: {', '.join(a['name'] for a in accounts)}\n")
    print(f"{'account':10} {'sym':8} {'sent':>7} {'f&g':>4} {'thr+':>5} {'trades':>6} "
          f"{'open':>4} {'stale':>5} {'lastSignal':>11}  lastError")
    print("-" * 110)

    any_zero_trades = 0
    for a in accounts:
        name = a["name"]
        try:
            d = get_json(base, f"/agents/trading-account/{name}")
        except Exception as e:
            print(f"{name:10} ERROR fetching state: {e}")
            continue
        cfg = d.get("config", {})
        thr = cfg.get("sentimentThresholdPositive")
        sent = d.get("sentiment")
        trades = d.get("tradeCount", 0)
        if trades == 0:
            any_zero_trades += 1
        err = d.get("lastError") or ""
        gate_blocked = "too bearish" in err.lower() and sent is not None and thr is not None and sent < thr
        flag = "  <- gate blocked (expected in bearish window)" if gate_blocked else ""
        print(f"{name:10} {d.get('symbol',''):8} {sent if sent is not None else float('nan'):7.3f} "
              f"{str(d.get('fearGreed')):>4} {str(thr):>5} {trades:>6} "
              f"{len(d.get('openPositions') or []):>4} {str(d.get('sentimentStale')):>5} "
              f"{str(d.get('lastSignal')):>11}  {err[:60]}{flag}")

    print()
    # Optional: external Go bot /healthz (the keep-alive/liveness probe target).
    healthz = os.environ.get("BOT_HEALTHZ_URL")
    if healthz:
        try:
            t0 = __import__("time").time()
            req = urllib.request.Request(healthz.split("?")[0], headers={
                "Accept": "application/json",
                "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
            })
            with urllib.request.urlopen(req, timeout=15) as r:
                h = json.loads(r.read().decode())
            lat = round((__import__("time").time() - t0) * 1000)
            print(f"\nBot /healthz: {h} ({lat} ms)")
        except Exception as e:
            print(f"\nBot /healthz: UNREACHABLE ({e})")
    else:
        print("\n(BOT_HEALTHZ_URL not set; skipping bot health check)")

    if any_zero_trades:
        print(f"NOTE: {any_zero_trades}/{len(accounts)} account(s) show 0 trades.")
        print("This is EXPECTED and CORRECT when sentiment is below the threshold --")
        print("see LIVE_VERIFICATION.md. Verify against the 'too bearish' lastError above,")
        print("not against tradeCount alone.")
    else:
        print("All accounts have >0 trades.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
