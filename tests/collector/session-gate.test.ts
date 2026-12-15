import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdapterRegistry, binanceVisionAdapter } from "@invest/adapters";
import { CollectorScheduler, nextRunAfter, sessionBoundAsset, type CollectionPlan } from "@invest/collector";
import { parseConfigText, type ConfigSnapshot } from "@invest/config";

const SLOT = 600_000;
const START = Date.parse("2026-09-28T12:00:00Z");
const response = () => ({ ok: true as const, value: { status: 200, headers: {}, body: new TextEncoder().encode("{}"), receivedAt: new Date().toISOString(), serverDate: null, clockSkewMs: null, egressProfileUsed: "direct" as const, url: "https://example.invalid" } });

async function setup(assetClasses: readonly ("equity" | "crypto")[], openAt: number, closeAt = Number.MAX_SAFE_INTEGER) {
  const loaded = parseConfigText(await readFile("config/portfolio.yaml", "utf8"));
  if (!loaded.ok) throw new Error("config");
  const base = loaded.config.instruments.find(i => i.id === "btc-usd")!, binding = base.sourceBindings.find(b => b.sourceId === "binance-vision")!;
  const fetch = vi.fn(async () => response());
  const registry = new AdapterRegistry();
  registry.register({ ...binanceVisionAdapter, capabilities: ["quote"], fetch, parse: () => ({ ok: true, value: {} }), normalize: () => ({ ok: true, value: { kind: "candles", value: [] } }) });
  const config = {
    ...loaded.config,
    sources: loaded.config.sources.filter(s => s.id === "binance-vision").map(s => ({ ...s, rateLimit: { ...s.rateLimit, requestsPerSecond: 1000, burst: 100 } })),
    instruments: assetClasses.map((assetClass, i) => ({ ...base, assetClass, id: `test-${i}`, sourceBindings: [{ ...binding, capabilities: ["quote" as const], instrumentId: `test-${i}`, cadenceSeconds: 30, staleAfterSeconds: 120 }] })),
  };
  const snapshot: ConfigSnapshot = { config, generation: 1, sha256: "test", loadedAt: new Date().toISOString() };
  const collection: CollectionPlan = { minCadenceSeconds: 600, resumeAt: at => at < openAt ? openAt : at < closeAt ? at : closeAt + 86_400_000 };
  const scheduler = new CollectorScheduler({ appendRawEvent: async () => 1, appendQuotes: async () => {}, appendCandles: async () => {}, recordSourceHealth: async () => {} } as never, {} as never, registry, async () => null, { onDemand: true, automaticStocks: true, collection });
  await scheduler.start(snapshot);
  const calls = (id: string) => fetch.mock.calls.filter(call => (call as unknown as [{ instrument: { id: string } }])[0].instrument.id === id).length;
  return { scheduler, snapshot, fetch, calls };
}

afterEach(() => vi.useRealTimers());

