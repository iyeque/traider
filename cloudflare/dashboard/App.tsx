import { useCallback, useEffect, useState } from "react";
import { useAgent } from "agents/react";
import type { TradingAccount } from "../src/account";
import type { AccountState } from "../src/core/types";

const ACCOUNTS = [
  { name: "btc-demo", label: "BTC/USDT" },
  { name: "eth-demo", label: "ETH/USDT" },
  { name: "sol-demo", label: "SOL/USDT" },
  { name: "ada-demo", label: "ADA/USDT" },
];

type Overview = { accounts: { name: string; symbol: string | null; state: AccountState | null; error?: string }[]; ts: number };

export default function App() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(ACCOUNTS[0].name);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/overview", { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setOverview(await r.json());
      setError(null);
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 15000); // poll every 15s: one worker call for all 4 (low DO request volume)
    return () => clearInterval(id);
  }, [load]);

  const control = useCallback(async (name: string, action: "pause" | "resume") => {
    try {
      const r = await fetch("/api/control", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, action }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      load(); // refresh the overview after the control action
    } catch (e) { console.error("control failed", e); }
  }, [load]);

  const accounts = overview?.accounts ?? [];
  const live = accounts.filter((a) => a.state);
  const eq = live.reduce((s, a) => s + (a.state!.equity ?? 0), 0);
  const pnl = live.reduce((s, a) => s + (a.state!.realizedPnl ?? 0), 0);
  const fees = live.reduce((s, a) => s + (a.state!.feesPaid ?? 0), 0);
  const trades = live.reduce((s, a) => s + (a.state!.tradeCount ?? 0), 0);
  const anyHalted = live.some((a) => a.state!.halted);
  const anyPaused = live.some((a) => a.state!.paused);
  const stale = live.filter((a) => a.state!.lastTick && Date.now() - a.state!.lastTick > 180000).length;

  return (
    <div className="shell">
      <header>
        <h1>TRAIDER <span>unified dashboard</span></h1>
        <div className="meta">
          {overview ? <>updated {new Date(overview.ts).toLocaleTimeString()}</> : <>connecting…</>}
          {anyHalted && <span className="flag warn">HALTED account(s)</span>}
          {anyPaused && <span className="flag">paused account(s)</span>}
          {stale > 0 && <span className="flag warn">{stale} stale tick(s)</span>}
        </div>
      </header>

      {error && <div className="banner warn">overview error: {error}</div>}

      <section className="cards">
        <Stat label="Portfolio equity" value={`$${eq.toFixed(2)}`} />
        <Stat label="Realized PnL" value={`$${pnl.toFixed(2)}`} cls={pnl >= 0 ? "pos" : "neg"} />
        <Stat label="Fees paid" value={`$${fees.toFixed(2)}`} />
        <Stat label="Trades" value={String(trades)} />
        <Stat label="Accounts" value={`${live.length}/4`} sub={accounts.some((a) => a.error) ? "some errored" : "ok"} />
        <Stat label="Sentiment" value={live[0] ? (live[0].state!.sentiment).toFixed(2) : "—"} sub="feed (shared)" />
      </section>

      <section className="grid4">
        {ACCOUNTS.map((a) => {
          const entry = accounts.find((x) => x.name === a.name);
          const st = entry?.state ?? null;
          return <AccountCard key={a.name} name={a.name} label={a.label} state={st} selected={selected === a.name} onSelect={() => setSelected(a.name)} control={(action) => control(a.name, action)} />;
        })}
      </section>

      {selected && <AccountDetail name={selected} overview={overview} />}

      <footer>
        Demo/testnet accounts simulate trades against live Binance public market data. Each account is a
        Durable Object with its own SQLite ledger. Unified view polls <code>/api/overview</code> (one worker
        call for all 4) every 15s to keep DO request volume low. Demo accounts have no keys and place no real orders.
      </footer>
    </div>
  );
}

