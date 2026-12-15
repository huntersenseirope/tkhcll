// free signals: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";
import { PREMARKET_INSTRUMENTS, buildPremarketSnapshot, computePremarketMetric, curveShape, gapBand, moveBand, premarketWindowStart, relativeVolume, type MarketDaySchedule, type PmBar, type PmSeries } from "@invest/domain";
import { parsePremarketOutput, parseYahooChart, premarketDue, premarketPlan } from "../../apps/server/src/premarket.js";

const MIN = 60_000, DAY = 86_400_000;
const at = (iso: string) => Date.parse(iso);
const instrument = (key: string) => PREMARKET_INSTRUMENTS.find(i => i.key === key)!;

/** 20+ completed daily bars alternating ±1% so daily volatility is ~1%, plus 15-minute bars for today and prior days. */
function series(opts: { lastClose: number; asOf: number; volumeToday?: number; volumePrior?: number; tz?: string; dailyVolumes?: boolean }): PmSeries {
  const daily = Array.from({ length: 30 }, (_, i) => {
    const c = 100 * (i % 2 ? 1.01 : 1);
    const date = new Date(at("2026-09-01T12:00:00Z") + i * DAY).toISOString().slice(0, 10);
    return { date, o: c, h: c + 1, l: c - 1, c, v: null };
  });
  daily[daily.length - 1]!.c = 100; // reference close
  const intraday: PmBar[] = [];
  for (let k = 0; k <= 12; k++) {
    const end = opts.asOf - k * DAY;
    for (let t = end - 15 * 60 * MIN; t <= end; t += 15 * MIN) intraday.push({ t, o: 100, h: 100.5, l: 99.5, c: k === 0 && t === end ? opts.lastClose : 100, v: k === 0 ? opts.volumeToday ?? 10 : opts.volumePrior ?? 10 });
  }
  return { daily: daily.map(d => ({ ...d, date: d.date })), intraday, timezone: opts.tz ?? "America/New_York" };
}

describe("premarket metrics", () => {
  it("starts the overnight window at the Globex re-open, the 04:00 pre-market or the local day", () => {
    // 09:15 EDT on Thursday = 13:15Z → Globex started Wednesday 18:00 EDT (22:00Z), pre-market 04:00 EDT (08:00Z).
    const asOf = at("2026-10-22T13:15:00Z");
    expect(new Date(premarketWindowStart("globex", asOf, "America/New_York")).toISOString()).toBe("2026-10-21T22:00:00.000Z");
    expect(new Date(premarketWindowStart("premarket", asOf, "America/New_York")).toISOString()).toBe("2026-10-22T08:00:00.000Z");
    expect(new Date(premarketWindowStart("local-session", asOf, "Asia/Seoul")).toISOString()).toBe("2026-10-21T15:00:00.000Z");
    // After 18:00 ET the new Globex session has begun.
    expect(new Date(premarketWindowStart("globex", at("2026-10-22T22:30:00Z"), "America/New_York")).toISOString()).toBe("2026-10-22T22:00:00.000Z");
  });

  it("compares cumulative volume with the same window on prior sessions and skips empty days", () => {
    const asOf = at("2026-10-22T13:15:00Z"), start = asOf - 60 * MIN;
    const bars: PmBar[] = [];
    for (let k = 0; k <= 8; k++) if (k !== 3) for (let t = start - k * DAY; t <= asOf - k * DAY; t += 15 * MIN) bars.push({ t, o: 1, h: 1, l: 1, c: 1, v: k ? 100 : 300 });
    const r = relativeVolume(bars, start, asOf, 10);
    expect(r.sessions).toBe(7);
    expect(r.rvol).toBeCloseTo(3, 5);
    expect(relativeVolume(bars.filter(b => b.t > asOf - 4.5 * DAY), start, asOf).rvol).toBeNull(); // fewer than 5 sessions
  });

  it("scales moves by daily volatility and classifies gaps against ATR", () => {
    const asOf = at("2026-10-22T13:15:00Z");
    const m = computePremarketMetric(instrument("es"), series({ lastClose: 98.5, asOf, volumeToday: 30 }), asOf);
    expect(m.change).toBe(-1.5);
    expect(m.z).toBeLessThan(-1);
    expect(m.band).toBe("clear");
    expect(m.gapAtr).toBeLessThan(-0.7);
    expect(m.rvol).toBeCloseTo(3, 1);
    expect(m.rangePosition).toBe(0);
    expect(m.current).toBe(true);
    expect(m.citation).toMatch(/^pm:es:2026-10-22T13:15/);
    expect(moveBand(0.2)).toBe("flat"); expect(moveBand(2.5)).toBe("extreme");
    expect(gapBand(0.5)).toBe("small"); expect(gapBand(-1.3)).toBe("large");
  });

  it("marks old quotes as the previous session and keeps them out of the signals", () => {
    const asOf = at("2026-10-22T13:15:00Z");
    const old = computePremarketMetric(instrument("hyg"), series({ lastClose: 101, asOf: asOf - 10 * 60 * MIN }), asOf);
    expect(old.current).toBe(false);
    expect(old.warnings.join()).toContain("盘前无成交，使用最新数据");
    const empty = computePremarketMetric(instrument("btc"), null, asOf);
    expect(empty.last).toBeNull();
  });

  it("builds scenarios that flag no-pre-market inputs and reads Treasury futures as yields", () => {
    const asOf = at("2026-10-22T13:15:00Z");
    const down = (key: string) => [key, series({ lastClose: 97, asOf })] as const;
    const up = (key: string) => [key, series({ lastClose: 103, asOf })] as const;
    const map = new Map<string, PmSeries | null>([down("es"), down("nq"), down("rty"), down("btc"), down("usdjpy"), down("audjpy"), up("vix"), up("zt"), up("zn"), up("zb"), up("ief"),
      ["hyg", series({ lastClose: 90, asOf: asOf - 12 * 60 * MIN })]]);
    const snap = buildPremarketSnapshot({ asOf, marketDate: "2026-10-22", openAt: null, basis: "manual", series: map });
    const delever = snap.scenarios.find(s => s.id === "deleveraging")!;
    expect(delever.met).toBe(5); expect(delever.score).toBe(1);
    expect(snap.scenarios[0]!.id).toBe("deleveraging");
    // HYG has no pre-market trade: its latest session is used and flagged as stale.
    const hygCondition = snap.scenarios.find(s => s.id === "rate-shock")!.conditions.at(-1)!;
    expect(hygCondition.state).not.toBe("missing"); expect(hygCondition.stale).toBe(true);
    expect(curveShape(snap.metrics).shape).toBe("parallel");
    expect(snap.composite.score).toBeLessThan(-0.5);
    expect(snap.warnings.join()).toContain("使用最新数据");
  });
});

