import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { accountPerformance, BrokerSnapshotSchema, clusterReviewGroups, deliverySettlement, optionEventAction, optionEventNote, reviewExecutionDetails, tradingCaseMetrics, type BrokerTrade } from "@invest/domain";
import { createStorageDriver } from "@invest/storage";
import { applyTradierOptionEvents, syncBroker, tradierOptionEvents, type BrokerReader } from "../../apps/server/src/brokers.js";
import { pairedReviewFills, syncAutomaticTradingCases } from "../../apps/server/src/auto-trading-review.js";
import { availableReviewFills, currentTradingCases, tradingReviewRequest } from "../../apps/server/src/trading-review.js";

const dirs: string[] = [];
afterEach(async () => { for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true }); });

// An 80/77 put credit spread whose short 80 put is assigned the night it was opened (100 shares bought at 80 with
// a 9 USD assignment fee), the shares sold the next morning, and an unrelated long put that expires.
const tradeEvent = (date: string, symbol: string, quantity: number, price: number, amount: number, commission = 0) => ({ type: "trade", date: `${date}T00:00:00Z`, amount, trade: { symbol, quantity, price, commission, trade_type: /\d{6}[CP]\d{8}$/.test(symbol) ? "option" : "equity", description: symbol } });
const optionEvent = (date: string, symbol: string, quantity: number, type: string) => ({ type: "option", date: `${date}T00:00:00Z`, amount: 0, option: { symbol, description: symbol, quantity, option_type: type } });
const SHORT_PUT = "HYG261016P00080000", LONG_PUT = "HYG261016P00077000", EXPIRED = "INTC261002P00115000";
const history = [
  tradeEvent("2026-10-02", "HYG", -100, 77.22, 7721.83),
  optionEvent("2026-10-02", EXPIRED, -1, "optexp"),
  tradeEvent("2026-10-01", EXPIRED, 1, 0.24, -24.11),
  tradeEvent("2026-10-01", SHORT_PUT, -1, 3.13, 312.88),
  tradeEvent("2026-10-01", "HYG", 100, 80, -8009, 9),
  tradeEvent("2026-10-01", LONG_PUT, 1, 0.48, -48.11),
  optionEvent("2026-10-01", SHORT_PUT, 1, "assignment"),
  { type: "wire", date: "2026-09-01T00:00:00Z", amount: 500, wire: { description: "deposit" } },
];
const spreadOrder = { id: 771, status: "filled", class: "multileg", symbol: "HYG", leg: [
  { id: 772, status: "filled", side: "buy_to_open", option_symbol: LONG_PUT, exec_quantity: 1, avg_fill_price: 0.48, transaction_date: "2026-10-01T19:41:54.915Z", create_date: "2026-10-01T19:41:50.000Z" },
  { id: 773, status: "filled", side: "sell_to_open", option_symbol: SHORT_PUT, exec_quantity: 1, avg_fill_price: 3.13, transaction_date: "2026-10-01T19:41:54.915Z", create_date: "2026-10-01T19:41:50.000Z" }] };
const reader = (events: unknown[], orders: unknown[] = [], seen: URL[] = []): BrokerReader => async url => {
  seen.push(url);
  if (url.pathname.endsWith("profile")) return '{"profile":{"account":{"account_number":"A-test"}}}';
  if (url.pathname.endsWith("positions")) return JSON.stringify({ positions: { position: { id: 1, symbol: LONG_PUT, quantity: 1, cost_basis: 48 } } });
  if (url.pathname.endsWith("balances")) return '{"balances":{"total_equity":500,"total_cash":400,"open_pl":0,"close_pl":0}}';
  if (url.pathname.endsWith("history")) return JSON.stringify({ history: { event: events } });
  if (url.pathname.endsWith("gainloss")) return '{"gainloss":"null"}';
  if (url.pathname.endsWith("orders")) return JSON.stringify({ orders: orders.length ? { order: orders } : "null" });
  throw new Error("unexpected route");
};
const sync = async (events: unknown[] = history, orders: unknown[] = [spreadOrder], seen: URL[] = []) => (await syncBroker("tradier", { TRADIER_ACCESS_TOKEN: "test-token" }, reader(events, orders, seen)))[0]!;
const executed = (id: string, symbol: string, side: "buy" | "sell", tradedAt: string, quantity: string, price: string, netCash: string | null, extra: Partial<BrokerTrade> = {}): BrokerTrade =>
  ({ id, externalId: null, symbol, side, quantity, price, fees: "0", netCash, currency: "USD", tradedAt, timePrecision: "day", assetType: /\d{6}[CP]\d{8}$/.test(symbol) ? "option" : "equity", ...extra });