describe("session-gated collection", () => {
  it("runs bindings at or below the floor on shared wall-clock slots", () => {
    expect(nextRunAfter(Date.parse("2026-09-28T13:00:40Z"), 30, 600)).toBe(Date.parse("2026-09-28T13:10:00Z"));
    expect(nextRunAfter(Date.parse("2026-09-28T13:10:00Z"), 600, 600)).toBe(Date.parse("2026-09-28T13:20:00Z"));
    // Slower bindings and an absent floor keep the configured cadence with its jitter.
    expect(nextRunAfter(START, 21_600, 600, () => 0.5)).toBe(START + 21_600_000);
    expect(nextRunAfter(START, 30, 0, () => 0)).toBe(START + 27_000);
    expect(sessionBoundAsset("equity") && sessionBoundAsset("option")).toBe(true);
    expect(sessionBoundAsset("crypto") || sessionBoundAsset("preciousMetal")).toBe(false);
  });

  it("backfills once at start, stays idle while the market is closed and collects every slot once it opens", async () => {
    vi.useFakeTimers(); vi.setSystemTime(START);
    const { scheduler, calls, snapshot } = await setup(["equity"], START + 3_600_000, START + 3 * 3_600_000);
    try {
      await vi.advanceTimersByTimeAsync(10);
      expect(calls("test-0")).toBe(1);
      expect(scheduler.status()).toMatchObject({ collectionOpen: false, collectionResumesAt: "2026-09-28T13:00:00.000Z", pausedJobs: 1 });
      await vi.advanceTimersByTimeAsync(3_600_000 - 2000);
      expect(calls("test-0")).toBe(1);
      // A stock added to the watch list while the market is closed is backfilled once as well.
      const added = { ...snapshot.config.instruments[0]!, id: "new-stock", sourceBindings: snapshot.config.instruments[0]!.sourceBindings.map(b => ({ ...b, instrumentId: "new-stock" })) };
      await scheduler.applySnapshot({ ...snapshot, generation: 2, config: { ...snapshot.config, instruments: [...snapshot.config.instruments, added] } });
      await vi.advanceTimersByTimeAsync(10);
      expect([calls("test-0"), calls("new-stock")]).toEqual([1, 1]);
      // Open: one run per ten-minute slot, not one per 30-second binding cadence.
      await vi.advanceTimersByTimeAsync(2000);
      expect(calls("test-0")).toBe(2);
      expect(scheduler.status()).toMatchObject({ collectionOpen: true, collectionResumesAt: null, pausedJobs: 0 });
      await vi.advanceTimersByTimeAsync(SLOT - 3000);
      expect(calls("test-0")).toBe(2);
      await vi.advanceTimersByTimeAsync(3 * SLOT);
      expect([calls("test-0"), calls("new-stock")]).toEqual([5, 5]);
      // Closed again: nothing until the next session, even while the stock is being viewed.
      await vi.advanceTimersByTimeAsync(2 * 3_600_000);
      const atClose = calls("test-0");
      scheduler.setInterest("browser-tab-1", "test-0");
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(calls("test-0")).toBe(atClose);
    } finally { await scheduler.stop(); }
  });

  it("keeps refreshing a viewed around-the-clock instrument while the stock market is closed", async () => {
    vi.useFakeTimers(); vi.setSystemTime(START);
    const { scheduler, calls } = await setup(["crypto"], START + 86_400_000);
    try {
      // Not held and not viewed: on-demand instruments stay paused as before.
      await vi.advanceTimersByTimeAsync(SLOT);
      expect(calls("test-0")).toBe(0);
      scheduler.setInterest("browser-tab-1", "test-0");
      await vi.advanceTimersByTimeAsync(10);
      expect(calls("test-0")).toBe(1);
      // The browser renews its 90-second lease every minute; two more slots pass in twenty minutes.
      for (let i = 0; i < 20; i++) { scheduler.setInterest("browser-tab-1", "test-0"); await vi.advanceTimersByTimeAsync(60_000); }
      expect(calls("test-0")).toBe(3);
      // Once the tab is closed the lease expires and collection stops.
      await vi.advanceTimersByTimeAsync(3 * SLOT);
      expect(calls("test-0")).toBe(3);
    } finally { await scheduler.stop(); }
  });

  it("does not call a quote stale while its next collection is not yet due", async () => {
    const open = Date.parse("2026-09-28T13:00:00Z"), close = Date.parse("2026-09-28T20:11:00Z");
    const { scheduler } = await setup(["equity"], open, close);
    try {
      const binding = { cadenceSeconds: 30, staleAfterSeconds: 120 };
      // In session: the next slot plus the binding's tolerance.
      expect(scheduler.plannedStaleAfterSeconds("equity", binding, Date.parse("2026-09-28T14:00:40Z"))).toBe(560 + 120);
      // Closing quote: nothing is due before the next session opens.
      expect(scheduler.plannedStaleAfterSeconds("equity", binding, Date.parse("2026-09-28T20:10:30Z"))).toBe((close + 86_400_000 - Date.parse("2026-09-28T20:10:30Z")) / 1000 + 120);
      // Around-the-clock assets follow the slots only; slower bindings keep their own cadence.
      expect(scheduler.plannedStaleAfterSeconds("crypto", binding, Date.parse("2026-09-28T20:10:30Z"))).toBe(570 + 120);
      expect(scheduler.plannedStaleAfterSeconds("crypto", { cadenceSeconds: 3600, staleAfterSeconds: 300 }, START)).toBe(3960 + 300);
      const ungated = new CollectorScheduler({} as never, {} as never, new AdapterRegistry(), async () => null, { onDemand: true });
      expect(ungated.plannedStaleAfterSeconds("equity", binding, START)).toBe(120);
      expect(ungated.status()).toMatchObject({ collectionOpen: null, collectionResumesAt: null });
    } finally { await scheduler.stop(); }
  });
});
