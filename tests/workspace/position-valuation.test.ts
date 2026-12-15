// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";
import { BrokerSnapshotSchema, comparePositionValuations, groupPositionValuations, positionLabel, valuePositions, type MarketQuote } from "@invest/domain";

const at = "2026-10-15T03:30:00Z";
const quote = (symbol: string, last: string | null, extra: Partial<MarketQuote> = {}): MarketQuote => ({
  symbol, description: symbol, type: /\d{6}[CP]\d{8}$/.test(symbol) ? "option" : "stock", last, bid: null, ask: null, tradeAt: "2026-10-14T20:00:00Z", bidAt: null, askAt: null,
  change: null, changePercent: null, volume: null, openInterest: null, underlying: null, expiration: null, strike: null, right: null, contractSize: null, greeks: null,
  freshness: { capturedAt: at, receivedAt: at, clockSkewMs: 0, clockSkewToleranceMs: 2000, skewSuspected: false, freshnessBasis: "capturedAt", staleAfterSeconds: 120, isStale: false, status: "live", tradeReferenceAt: "2026-10-14T20:00:00Z", dataLagMs: 0, marketState: "closed", tradeSession: "regular", tradeSessionDate: "2026-10-14", sessionBasis: "calendar" } as MarketQuote["freshness"],
  ...extra,
});
const position = (overrides: Record<string, unknown>) => ({ id: String(overrides.symbol), currency: "USD", costBasis: null, marketValue: null, unrealizedPnl: null, assetType: "STK", ...overrides });
const account = (broker: "tradier" | "elephant" | "ibkr", positions: unknown[], asOf = "2026-10-12") => BrokerSnapshotSchema.parse({
  broker, accountId: `${broker}-1`, environment: broker === "tradier" ? "live" : "statement", syncedAt: at, asOf, currency: "USD", equity: "1000", unrealizedPnl: null, sessionRealizedPnl: null, positions, trades: [], notes: [],
});