const events = (rows: unknown[]) => tradierOptionEvents(rows as Parameters<typeof tradierOptionEvents>[0]).events;

describe("Tradier option assignment, exercise and expiration", () => {
  it("reads option events with the trade history and settles an assigned short put into the delivered shares", async () => {
    const seen: URL[] = [];
    const snapshot = await sync(history, [spreadOrder], seen);
    // One unfiltered history request delivers trades and option events together.
    expect(seen.filter(u => u.pathname.endsWith("history")).map(u => u.search)).toEqual(["?limit=1000&page=1"]);
    expect(snapshot.trades).toHaveLength(7);
    const bySymbol = (symbol: string) => snapshot.trades.filter(t => t.symbol === symbol);
    const assigned = bySymbol(SHORT_PUT).find(t => t.optionEvent)!, delivery = bySymbol("HYG").find(t => t.side === "buy")!, expired = bySymbol(EXPIRED).find(t => t.optionEvent)!;
    // The option closes at zero cash; the delivered shares keep every recorded field and gain the premium link.
    expect(assigned).toMatchObject({ side: "buy", quantity: "1", price: "0", netCash: "0", fees: "0", positionEffect: "close", effectSource: "event", tradedAt: "2026-10-01",
      optionEvent: { kind: "assignment", role: "option", optionSymbol: SHORT_PUT, contracts: "1", premiumPrice: "3.13", basisTransfer: "-312.88" } });
    expect(delivery).toMatchObject({ side: "buy", quantity: "100", price: "80", netCash: "-8009", fees: "9",
      optionEvent: { kind: "assignment", role: "delivery", optionSymbol: SHORT_PUT, contracts: "1", strike: "80", premiumPrice: "3.13", basisTransfer: "312.88", eventId: assigned.optionEvent!.eventId } });
    expect(delivery.positionEffect ?? null).toBeNull();
    expect(deliverySettlement(delivery)).toEqual({ strike: "80", premiumPrice: "3.13", premiumReceived: true, effectivePrice: "76.87", netPrice: "76.9612" });
    expect(optionEventNote(delivery)).toBe(`${SHORT_PUT} 被指派买入：行权价 80 − 权利金 3.13 = 实际成本 76.87/股（含全部费用 76.9612/股）`);
    expect(optionEventAction(delivery)).toBe("被指派买入（按行权价交割）"); expect(optionEventAction(assigned)).toContain("被指派");
    expect(expired).toMatchObject({ side: "sell", quantity: "1", price: "0", netCash: "0", positionEffect: "close", effectSource: "event", tradedAt: "2026-10-02", optionEvent: { kind: "expiration", role: "option", basisTransfer: null } });
    expect(bySymbol("HYG").find(t => t.side === "sell")!.optionEvent ?? null).toBeNull();
    expect(snapshot.notes.some(n => n.includes("行权价 ∓ 权利金"))).toBe(true);
    // Ids are stable across syncs, so the stored snapshot never accumulates duplicates.
    expect((await sync()).trades.map(t => t.id).sort()).toEqual(snapshot.trades.map(t => t.id).sort());

    // Settlement: the share round trip earns 7721.83 − (8009 − 312.88) = 25.71, the assigned put 0, the expired put −24.11.
    const held = { ...snapshot, positions: snapshot.positions.map(p => ({ ...p, multiplier: "100" })) };
    const performance = accountPerformance([held], [], new Map([[LONG_PUT, "0.3"]]), "2026-10-03T16:00:00Z");
    expect(performance).toMatchObject({ realizedNet: "1.6", unrealizedNet: "-18.11", positions: 1, valuedPositions: 1 });
    expect(performance.missing.join()).not.toContain("尚未核对");
    // Without the events the premium and the expired put never settle.
    const before = accountPerformance([await sync(history.filter(e => e.type !== "option"))], [], new Map([[LONG_PUT, "0.3"]]), "2026-10-03T16:00:00Z");
    expect(before.realizedNet).toBe("-287.17"); expect(before.missing.join()).toContain(`${SHORT_PUT}：成交余额与当前持仓或开仓依据尚未核对`);
  });

  it("covers call assignment, exercise, partial assignment and refuses to derive a premium from unordered same-day trades", () => {
    const apply = (trades: BrokerTrade[], rows: unknown[]) => applyTradierOptionEvents(trades, events(rows), "tradier:live:A");
    // Short call assigned: shares are sold at the strike and the premium raises the proceeds.
    const call = apply([executed("c1", "XYZ261016C00050000", "sell", "2026-10-01", "2", "1.5", "299.8"), executed("s1", "XYZ", "sell", "2026-10-09", "200", "50", "9991")], [optionEvent("2026-10-09", "XYZ261016C00050000", 2, "ASSIGNMENT")]);
    const called = call.trades.find(t => t.id === "s1")!;
    expect(called.optionEvent).toMatchObject({ kind: "assignment", role: "delivery", contracts: "2", basisTransfer: "299.8" });
    expect(deliverySettlement(called)).toMatchObject({ effectivePrice: "51.5", netPrice: "51.454" });
    expect(optionEventNote(called)).toContain("行权价 50 + 权利金 1.5 = 实际卖出价 51.5/股");
    // Long call exercised: shares are bought at the strike and the premium paid raises the cost.
    const exercise = apply([executed("o1", "XYZ261016C00050000", "buy", "2026-10-01", "1", "2", "-200.11"), executed("s1", "XYZ", "buy", "2026-10-16", "100", "50", "-5000")], [optionEvent("2026-10-16", "XYZ261016C00050000", -1, "exercise")]);
    const bought = exercise.trades.find(t => t.id === "s1")!;
    expect(bought.optionEvent).toMatchObject({ kind: "exercise", basisTransfer: "-200.11" });
    expect(deliverySettlement(bought)).toMatchObject({ premiumReceived: false, effectivePrice: "52", netPrice: "52.0011" });
    expect(exercise.trades.at(-1)).toMatchObject({ side: "sell", positionEffect: "close", optionEvent: { role: "option", basisTransfer: "200.11" } });
    // One of two short puts assigned: only its average share of the premium moves; an ordinary same-day purchase at another price is left alone.
    const partial = apply([executed("p1", "XYZ261016P00050000", "sell", "2026-10-01", "2", "1", "199.8"), executed("s1", "XYZ", "buy", "2026-10-09", "100", "50", "-5009"), executed("s2", "XYZ", "buy", "2026-10-09", "100", "49.5", "-4950")], [optionEvent("2026-10-09", "XYZ261016P00050000", 1, "assignment")]);
    expect(partial.trades.find(t => t.id === "s1")!.optionEvent).toMatchObject({ basisTransfer: "99.9", contracts: "1" });
    expect(partial.trades.find(t => t.id === "s2")!.optionEvent ?? null).toBeNull();
    // Both sides traded on the opening day with dates only: the premium of what stayed open is not guessed.
    const unordered = apply([executed("a", "XYZ261016P00050000", "sell", "2026-10-01", "1", "1", "99.9"), executed("b", "XYZ261016P00050000", "buy", "2026-10-01", "1", "0.8", "-80.1"), executed("c", "XYZ261016P00050000", "sell", "2026-10-01", "1", "1.2", "119.9"), executed("s1", "XYZ", "buy", "2026-10-09", "100", "50", "-5009")], [optionEvent("2026-10-09", "XYZ261016P00050000", 1, "assignment")]);
    expect(unordered.trades.find(t => t.id === "s1")!.optionEvent).toMatchObject({ role: "delivery", basisTransfer: null, premiumPrice: null });
    expect(unordered.trades.at(-1)!.optionEvent).toMatchObject({ role: "option", basisTransfer: null });
    expect(unordered.notes.join()).toContain("同日开平顺序未知");
    // No share trade at the strike, an event that does not match the open balance, and an unreadable row only add notes.
    const unmatched = apply([executed("p1", "XYZ261016P00050000", "sell", "2026-10-01", "1", "1", "99.9")], [optionEvent("2026-10-09", "XYZ261016P00050000", 1, "assignment")]);
    expect(unmatched.trades.at(-1)!.optionEvent).toMatchObject({ basisTransfer: null }); expect(unmatched.notes.join()).toContain("未能唯一匹配");
    expect(apply([], [optionEvent("2026-10-09", "XYZ261016P00050000", 1, "assignment")]).notes.join()).toContain("与此前成交余额不符");
    expect(tradierOptionEvents([{ type: "option", date: "2026-10-09T00:00:00Z", amount: 0, option: { description: "Expired", quantity: -1, option_type: "OPTEXP" } }])).toMatchObject({ events: [], notes: [expect.stringContaining("未能识别")] });
    // Two identical events on one day keep separate records with distinct ids.
    const twice = apply([executed("p1", "XYZ261016P00050000", "buy", "2026-10-01", "2", "1", "-200.2")], [optionEvent("2026-10-16", "XYZ261016P00050000", -1, "optexp"), optionEvent("2026-10-16", "XYZ261016P00050000", -1, "optexp")]);
    expect(new Set(twice.trades.filter(t => t.optionEvent).map(t => t.id)).size).toBe(2);
  });

  it("puts the delivered shares into the option strategy's case and reports cost as strike minus premium", async () => {
    const dir = await mkdtemp(join(tmpdir(), "option-assignment-")); dirs.push(dir);
    const storage = createStorageDriver("node-sqlite", join(dir, "test.sqlite")); await storage.open(); await storage.migrate();
    try {
      // Before the events are read: the spread and the shares are separate automatic cases; the lone put has no close yet.
      await storage.saveBrokerSnapshots([BrokerSnapshotSchema.parse(await sync(history.filter(e => e.type !== "option")))]);
      await syncAutomaticTradingCases(storage);
      const split = await storage.getTradingCases();
      expect(split.map(c => c.fills.length).sort()).toEqual([2, 2]);
      expect(tradingCaseMetrics((await currentTradingCases(storage)).find(c => c.fills.every(f => f.symbol === "HYG"))!)).toMatchObject({ state: "closed", netPnl: "-287.17" });

      await storage.saveBrokerSnapshots([BrokerSnapshotSchema.parse(await sync())]);
      const fills = await availableReviewFills(storage);
      const cluster = clusterReviewGroups(pairedReviewFills(fills)).find(c => c.underlying === "HYG")!;
      expect(cluster).toMatchObject({ evidence: "event", autoMerge: true, structure: { recognized: true, label: expect.stringContaining("看多认沽价差") } });
      expect(cluster.groups).toHaveLength(3); expect(cluster.basis).toContain(`${SHORT_PUT} 于 2026-10-01 被指派`);
      await syncAutomaticTradingCases(storage); await syncAutomaticTradingCases(storage);

      const cases = await currentTradingCases(storage);
      expect(cases).toHaveLength(2);
      const strategy = cases.find(c => c.fills.some(f => f.symbol === "HYG"))!;
      expect(strategy.fills.map(f => f.symbol).sort()).toEqual(["HYG", "HYG", LONG_PUT, SHORT_PUT, SHORT_PUT]);
      expect(strategy.title).toContain("看多认沽价差"); expect(strategy.pairingBasis).toContain("自动合并"); expect(strategy.pairingBasis).toContain("被指派");
      expect(strategy.linkHistory.some(l => l.mergedFrom?.length === 1)).toBe(true);
      // The long put is still open, so the strategy is not scored yet; each leg already shows its settled result.
      expect(tradingCaseMetrics(strategy)).toMatchObject({ state: "open", netPnl: null });
      const detail = reviewExecutionDetails(strategy);
      expect(detail.strategy.label).toContain("看多认沽价差");
      const leg = (symbol: string) => detail.legs.find(l => l.symbol === symbol)!;
      expect(leg("HYG")).toMatchObject({ deliveredByEvent: true, openingPrice: "80", closingPrice: "77.22", netQuantity: "0", pnl: "25.71", settlement: [expect.stringContaining("行权价 80 − 权利金 3.13 = 实际成本 76.87/股")] });
      expect(leg(SHORT_PUT)).toMatchObject({ deliveredByEvent: false, direction: "short", openingPrice: "3.13", closingPrice: "0", netQuantity: "0", pnl: "0", settlement: [expect.stringContaining("权利金 312.88 已计入交割正股的成本")] });
      expect(leg(LONG_PUT)).toMatchObject({ netQuantity: "1", pnl: null });
      const assignedFill = strategy.fills.find(f => f.optionEvent?.role === "option")!, deliveryFill = strategy.fills.find(f => f.optionEvent?.role === "delivery")!;
      expect(detail.actions[assignedFill.id]).toBe("被指派（空头了结，转为正股交割）");
      expect(detail.actions[deliveryFill.id]).toBe("被指派买入（按行权价交割） · 买入开仓（多头）");
      // Recorded cash is untouched: the transfer only exists on the settlement basis and sums to zero inside the case.
      expect(deliveryFill.netCash).toBe("-8009"); expect(assignedFill.netCash).toBe("0");
      // The expired put closes its own case at the full premium paid.
      const expiredCase = cases.find(c => c.fills.some(f => f.symbol === EXPIRED))!;
      expect(tradingCaseMetrics(expiredCase)).toMatchObject({ state: "closed", netPnl: "-24.11" });
      expect(reviewExecutionDetails(expiredCase).actions[expiredCase.fills.find(f => f.optionEvent)!.id]).toContain("到期作废");
      const review = await tradingReviewRequest("GET", "/api/trading-review", undefined, storage);
      expect((review.body as { suggestions: unknown[] }).suggestions).toEqual([]);
    } finally { await storage.close(); }
  });

  it("leaves a reviewed share case alone and offers the merge as a suggestion", async () => {
    const dir = await mkdtemp(join(tmpdir(), "option-assignment-reviewed-")); dirs.push(dir);
    const storage = createStorageDriver("node-sqlite", join(dir, "test.sqlite")); await storage.open(); await storage.migrate();
    try {
      await storage.saveBrokerSnapshots([BrokerSnapshotSchema.parse(await sync(history.filter(e => e.type !== "option")))]);
      await syncAutomaticTradingCases(storage);
      const shares = (await storage.getTradingCases()).find(c => c.fills.every(f => f.symbol === "HYG"))!;
      expect((await tradingReviewRequest("POST", `/api/trading-review/cases/${shares.id}/assessments`, { curveIds: [], psychologyIds: [], planQuality: "unknown", executionQuality: "unknown", findings: "结论", nextBehavior: "改进", evidenceIds: [] }, storage)).status).toBe(200);
      await storage.saveBrokerSnapshots([BrokerSnapshotSchema.parse(await sync())]);
      await syncAutomaticTradingCases(storage);
      const cases = await currentTradingCases(storage);
      expect(cases.filter(c => c.fills.some(f => f.symbol.startsWith("HYG")))).toHaveLength(2);
      // Kept separate, the share case still settles at strike minus premium.
      expect(tradingCaseMetrics(cases.find(c => c.id === shares.id)!)).toMatchObject({ state: "closed", netPnl: "25.71" });
      const review = await tradingReviewRequest("GET", "/api/trading-review", undefined, storage);
      expect((review.body as { suggestions: { targetCaseId: string; evidence: string }[] }).suggestions).toEqual([expect.objectContaining({ targetCaseId: shares.id, evidence: "event" })]);
    } finally { await storage.close(); }
  });
});
