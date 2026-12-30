# Sentiment gate — how to confirm it, and data vs threshold (2026-12-09)

## What the gate is
- `sentiment` = weighted composite of news headline polarity (AFINN-165) from
  GDELT / CryptoPanic / NewsAPI / RSS, plus Fear&Greed as a fallback proxy.
  Worker uses a STATIC AFINN lexifier; the Python bot used TextBlob
  (documented deviation).
- Entry requires `sentiment >= threshold` (BTC/SOL/ADA = 0.0, ETH = 0.1).
- `sentimentStale` / proxy fallback: if no sources, sentiment = (fearGreed-50)/50.

## Live reading on SOLUSDT (e2e coin), 2026-12-09
  sentiment = -0.115   fearGreed = 5   sources = 3   stale = False
  bySource = {rss1: +0.054, rss4: -0.218, rss6: -0.182}
Interpretation: FRESH, real, multi-source news polarity, net mildly negative,
corroborated by Fear&Greed=5 (extreme fear). The gate CORRECTLY blocks.
-> The market is plausibly not a good entry right now; this is a real signal,
   not noise or a stale/proxy number.

## More data vs lower threshold — recommendation
1. Do NOT lower the threshold to force fills for the "strategy e2e" proof.
   - Lowering to let it trade in a fearful, negative-news regime would prove
     PLUMBING (fills) but not the EDGE, and risks losing trades in the worst regime.
   - Keep the gate faithful for the edge proof; wait for sentiment >= 0 on SOL.
2. "More data / robustness" improves SIGNAL TRUSTWORTHINESS (not an entry trigger):
   - add more sources (CryptoPanic/NewsAPI if keys available; currently 3 RSS sources),
   - require cross-source agreement / median instead of mean (so one noisy source
     can't flip the gate),
   - track stale-vs-proxy clearly (already done),
   - document the AFINN-vs-TextBlob deviation and consider aligning the scoring.
   These make the gate more reliable; they will NOT make -0.115 positive.
3. If you need fills NOW, run a SEPARATE, clearly-labeled "plumbing/fill test"
   with a temporarily lowered threshold, distinct from the strategy e2e proof,
   and revert the threshold afterward. Don't conflate the two.

## Rule of thumb
- Gate is a REGIME filter, not a volume knob. Use it to avoid bad-regime entries.
- More data = better estimate of "is sentiment actually okay".
- Lower threshold = trade in worse regimes (changes what you're proving).