describe("live position valuation from Tradier quotes", () => {
  it("values a statement position at the latest trade instead of the statement price and keeps the report figures", () => {
    const elephant = account("elephant", [position({ symbol: "TQQQ261016P00075000", quantity: "1", assetType: "OPT", multiplier: "100", costBasis: "199.51", averageCost: "1.9951", markPrice: "0.3700", marketValue: "37.00", unrealizedPnl: "-162.51" })]);
    const { rows, totals } = valuePositions([elephant], new Map([["TQQQ261016P00075000", quote("TQQQ261016P00075000", "2", { bid: "1.87", ask: "1.99", change: "1.57", contractSize: "100" })]]), { now: at });
    const row = rows[0]!;
    expect(row).toMatchObject({ label: "TQQQ 75 Put", underlying: "TQQQ", kind: "期权", direction: "long", marketDirection: "bearish", contractSize: "100", contractSizeSource: "broker", reportDay: "2026-10-12" });
    expect(row.option).toMatchObject({ expiry: "2026-10-16", strike: "75", type: "P", daysToExpiry: 2, expired: false });
    expect(row.mark).toMatchObject({ price: "2", source: "tradier-last", at: "2026-10-14T20:00:00Z", marketState: "closed" });
    expect(row.marketValue).toBe("200"); expect(row.unrealizedPnl).toBe("0.49"); expect(row.unrealizedPct).toBe("0.24560172"); expect(row.dayChange).toBe("157");
    expect(row.reported).toEqual({ markPrice: "0.3700", marketValue: "37.00", unrealizedPnl: "-162.51" });
    expect(row.notes).toEqual([]);
    expect(totals[0]).toMatchObject({ currency: "USD", count: 1, valued: 1, reportPriced: 0, cost: "199.51", marketValue: "200", unrealizedPnl: "0.49", dayChange: "157", dayChangeCount: 1, reportedUnrealizedPnl: "-162.51", quotedAt: "2026-10-14T20:00:00Z", unvalued: [] });
  });
  it("uses bid/ask mid when requested and falls back to the last trade without a two-sided quote", () => {
    const tradier = account("tradier", [position({ symbol: "SPY261015C00772000", quantity: "1", assetType: "OPT", multiplier: "100", costBasis: "100" }), position({ symbol: "NOK", quantity: "13", costBasis: "223.55", multiplier: "1" })], at);
    const quotes = new Map([["SPY261015C00772000", quote("SPY261015C00772000", "1.18", { bid: "1.17", ask: "1.18" })], ["NOK", quote("NOK", "9.4")]]);
    const mid = valuePositions([tradier], quotes, { basis: "mid", now: at });
    expect(mid.rows[0]!.mark).toMatchObject({ price: "1.175", source: "tradier-mid" });
    expect(mid.rows[0]!.marketValue).toBe("117.5"); expect(mid.rows[0]!.unrealizedPnl).toBe("17.5"); expect(mid.rows[0]!.averageCost).toBe("1");
    expect(mid.rows[1]!.mark).toMatchObject({ price: "9.4", source: "tradier-last" });
    expect(mid.rows[1]!.averageCost).toBe("17.19615385");
    expect(mid.rows[1]!.reportDay).toBe("2026-10-15");
    expect(valuePositions([tradier], quotes, { now: at }).rows[0]!.marketValue).toBe("118");
  });
  it("signs short positions from the broker's negative quantity and cost", () => {
    const elephant = account("elephant", [position({ symbol: "CRWD", quantity: "-2", costBasis: "-524.41", averageCost: "262.205", markPrice: "263.0100", marketValue: "-526.02", unrealizedPnl: "-1.61", multiplier: "1" }), position({ symbol: "TQQQ261016P00065000", quantity: "-1", assetType: "OPT", multiplier: "100", costBasis: "-44.48", markPrice: "0.0320" })]);
    const { rows, totals } = valuePositions([elephant], new Map([["CRWD", quote("CRWD", "249.29", { change: "-13.72" })], ["TQQQ261016P00065000", quote("TQQQ261016P00065000", "0.08")]]), { now: at });
    expect(rows[0]).toMatchObject({ direction: "short", marketValue: "-498.58", unrealizedPnl: "25.83", dayChange: "27.44" });
    expect(rows[1]).toMatchObject({ direction: "short", marketDirection: "bullish", marketValue: "-8", unrealizedPnl: "36.48", averageCost: "0.4448" });
    expect(totals[0]).toMatchObject({ marketValue: "-506.58", unrealizedPnl: "62.31", cost: "-568.89", dayChange: "27.44", dayChangeCount: 1 });
  });
  it("never assumes a contract size and explains every unvalued row", () => {
    const tradier = account("tradier", [
      position({ symbol: "XYZ261120C00010000", quantity: "1", assetType: "OPT", costBasis: "50" }),
      position({ symbol: "ABC261120C00010000", quantity: "1", assetType: "OPT", costBasis: "50" }),
      position({ symbol: "OLD260101P00010000", quantity: "1", assetType: "OPT", multiplier: "100", costBasis: "50" }),
      position({ symbol: "NOQ", quantity: "3", costBasis: "30" }),
      position({ symbol: "HKX", quantity: "100", currency: "HKD", costBasis: "1000", markPrice: "12" }),
      position({ symbol: "NOC", quantity: "3", multiplier: "1" }),
    ], at);
    const quotes = new Map([["XYZ261120C00010000", quote("XYZ261120C00010000", "0.8", { contractSize: "100" })], ["ABC261120C00010000", quote("ABC261120C00010000", "0.8")], ["NOC", quote("NOC", "5")]]);
    const { rows, totals } = valuePositions([tradier], quotes, { now: at });
    expect(rows[0]).toMatchObject({ contractSize: "100", contractSizeSource: "tradier", marketValue: "80", unrealizedPnl: "30", notes: [] });
    expect(rows[1]).toMatchObject({ contractSize: null, marketValue: null, unrealizedPnl: null });
    expect(rows[1]!.notes).toContain("合约规模待核实，未按最新价估值");
    expect(rows[2]!.option).toMatchObject({ expired: true });
    expect(rows[2]!.notes).toEqual(expect.arrayContaining(["合约已到期，等待券商的到期 / 指派结算记录", "暂无 Tradier 报价或券商报告价格，未估值"]));
    expect(rows[3]!.notes).toEqual(["暂无 Tradier 报价或券商报告价格，未估值"]);
    expect(rows[4]).toMatchObject({ currency: "HKD", contractSize: "1", marketValue: "1200", unrealizedPnl: "200", dayChange: null });
    expect(rows[4]!.mark).toMatchObject({ source: "broker-report" });
    expect(rows[4]!.notes).toEqual(["HKD 持仓不请求 Tradier 报价，仅显示券商报告"]);
    expect(rows[5]).toMatchObject({ marketValue: "15", unrealizedPnl: null, notes: ["券商未提供成本，未计算未实现盈亏"] });
    const usd = totals.find(t => t.currency === "USD")!;
    expect(usd).toMatchObject({ count: 5, valued: 2, costComplete: false, marketValue: "95", unrealizedPnl: "30", reportedUnrealizedPnl: null });
    expect(usd.unvalued).toEqual(["TRADIER ABC 10 Call", "TRADIER OLD 10 Put", "TRADIER NOQ", "TRADIER NOC"]);
    expect(totals.find(t => t.currency === "HKD")).toMatchObject({ count: 1, valued: 1, reportPriced: 1, quotedAt: null });
  });
  it("prefers the broker report price only when Tradier has no quote", () => {
    const ibkr = account("ibkr", [position({ symbol: "USAR", quantity: "20", costBasis: "346.33", markPrice: "11.28", marketValue: "225.6", unrealizedPnl: "-120.73", multiplier: "1" })], "20261013");
    const fallback = valuePositions([ibkr], new Map(), { now: at }).rows[0]!;
    expect(fallback.mark).toMatchObject({ price: "11.28", source: "broker-report", at: null });
    expect(fallback).toMatchObject({ marketValue: "225.6", unrealizedPnl: "-120.73", dayChange: null, reportDay: "2026-10-13", notes: ["暂无 Tradier 报价，采用券商报告价格"] });
    const live = valuePositions([ibkr], new Map([["USAR", quote("USAR", "10.32")]]), { now: at }).rows[0]!;
    expect(live).toMatchObject({ marketValue: "206.4", unrealizedPnl: "-139.93", notes: [] });
  });
  it("groups legs by underlying across accounts and sorts valued rows with unvalued ones last", () => {
    const elephant = account("elephant", [position({ symbol: "TQQQ261016P00065000", quantity: "-1", assetType: "OPT", multiplier: "100", costBasis: "-44.48" }), position({ symbol: "TQQQ261016P00075000", quantity: "1", assetType: "OPT", multiplier: "100", costBasis: "199.51" }), position({ symbol: "NOK", quantity: "13", costBasis: "223.55", multiplier: "1" })]);
    const tradier = account("tradier", [position({ symbol: "TQQQ", quantity: "5", costBasis: "400", multiplier: "1" }), position({ symbol: "ZZZ", quantity: "1", costBasis: "10", multiplier: "1" })], at);
    const quotes = new Map([["TQQQ261016P00065000", quote("TQQQ261016P00065000", "0.08")], ["TQQQ261016P00075000", quote("TQQQ261016P00075000", "2")], ["NOK", quote("NOK", "9.4")], ["TQQQ", quote("TQQQ", "90")]]);
    const { rows, groups } = valuePositions([elephant, tradier], quotes, { now: at });
    expect(groups.map(g => [g.underlying, g.legs, g.longLegs, g.shortLegs, g.brokers, g.rows.map(r => r.label)])).toEqual([
      ["TQQQ", 3, 2, 1, ["TRADIER", "大象"], ["TQQQ", "TQQQ 65 Put", "TQQQ 75 Put"]], ["NOK", 1, 1, 0, ["大象"], ["NOK"]], ["ZZZ", 1, 1, 0, ["TRADIER"], ["ZZZ"]],
    ]);
    expect(groups[0]).toMatchObject({ kind: "其他", expiries: ["2026-10-16"], cost: "555.03", marketValue: "642", unrealizedPnl: "86.97", valued: 3 });
    expect(groups[2]).toMatchObject({ marketValue: null, unrealizedPnl: null, valued: 0 });
    expect(groupPositionValuations(rows.filter(r => r.kind === "期权"))[0]!.kind).toBe("期权");
    expect([...rows].sort(comparePositionValuations("unrealizedPnl", true)).map(r => r.label)).toEqual(["TQQQ", "TQQQ 65 Put", "TQQQ 75 Put", "NOK", "ZZZ"]);
    expect([...rows].sort(comparePositionValuations("unrealizedPnl", false)).map(r => r.label)).toEqual(["NOK", "TQQQ 75 Put", "TQQQ 65 Put", "TQQQ", "ZZZ"]);
    expect([...rows].sort(comparePositionValuations("label", false)).map(r => r.label)).toEqual(["NOK", "TQQQ", "TQQQ 65 Put", "TQQQ 75 Put", "ZZZ"]);
  });
  it("labels contracts readably and skips zero-quantity rows", () => {
    expect(positionLabel("TQQQ  261016P00075000")).toMatchObject({ label: "TQQQ 75 Put", detail: "2026-10-16 到期 · TQQQ261016P00075000", underlying: "TQQQ" });
    expect(positionLabel("BRK.B")).toMatchObject({ label: "BRK/B", detail: null, underlying: "BRK/B", option: null });
    expect(valuePositions([account("tradier", [position({ symbol: "ZERO", quantity: "0", costBasis: "0", multiplier: "1" })], at)], new Map(), { now: at }).rows).toEqual([]);
  });
});