describe("premarket schedule and parsing", () => {
  const day = (date: string, start = "09:30", status: "open" | "closed" = "open"): MarketDaySchedule => ({ date, status, ...(status === "open" ? { open: { start, end: "16:00" } } : {}) });
  const cal = new Map([["2026-10-22", day("2026-10-22")], ["2026-11-26", day("2026-11-26", "09:30", "closed")]]);
  const lookup = (d: string) => cal.get(d);

  it("plans the run 15 minutes before the open and skips holidays", () => {
    const plan = premarketPlan(at("2026-10-22T05:00:00Z"), lookup)!;
    expect(plan).toEqual({ date: "2026-10-22", openAt: "2026-10-22T13:30:00.000Z", runAt: "2026-10-22T13:15:00.000Z", basis: "calendar" });
    expect(premarketDue(at("2026-10-22T13:14:00Z"), plan, null)).toBe(false);
    expect(premarketDue(at("2026-10-22T13:16:00Z"), plan, null)).toBe(true);
    expect(premarketDue(at("2026-10-22T13:16:00Z"), plan, "2026-10-22")).toBe(false);
    // After the open → next trading day; Thanksgiving is skipped; weekend → Monday.
    expect(premarketPlan(at("2026-10-22T13:31:00Z"), lookup)!.date).toBe("2026-10-23");
    expect(premarketPlan(at("2026-11-26T05:00:00Z"), lookup)!.date).toBe("2026-11-27");
    expect(premarketPlan(at("2026-10-24T15:00:00Z"), lookup)!).toMatchObject({ date: "2026-10-26", basis: "weekday-default", runAt: "2026-10-26T13:15:00.000Z" });
    expect(premarketPlan(at("2026-10-22T05:00:00Z"), lookup, 30)!.runAt).toBe("2026-10-22T13:00:00.000Z");
  });

  it("parses Yahoo charts and validates LLM citations", () => {
    const parsed = parseYahooChart({ chart: { result: [{ meta: { exchangeTimezoneName: "America/New_York" }, timestamp: [1792627200, 1792641600],
      indicators: { quote: [{ open: [1, null], high: [2, 2], low: [0.5, 1], close: [1.5, 1.8], volume: [10, 0] }] } }] } });
    expect(parsed.bars).toHaveLength(1);
    expect(parsed.daily[0]!.date).toBe("2026-10-21");
    const output = {
      stance: "risk-off", headline: "去杠杆压力", primaryDriver: "liquidity", driverExplanation: "日元急升",
      openingBias: { direction: "down", conviction: "medium", reason: "期货贴近隔夜低", citations: ["pm:es:x"] },
      checklist: ["breadth", "futures", "rates", "credit", "fx", "volatility"].map(key => ({ key, reading: "r", signal: "adverse", citations: ["pm:es:x"] })),
      scenarios: [{ id: "deleveraging", likelihood: "high", reason: "5/5" }],
      supporting: [{ text: "t", citations: ["pm:es:x"] }], divergences: [], invalidation: ["ES 收复前收"], openingChecks: ["a", "b", "c"],
      portfolio: { relevance: "空头受益", citations: [] }, dailyReportAlignment: "一致", limitations: ["无经济日历"],
    };
    expect(parsePremarketOutput("```json\n" + JSON.stringify(output) + "\n```", new Set(["pm:es:x"]), ["deleveraging"]).stance).toBe("risk-off");
    expect(() => parsePremarketOutput(JSON.stringify(output), new Set(["pm:nq:x"]), ["deleveraging"])).toThrow();
    expect(() => parsePremarketOutput(JSON.stringify(output), new Set(["pm:es:x"]), ["rate-shock"])).toThrow();
  });
});