function AccountCard({ name, label, state, selected, onSelect, control }: {
  name: string; label: string; state: AccountState | null; selected: boolean; onSelect: () => void; control?: (action: "pause" | "resume") => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const doControl = async (action: "pause" | "resume") => {
    if (!control || busy) return;
    setBusy(true);
    try { await control(action); } finally { setBusy(false); }
  };
  return (
    <div className={`card account ${selected ? "on" : ""}`} onClick={onSelect} style={{ cursor: "pointer" }}>
      <div className="acct-head">
        <strong>{label}</strong>
        <span className={`pill ${state ? "ok" : "warn"}`}>{state ? (state.paused ? "paused" : state.halted ? "halted" : "live") : "connecting"}</span>
      </div>
      <div className="sub" onClick={(e) => e.stopPropagation()} style={{ cursor: "default" }}>
        <button className="mini" disabled={busy || !state} onClick={(e) => { e.stopPropagation(); doControl("resume"); }}>Start</button>
        <button className="mini danger" disabled={busy || !state} onClick={(e) => { e.stopPropagation(); doControl("pause"); }}>Stop</button>
      </div>
      {!state ? <div className="empty">connecting…</div> : (
        <>
          <div className="sub">{state.symbol} · v{state.configVersion?.slice(-8) ?? "?"}</div>
          <div className="big">${state.equity.toFixed(2)}</div>
          <div className="sub">
            pnl <span className={state.realizedPnl >= 0 ? "pos" : "neg"}>{state.realizedPnl >= 0 ? "+" : ""}{state.realizedPnl.toFixed(2)}</span>
            {" · "}fees ${state.feesPaid.toFixed(2)}
          </div>
          <Sparkline points={state.equityHistory.map((p) => p.equity)} />
          <div className="sub">
            trades {state.tradeCount} ({state.wins}W/{state.losses}L)
            {state.openPositions.length > 0 && <> · {state.openPositions.length} open</>}
          </div>
          <div className="sub">
            sent {state.sentiment.toFixed(2)} · fg {state.fearGreed} · {state.regime}
          </div>
          <div className="sub tiny">ticks {state.ticks} · last {state.lastTick ? new Date(state.lastTick).toLocaleTimeString() : "—"}</div>
          {state.halted && <div className="banner halt small">HALTED — {state.haltReason}</div>}
          {state.lastError && <div className="banner warn small">{state.lastError}</div>}
        </>
      )}
    </div>
  );
}

function AccountDetail({ name, overview }: { name: string; overview: Overview | null }) {
  const agent = useAgent<TradingAccount, AccountState>({ agent: "trading-account", name });
  const state = agent.state as AccountState | undefined;
  const [busy, setBusy] = useState(false);
  const call = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } catch (e) { console.error(e); } finally { setBusy(false); }
  };
  const entry = overview?.accounts.find((a) => a.name === name);
  const st = entry?.state ?? state ?? null;

  return (
    <main>
      {st?.halted && <div className="banner halt">HALTED — {st.haltReason}</div>}
      {st?.paused && <div className="banner pause">PAUSED — ticks skipped until resumed</div>}
      {st?.lastError && <div className="banner warn">gate: {st.lastError}</div>}

      <section className="cards">
        <Stat label="Equity" value={`$${(st?.equity ?? 0).toFixed(2)}`} />
        <Stat label="Free balance" value={`$${(st?.balance ?? 0).toFixed(2)}`} />
        <Stat label="Realized PnL" value={`$${(st?.realizedPnl ?? 0).toFixed(2)}`} cls={(st?.realizedPnl ?? 0) >= 0 ? "pos" : "neg"} />
        <Stat label="Win rate" value={`${((st?.wins ?? 0) + (st?.losses ?? 0) > 0 ? ((st!.wins / (st!.wins + st!.losses)) * 100).toFixed(1) : "0.0")}%`} sub={`${st?.wins ?? 0}W / ${st?.losses ?? 0}L`} />
        <Stat label="Trades" value={String(st?.tradeCount ?? 0)} sub={`fees $${(st?.feesPaid ?? 0).toFixed(2)}`} />
        <Stat label="Regime" value={st?.regime ?? "—"} sub={`signal: ${st?.lastSignal ?? "—"}`} />
        <Stat label="Sentiment" value={(st?.sentiment ?? 0).toFixed(2)} sub={`Fear & Greed ${st?.fearGreed ?? "—"}`} />
        <Stat label="Ticks" value={String(st?.ticks ?? 0)} sub={st?.lastTick ? new Date(st.lastTick).toLocaleTimeString() : "—"} />
      </section>

      <section className="card">
        <h2>Equity</h2>
        <Sparkline points={(st?.equityHistory ?? []).map((p) => p.equity)} />
      </section>

      <section className="card">
        <h2>Open positions ({st?.openPositions.length ?? 0})</h2>
        <table>
          <thead><tr><th>Strategy</th><th>Side</th><th>Qty</th><th>Entry</th><th>SL</th><th>TP</th><th>Invalidation</th></tr></thead>
          <tbody>
            {(st?.openPositions ?? []).length === 0 && <tr><td colSpan={7} className="empty">flat</td></tr>}
            {(st?.openPositions ?? []).map((p) => (
              <tr key={p.id}>
                <td>{p.strategy}</td><td className={p.side === "buy" ? "pos" : "neg"}>{p.side}</td>
                <td>{p.qty.toFixed(6)}</td><td>{p.entryPrice.toFixed(2)}</td>
                <td>{p.sl?.toFixed(2) ?? "—"}</td><td>{p.tp?.toFixed(2) ?? "—"}</td>
                <td>{p.invalidation?.toFixed(2) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Recent trades</h2>
        <table>
          <thead><tr><th>Time</th><th>Side</th><th>Qty</th><th>Price</th><th>Fee</th><th>PnL</th><th>Status</th><th>Strategy</th></tr></thead>
          <tbody>
            {(st?.recentTrades ?? []).length === 0 && <tr><td colSpan={8} className="empty">no trades yet — the safety gate blocks entries when sentiment is bearish (faithful to the Python bot)</td></tr>}
            {[...(st?.recentTrades ?? [])].reverse().slice(0, 15).map((t) => (
              <tr key={t.id}>
                <td>{new Date(t.ts).toLocaleTimeString()}</td>
                <td className={t.side === "buy" ? "pos" : "neg"}>{t.side}</td>
                <td>{t.qty.toFixed(6)}</td><td>{t.price.toFixed(2)}</td><td>{t.fee.toFixed(4)}</td>
                <td className={t.pnl >= 0 ? "pos" : "neg"}>{t.pnl ? t.pnl.toFixed(2) : "—"}</td>
                <td>{t.status}</td><td>{t.strategy}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card controls">
        <h2>Controls</h2>
        <div className="row">
          <button disabled={busy} onClick={() => call(() => agent.stub.forceTick())}>Tick now</button>
          {st?.paused
            ? <button disabled={busy} onClick={() => call(() => agent.stub.resume())}>Resume</button>
            : <button disabled={busy} onClick={() => call(() => agent.stub.pause())}>Pause</button>}
          <button disabled={busy} className="danger" onClick={() => call(() => agent.stub.resetAccount())}>Reset account</button>
        </div>
        <ConfigPanel state={st} apply={(patch) => call(() => agent.stub.updateConfig(patch))} busy={busy} />
      </section>
    </main>
  );
}

function Stat({ label, value, sub, cls }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="stat card">
      <div className="label">{label}</div>
      <div className={`value ${cls ?? ""}`}>{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return <div className="empty">collecting equity points…</div>;
  const w = 800, h = 120;
  const min = Math.min(...points), max = Math.max(...points);
  const span = max - min || 1;
  const path = points.map((p, i) => `${(i / (points.length - 1)) * w},${h - ((p - min) / span) * (h - 10) - 5}`).join(" ");
  const up = points[points.length - 1] >= points[0];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="spark" preserveAspectRatio="none">
      <polyline points={path} fill="none" stroke={up ? "#2dd4a7" : "#e86a4a"} strokeWidth="2" />
    </svg>
  );
}

function ConfigPanel({ state, apply, busy }: { state: AccountState | null | undefined; apply: (p: Record<string, number | boolean>) => void; busy: boolean }) {
  const [minSent, setMinSent] = useState(String(state?.config.sentimentThresholdPositive ?? 0));
  const [risk, setRisk] = useState(String(state?.config.riskPerTradePercent ?? 1));
  const [bb, setBb] = useState(!!state?.config.useBollingerBands);
  return (
    <div className="row config">
      <label>min sentiment <input value={minSent} onChange={(e) => setMinSent(e.target.value)} /></label>
      <label>risk % <input value={risk} onChange={(e) => setRisk(e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={bb} onChange={(e) => setBb(e.target.checked)} /> Bollinger</label>
      <button disabled={busy || !state} onClick={() => apply({ sentimentThresholdPositive: Number(minSent), riskPerTradePercent: Number(risk), useBollingerBands: bb })}>
        Apply config
      </button>
    </div>
  );
}
