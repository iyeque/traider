// Worker entry: routes /agents/trading-account/:name to the TradingAccount DO,
// serves /api/accounts, and falls through to the built React dashboard (ASSETS).

import { routeAgentRequest, getAgentByName } from "agents";
import type { Env } from "./env";
import { TestnetClient, signedIntent, type OrderIntent } from "./testnet";
import type { AccountState } from "./core/types";

// The four live accounts (single source of truth for the unified dashboard).
export const OVERVIEW_ACCOUNTS = ["btc-demo", "eth-demo", "sol-demo", "ada-demo"] as const;
export { TradingAccount } from "./account";

const ACCOUNTS = [
  { name: "btc-demo", symbol: "BTCUSDT" },
  { name: "eth-demo", symbol: "ETHUSDT" },
  { name: "sol-demo", symbol: "SOLUSDT" },
  { name: "ada-demo", symbol: "ADAUSDT" },
];

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const agentResponse = await routeAgentRequest(request, env);
    if (agentResponse) return agentResponse;
    if (url.pathname === "/api/accounts") return Response.json(ACCOUNTS);
    if (url.pathname === "/api/overview") {
      // Unified snapshot: fan out to each DO and return one payload for the SPA.
      const results = await Promise.all(
        OVERVIEW_ACCOUNTS.map(async (name) => {
          try {
            const stub: any = await getAgentByName(env.TRADING_ACCOUNT, name);
            const state: AccountState = await stub.snapshot();
            return { name, symbol: state.symbol, state };
          } catch (e) {
            return { name, symbol: null, state: null, error: String(e instanceof Error ? e.message : e).slice(0, 160) };
          }
        })
      );
      return Response.json({ accounts: results, ts: Date.now() });
    }
    if (url.pathname === "/api/control" && request.method === "POST") {
      // Per-account pause/resume. Matches /api/overview (no separate token): the dashboard is
      // an internal demo/testnet view (accounts are demo, no real keys). If this ever fronts
      // real funds, require an admin token here.
      try {
        const body = await request.json() as { name?: string; action?: "pause" | "resume" };
        if (!body.name || (body.action !== "pause" && body.action !== "resume")) {
          return Response.json({ error: "name + action(pause|resume) required" }, { status: 400 });
        }
        const stub: any = await getAgentByName(env.TRADING_ACCOUNT, body.name);
        const out = await (body.action === "pause" ? stub.pause() : stub.resume());
        return Response.json({ name: body.name, action: body.action, ok: true, state: out });
      } catch (e) {
        return Response.json({ error: String(e instanceof Error ? e.message : e).slice(0, 180) }, { status: 400 });
      }
    }
    if (url.pathname === "/api/executor/intent" && request.method === "POST") {
      if (!env.EXECUTOR_TOKEN || request.headers.get("x-executor-token") !== env.EXECUTOR_TOKEN) {
        return Response.json({ error: "unauthorized" }, { status: 401 });
      }
      if (env.ENABLE_TESTNET_ORDERS !== "true") {
        return Response.json({ error: "testnet orders disabled" }, { status: 403 });
      }
      try {
        const body = await request.json() as OrderIntent;
        return Response.json(await signedIntent(env, body));
      } catch (e) {
        return Response.json({ error: String(e instanceof Error ? e.message : e).slice(0, 180) }, { status: 400 });
      }
    }
    if (url.pathname === "/api/testnet/status") {
      const client = new TestnetClient(env);
      if (!client.configured) return Response.json({ configured: false }, { status: 503 });
      try { return Response.json({ configured: true, ...await client.account() }); }
      catch (e) { return Response.json({ configured: true, ok: false, error: String(e instanceof Error ? e.message : e).slice(0, 180) }, { status: 502 }); }
    }
    if (url.pathname === "/api/testnet/order" && request.method === "POST") {
      if (!env.ADMIN_TOKEN || request.headers.get("x-admin-token") !== env.ADMIN_TOKEN) {
        return Response.json({ error: "unauthorized" }, { status: 401 });
      }
      const body = await request.json() as { side?: string; quantity?: number };
      const side = body.side?.toUpperCase();
      if ((side !== "BUY" && side !== "SELL") || !body.quantity || body.quantity <= 0) {
        return Response.json({ error: "side and positive quantity required" }, { status: 400 });
      }
      if (env.ENABLE_TESTNET_ORDERS !== "true") {
        return Response.json({ error: "testnet order placement disabled (ENABLE_TESTNET_ORDERS)" }, { status: 400 });
      }
      try {
        const o = await new TestnetClient(env).marketOrder("BTCUSDT", side, body.quantity);
        return Response.json(o);
      } catch (e) { return Response.json({ error: String(e instanceof Error ? e.message : e).slice(0, 180) }, { status: 400 }); }
    }
    if (url.pathname.startsWith("/api/")) return Response.json({ error: "not found" }, { status: 404 });
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
