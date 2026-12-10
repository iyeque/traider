#!/usr/bin/env python3
"""Backfill long 1h OHLCV + hourly sentiment for walk-forward validation.

Binance klines are paginated (1000 per call) from the keyless market-data
mirror. Sentiment history uses real news where we have it, and fills older
hours with a clearly-labelled Fear & Greed proxy ((fng-50)/50) from the
keyless alternative.me API (200 daily values).

    python3 backtest/backfill_history.py --days 200
"""
import argparse, datetime, os, sys
import pandas as pd
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT"]
KLINES = "https://data-api.binance.vision/api/v3/klines"
FNG = "https://api.alternative.me/fng/?limit=200"


def fetch_ohlcv(symbol, days, interval="1h"):
    end = int(datetime.datetime.now(datetime.timezone.utc).timestamp() * 1000)
    cursor = end - days * 86400 * 1000
    rows = []
    while cursor < end:
        r = requests.get(KLINES, params={"symbol": symbol, "interval": interval,
                                         "startTime": cursor, "limit": 1000}, timeout=25)
        r.raise_for_status()
        batch = r.json()
        if not batch:
            break
        rows.extend(batch)
        cursor = int(batch[-1][0]) + 1
        if len(batch) < 1000:
            break
    df = pd.DataFrame(rows, columns=["timestamp", "open", "high", "low", "close", "volume",
                                     "close_time", "quote_volume", "trades", "taker_base",
                                     "taker_quote", "ignore"])
    df = df[["timestamp", "open", "high", "low", "close", "volume"]]
    df["timestamp"] = pd.to_datetime(df["timestamp"], unit="ms", utc=True)
    for c in ["open", "high", "low", "close", "volume"]:
        df[c] = pd.to_numeric(df[c])
    path = os.path.join(HERE, f"{symbol}_1h_long.csv")
    df.to_csv(path, index=False)
    print(f"[ohlcv] {symbol}: {len(df)} candles {df.timestamp.min()} -> {df.timestamp.max()} -> {os.path.basename(path)}", flush=True)


def fetch_sentiment():
    r = requests.get(FNG, timeout=25)
    r.raise_for_status()
    proxy = []
    for item in r.json().get("data", []):
        day = pd.to_datetime(int(item["timestamp"]), unit="s", utc=True).normalize()
        score = (int(item["value"]) - 50) / 50
        for h in range(24):
            proxy.append({"timestamp": day + pd.Timedelta(hours=h),
                          "sentiment_score": score, "source": "fng_proxy"})
    proxy_df = pd.DataFrame(proxy)
    news_path = os.path.join(ROOT, "data_acquisition", "historical_sentiment.csv")
    frames = []
    if os.path.exists(news_path):
        news = pd.read_csv(news_path)
        news["timestamp"] = pd.to_datetime(news["timestamp"], utc=True)
        frames.append(news)
    frames.append(proxy_df)
    merged = pd.concat(frames, ignore_index=True).drop_duplicates("timestamp", keep="first").sort_values("timestamp")
    out = os.path.join(ROOT, "data_acquisition", "historical_sentiment_long.csv")
    merged.to_csv(out, index=False)
    print(f"[sentiment] {len(merged)} hourly rows (news first, F&G proxy fills gaps) -> {os.path.basename(out)}", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=200)
    ap.add_argument("--symbols", nargs="*", default=SYMBOLS)
    args = ap.parse_args()
    for s in args.symbols:
        fetch_ohlcv(s, args.days)
    fetch_sentiment()


if __name__ == "__main__":
    main()
