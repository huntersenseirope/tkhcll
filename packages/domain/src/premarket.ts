// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { z } from "zod";

// Pre-market cross-asset analysis. Framework: before_day/盘前观察清单与关联.md (sections 2, 4, 6, 7).
// Everything here is pure: the server loads bars, this module turns them into comparable metrics,
// scenario checks and divergences that the LLM must cite.

export type PremarketGroup = "equity" | "semis" | "rates" | "credit" | "fx" | "crypto" | "metals" | "energy" | "volatility";
export type PremarketWindow = "globex" | "premarket" | "local-session";
export interface PremarketInstrument {
  key: string; label: string; symbol: string; provider: "yahoo" | "tradier"; group: PremarketGroup;
  kind: "future" | "etf" | "index" | "fx" | "crypto" | "yield";
  /** Session the "overnight" window starts from: CME Globex 18:00 ET, US pre-market 04:00 ET, or the instrument's own local day (KOSPI). */
  window: PremarketWindow;
  /** Treasury futures: price up = yield down. Reported as a yield-direction proxy. */
  yieldProxy?: boolean;
  /** Quotes older than this are treated as the previous session (default 180). KOSPI closes before New York wakes up. */
  maxAgeMinutes?: number;
  note: string;
}
const y = (key: string, label: string, symbol: string, group: PremarketGroup, kind: PremarketInstrument["kind"], window: PremarketWindow, note: string, extra: Partial<PremarketInstrument> = {}): PremarketInstrument =>
  ({ key, label, symbol, provider: "yahoo", group, kind, window, note, ...extra });
const t = (key: string, label: string, symbol: string, group: PremarketGroup, note: string): PremarketInstrument =>
  ({ key, label, symbol, provider: "tradier", group, kind: "etf", window: "premarket", note });

export const PREMARKET_INSTRUMENTS: PremarketInstrument[] = [
  y("es", "标普期货 ES", "ES=F", "equity", "future", "globex", "近月 E-mini 标普 500；含换月影响。"),
  y("nq", "纳指期货 NQ", "NQ=F", "equity", "future", "globex", "近月 E-mini 纳指 100。"),
  y("rty", "罗素期货 RTY", "RTY=F", "equity", "future", "globex", "近月 E-mini 罗素 2000，小盘参与面代理。"),
  y("ym", "道指期货 YM", "YM=F", "equity", "future", "globex", "近月 E-mini 道指，用于三大期货一致性。"),
  t("spy", "SPY 盘前", "SPY", "equity", "标普 500 ETF 盘前成交；盘前流动性低于常规时段。"),
  t("qqq", "QQQ 盘前", "QQQ", "equity", "纳指 100 ETF 盘前成交。"),
  t("iwm", "IWM 盘前", "IWM", "equity", "罗素 2000 ETF 盘前成交。"),
  t("rsp", "RSP 等权", "RSP", "equity", "标普 500 等权 ETF；与 SPY 比较广度。"),
  y("kospi", "韩国 KOSPI", "^KS11", "semis", "index", "local-session", "韩国当日现货已收盘；与美国隔夜存在时差。", { maxAgeMinutes: 18 * 60 }),
  t("ewy", "EWY 韩国 ETF", "EWY", "semis", "韩国股票 ETF，不是纯半导体组合。"),
  t("soxx", "SOXX 半导体", "SOXX", "semis", "美国半导体 ETF 盘前。"),
  t("smh", "SMH 半导体", "SMH", "semis", "半导体 ETF 盘前，成分与 SOXX 不同。"),
  y("zt", "2 年美债期货 ZT", "ZT=F", "rates", "future", "globex", "价格涨 = 2 年收益率跌；盘前收益率代理。", { yieldProxy: true }),
  y("zn", "10 年美债期货 ZN", "ZN=F", "rates", "future", "globex", "价格涨 = 10 年收益率跌。", { yieldProxy: true }),
  y("zb", "30 年美债期货 ZB", "ZB=F", "rates", "future", "globex", "价格涨 = 长端收益率跌。", { yieldProxy: true }),
  y("us10y", "10 年收益率", "^TNX", "rates", "yield", "local-session", "Cboe 10 年收益率指数（%）；盘前通常停在前一交易日。"),
  y("us30y", "30 年收益率", "^TYX", "rates", "yield", "local-session", "Cboe 30 年收益率指数（%）；盘前通常停在前一交易日。"),
  t("hyg", "HYG 高收益债", "HYG", "credit", "同时含利率与信用风险，盘前成交稀少。"),
  t("ief", "IEF 中期美债", "IEF", "credit", "7–10 年美债 ETF；HYG/IEF 用于扣除利率效应。"),
  y("dxy", "美元指数 DXY", "DX-Y.NYB", "fx", "index", "globex", "美元指数观测值。"),
  y("usdcad", "USD/CAD", "CAD=X", "fx", "fx", "globex", "上涨 = 美元走强/加元走弱。"),
  y("usdjpy", "USD/JPY", "JPY=X", "fx", "fx", "globex", "下跌 = 日元走强。"),
  y("audjpy", "AUD/JPY", "AUDJPY=X", "fx", "fx", "globex", "套息/风险偏好代理。"),
  y("btc", "比特币", "BTC-USD", "crypto", "crypto", "globex", "24 小时交易；不是稳定的美股领先指标。"),
  y("gold", "黄金期货 GC", "GC=F", "metals", "future", "globex", "近月黄金期货。"),
  y("silver", "白银期货 SI", "SI=F", "metals", "future", "globex", "近月白银期货。"),
  y("copper", "铜期货 HG", "HG=F", "metals", "future", "globex", "近月 COMEX 铜。"),
  y("wti", "WTI 原油 CL", "CL=F", "energy", "future", "globex", "近月 WTI 期货。"),
  t("jets", "JETS 航空", "JETS", "energy", "航空 ETF；燃油成本敏感，另受客流和套保影响。"),
  y("vix", "VIX", "^VIX", "volatility", "index", "globex", "未来约 30 天标普预期波动；不给方向。"),
  y("vix3m", "VIX3M", "^VIX3M", "volatility", "index", "local-session", "3 个月预期波动；盘前通常停在前一交易日。"),
];

export interface PmBar { t: number; o: number; h: number; l: number; c: number; v: number | null }
export interface PmDailyBar { date: string; o: number; h: number; l: number; c: number; v: number | null }
export interface PmSeries { daily: PmDailyBar[]; intraday: PmBar[]; timezone: string; vwap?: number | null; error?: string }

export type MoveBand = "flat" | "mild" | "clear" | "extreme";
export type GapBand = "tiny" | "small" | "medium" | "large";
export interface PremarketMetric {
  key: string; label: string; symbol: string; group: PremarketGroup; kind: PremarketInstrument["kind"]; provider: PremarketInstrument["provider"];
  citation: string; note: string;
  last: number | null; lastAt: string | null; ageMinutes: number | null; current: boolean;
  reference: number | null; referenceDate: string | null;
  /** Percent change, or basis points for yields. */
  change: number | null; changeUnit: "%" | "bp";
  /** For Treasury futures: implied yield direction (+1 yields up, -1 down, 0 flat). */
  yieldDirection?: -1 | 0 | 1;
  z: number | null; band: MoveBand | null;
  gapAtr: number | null; gapBand: GapBand | null;
  speed1h: number | null;
  windowStart: string | null; rangeHigh: number | null; rangeLow: number | null; rangePosition: number | null;
  volume: number | null; volumeBaseline: number | null; volumeSessions: number; rvol: number | null; vwap: number | null;
  ma20: number | null; ma50: number | null; trend5d: number | null; priorHigh: number | null; priorLow: number | null;
  warnings: string[];
}

const NY = "America/New_York";
const DAY = 86_400_000;
const round = (v: number | null, digits = 2) => v === null || !Number.isFinite(v) ? null : Math.round(v * 10 ** digits) / 10 ** digits;
export function zonedParts(ms: number, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(ms)).map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}
/** UTC ms of hh:mm wall-clock time in `timeZone` on `date` (DST-safe to the minute). */
export function zonedInstant(date: string, minutes: number, timeZone: string) {
  const [yy, mm, dd] = date.split("-").map(Number);
  let guess = Date.UTC(yy!, mm! - 1, dd!, Math.floor(minutes / 60), minutes % 60);
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(guess, timeZone);
    const drift = (p.date === date ? 0 : p.date < date ? -1440 : 1440) + p.minutes - minutes;
    if (!drift) break;
    guess -= drift * 60_000;
  }
  return guess;
}
const previousDate = (date: string) => new Date(Date.parse(`${date}T12:00:00Z`) - DAY).toISOString().slice(0, 10);

/** Start of the "overnight" window that ends at `asOf`. */
export function premarketWindowStart(window: PremarketWindow, asOf: number, sessionTz: string) {
  if (window === "local-session") { const p = zonedParts(asOf, sessionTz); return zonedInstant(p.date, 0, sessionTz); }
  const ny = zonedParts(asOf, NY);
  if (window === "premarket") return zonedInstant(ny.date, ny.minutes >= 240 ? 240 : 240 - 1440, NY);
  // Globex re-opens at 18:00 ET (17:00 CT); before that, the window started the previous evening.
  return zonedInstant(ny.minutes >= 18 * 60 ? ny.date : previousDate(ny.date), 18 * 60, NY);
}

function stdev(values: number[]) {
  if (values.length < 5) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1));
  return sd > 0 ? sd : null;
}
export function moveBand(z: number | null): MoveBand | null {
  if (z === null) return null;
  const a = Math.abs(z); return a < 0.3 ? "flat" : a < 1 ? "mild" : a < 2 ? "clear" : "extreme";
}
export function gapBand(ratio: number | null): GapBand | null {
  if (ratio === null) return null;
  const a = Math.abs(ratio); return a < 0.3 ? "tiny" : a < 0.7 ? "small" : a <= 1.2 ? "medium" : "large";
}
const sumVolume = (bars: PmBar[]) => bars.some(b => b.v !== null) ? bars.reduce((a, b) => a + (b.v ?? 0), 0) : null;

/**
 * Same-time-of-day relative volume: volume from the window start up to `asOf`, divided by the average of the same window
 * shifted back whole days (prior sessions only; windows without any bars, e.g. weekends, are skipped).
 */
export function relativeVolume(intraday: PmBar[], start: number, asOf: number, sessions = 10) {
  const today = sumVolume(intraday.filter(b => b.t >= start && b.t <= asOf));
  const baseline: number[] = [];
  for (let k = 1; k <= sessions * 2 + 6 && baseline.length < sessions; k++) {
    const bars = intraday.filter(b => b.t >= start - k * DAY && b.t <= asOf - k * DAY);
    const v = sumVolume(bars);
    if (bars.length && v !== null && v > 0) baseline.push(v);
  }
  const avg = baseline.length ? baseline.reduce((a, b) => a + b, 0) / baseline.length : null;
  return { volume: today, baseline: avg, sessions: baseline.length, rvol: today !== null && avg && baseline.length >= 5 ? today / avg : null };
}

export function computePremarketMetric(instrument: PremarketInstrument, series: PmSeries | null, asOf: number): PremarketMetric {
  const warnings: string[] = [];
  const base = { key: instrument.key, label: instrument.label, symbol: instrument.symbol, group: instrument.group, kind: instrument.kind, provider: instrument.provider, note: instrument.note,
    changeUnit: instrument.kind === "yield" ? "bp" as const : "%" as const };
  const empty = (reason: string): PremarketMetric => ({ ...base, citation: `pm:${instrument.key}:missing`, last: null, lastAt: null, ageMinutes: null, current: false, reference: null, referenceDate: null,
    change: null, z: null, band: null, gapAtr: null, gapBand: null, speed1h: null, windowStart: null, rangeHigh: null, rangeLow: null, rangePosition: null, volume: null, volumeBaseline: null, volumeSessions: 0, rvol: null, vwap: null,
    ma20: null, ma50: null, trend5d: null, priorHigh: null, priorLow: null, warnings: [reason] });
  if (!series) return empty("未取得数据。");
  if (series.error) return empty(series.error);
  const intraday = series.intraday.filter(b => b.t <= asOf && Number.isFinite(b.c) && b.c > 0).sort((a, b) => a.t - b.t);
  const lastBar = intraday.at(-1);
  if (!lastBar) return empty("没有可用的分时报价。");
  const tz = series.timezone || NY;
  const sessionDate = zonedParts(lastBar.t, tz).date;
  const completed = series.daily.filter(d => d.date < sessionDate && Number.isFinite(d.c) && d.c > 0).sort((a, b) => a.date.localeCompare(b.date));
  const ref = completed.at(-1) ?? null;
  const last = lastBar.c;
  const ageMinutes = Math.round((asOf - lastBar.t) / 60000);
  const current = ageMinutes <= (instrument.maxAgeMinutes ?? 180);
  if (!current) warnings.push(`盘前无成交，使用最新数据（${Math.round(ageMinutes / 60)} 小时前，前一交易时段）；变化是该时段相对其前收，不是隔夜变化。`);
  const isYield = instrument.kind === "yield";
  const diff = (a: number, b: number) => isYield ? (a - b) * 100 : (a / b - 1) * 100;
  const change = ref ? diff(last, ref.c) : null;
  if (!ref) warnings.push("缺少前一交易日收盘。");
  // Daily volatility of the same unit, last 20 completed sessions.
  const steps = completed.slice(-21).map((d, i, arr) => i ? diff(d.c, arr[i - 1]!.c) : NaN).filter(Number.isFinite);
  const sd = stdev(steps);
  const z = change !== null && sd ? change / sd : null;
  // 14-day ATR (in price units) for gap classification; only for price instruments.
  const trs = completed.slice(-15).map((d, i, arr) => i ? Math.max(d.h - d.l, Math.abs(d.h - arr[i - 1]!.c), Math.abs(d.l - arr[i - 1]!.c)) : NaN).filter(Number.isFinite);
  const atr = trs.length >= 10 && !isYield ? trs.reduce((a, b) => a + b, 0) / trs.length : null;
  const gapAtr = atr && ref ? (last - ref.c) / atr : null;
  const hourAgo = [...intraday].reverse().find(b => b.t <= lastBar.t - 3_600_000 && b.t >= lastBar.t - 3 * 3_600_000);
  const speed1h = hourAgo ? diff(last, hourAgo.c) : null;
  const start = premarketWindowStart(instrument.window, instrument.window === "local-session" ? lastBar.t : asOf, tz);
  const windowBars = intraday.filter(b => b.t >= start);
  const rangeHigh = windowBars.length ? Math.max(...windowBars.map(b => Math.max(b.h, b.c))) : null;
  const rangeLow = windowBars.length ? Math.min(...windowBars.map(b => Math.min(b.l, b.c))) : null;
  const rangePosition = rangeHigh !== null && rangeLow !== null && rangeHigh > rangeLow ? (last - rangeLow) / (rangeHigh - rangeLow) : null;
  const volume = relativeVolume(intraday, start, instrument.window === "local-session" ? lastBar.t : asOf);
  if (volume.volume !== null && volume.sessions < 5) warnings.push(`同时段成交量基准只有 ${volume.sessions} 个时段，不判断放量/缩量。`);
  const closes = completed.map(d => d.c);
  const ma = (n: number) => closes.length >= n ? closes.slice(-n).reduce((a, b) => a + b, 0) / n : null;
  const trend5d = closes.length >= 6 ? diff(closes.at(-1)!, closes.at(-6)!) : null;
  return { ...base, citation: `pm:${instrument.key}:${new Date(lastBar.t).toISOString().slice(0, 16)}`,
    last: round(last, 4), lastAt: new Date(lastBar.t).toISOString(), ageMinutes, current,
    reference: ref ? round(ref.c, 4) : null, referenceDate: ref?.date ?? null,
    change: round(change, isYield ? 1 : 2),
    ...(instrument.yieldProxy ? { yieldDirection: z === null || Math.abs(z) < 0.3 ? 0 as const : z > 0 ? -1 as const : 1 as const } : {}),
    z: round(z), band: moveBand(z), gapAtr: round(gapAtr), gapBand: gapBand(gapAtr), speed1h: round(speed1h, isYield ? 1 : 2),
    windowStart: new Date(start).toISOString(), rangeHigh: round(rangeHigh, 4), rangeLow: round(rangeLow, 4), rangePosition: round(rangePosition),
    volume: volume.volume, volumeBaseline: round(volume.baseline, 0), volumeSessions: volume.sessions, rvol: round(volume.rvol), vwap: round(series.vwap ?? null, 4),
    ma20: round(ma(20), 4), ma50: round(ma(50), 4), trend5d: round(trend5d, isYield ? 1 : 2),
    priorHigh: ref ? round(ref.h, 4) : null, priorLow: ref ? round(ref.l, 4) : null, warnings };
}

// ---------- Ratios (section 6.7) ----------
export interface PremarketRatio { key: string; label: string; meaning: string; change: number | null; z: number | null; band: MoveBand | null; current: boolean; citation: string; note: string }
const RATIOS = [
  { key: "copper-gold", label: "铜金比", a: "copper", b: "gold", meaning: "上行偏增长预期，下行偏避险/增长担忧" },
  { key: "hyg-ief", label: "HYG/IEF", a: "hyg", b: "ief", meaning: "扣除久期后的信用偏好；下行 = 信用相对走弱" },
  { key: "rsp-spy", label: "RSP/SPY 等权/市值", a: "rsp", b: "spy", meaning: "上行 = 参与面扩散；下行 = 权重股集中" },
  { key: "iwm-spy", label: "IWM/SPY 小盘/大盘", a: "iwm", b: "spy", meaning: "上行 = 小盘跟随；下行 = 小盘落后" },
  { key: "vix-vix3m", label: "VIX/VIX3M", a: "vix", b: "vix3m", meaning: "> 1 倒挂（近端压力）；< 0.9 明显升水（平静）" },
] as const;
/** Ratio change ≈ difference of the two percent changes; z uses the root-sum-square of each leg's daily volatility as a conservative scale. */
export function premarketRatios(metrics: PremarketMetric[]): PremarketRatio[] {
  const by = new Map(metrics.map(m => [m.key, m]));
  return RATIOS.map(r => {
    const a = by.get(r.a), b = by.get(r.b);
    const citation = `pm:ratio:${r.key}`;
    if (r.key === "vix-vix3m") {
      const level = a?.last && b?.last ? a.last / b.last : null;
      const note = level === null ? "缺 VIX 或 VIX3M。" : `比值 ${level.toFixed(3)}${b?.current ? "" : "（VIX3M 为前一交易日数值）"}${level > 1 ? "，倒挂" : level < 0.9 ? "，明显升水" : ""}`;
      return { key: r.key, label: r.label, meaning: r.meaning, change: round(level, 3), z: null, band: null, current: !!a?.current && !!b?.current, citation, note };
    }
    if (!a || !b || a.change === null || b.change === null) return { key: r.key, label: r.label, meaning: r.meaning, change: null, z: null, band: null, current: false, citation, note: "缺少分量数据。" };
    const change = a.change - b.change;
    const sa = a.z ? a.change / a.z : null, sb = b.z ? b.change / b.z : null;
    const scale = sa && sb ? Math.sqrt(sa ** 2 + sb ** 2) : null;
    const z = scale ? change / scale : null;
    return { key: r.key, label: r.label, meaning: r.meaning, change: round(change), z: round(z), band: moveBand(z), current: a.current && b.current, citation,
      note: a.current && b.current ? "" : "至少一个分量盘前无成交，使用其最近交易时段的变化。" };
  });
}

// ---------- Scenario checks (section 4 + 6) ----------
export type ConditionState = "met" | "unmet" | "missing";
export interface ScenarioCondition { text: string; state: ConditionState; citations: string[]; /** At least one input has no pre-market trade: its latest session value is used. */ stale?: boolean }
export interface ScenarioCheck { id: string; label: string; conditions: ScenarioCondition[]; met: number; available: number; score: number | null; coverage: number; verify: string }
type Lookup = (key: string) => { z: number | null; citation: string; current: boolean } | undefined;
function cond(text: string, lookup: Lookup, keys: string[], test: (...z: number[]) => boolean): ScenarioCondition {
  const items = keys.map(lookup);
  const zs = items.map(i => i?.z ?? null);
  if (zs.some(v => v === null)) return { text, state: "missing", citations: [] };
  const stale = items.some(i => !i!.current);
  return { text, state: test(...(zs as number[])) ? "met" : "unmet", citations: items.map(i => i!.citation), ...(stale ? { stale } : {}) };
}
export function premarketScenarios(metrics: PremarketMetric[], ratios: PremarketRatio[]): ScenarioCheck[] {
  // Without a pre-market trade the latest session's move is used (current=false), flagged as stale on the condition.
  const map = new Map<string, { z: number | null; citation: string; current: boolean }>([...metrics.map(m => [m.key, { z: m.z, citation: m.citation, current: m.current }] as const), ...ratios.map(r => [`ratio:${r.key}`, { z: r.z, citation: r.citation, current: r.current }] as const)]);
  // Treasury futures are reported in price; flip to yield direction so conditions read naturally.
  for (const k of ["zt", "zn", "zb"]) { const m = map.get(k); if (m) map.set(`${k}-yield`, { ...m, z: m.z === null ? null : -m.z }); }
  const L: Lookup = k => map.get(k);
  const defs: Array<{ id: string; label: string; verify: string; conditions: ScenarioCondition[] }> = [
    { id: "risk-on-broad", label: "风险偏好改善且参与面扩散", verify: "是否仅靠少数权重股；收益率或美元是否突然反向冲击", conditions: [
      cond("ES、NQ、RTY 同时上涨（z > 0.3）", L, ["es", "nq", "rty"], (a, b, c) => a > 0.3 && b > 0.3 && c > 0.3),
      cond("小盘不落后（IWM/SPY 比值 z ≥ −0.3）", L, ["ratio:iwm-spy"], a => a >= -0.3),
      cond("HYG/IEF 稳定或走强（z ≥ −0.3）", L, ["ratio:hyg-ief"], a => a >= -0.3),
      cond("BTC 同向上涨", L, ["btc"], a => a > 0.3),
      cond("VIX 回落", L, ["vix"], a => a < -0.3),
      cond("AUD/JPY 上行", L, ["audjpy"], a => a > 0.3),
    ] },
    { id: "rate-shock", label: "利率冲击", verify: "通胀、政策、债券供给还是增长预期；HYG 弱是否只是利率效应", conditions: [
      cond("10/30 年收益率明显上行（ZN 或 ZB 价格 z ≤ −1）", L, ["zn", "zb"], (a, b) => a <= -1 || b <= -1),
      cond("NQ 走弱", L, ["nq"], a => a < -0.3),
      cond("美元走强", L, ["dxy"], a => a > 0.3),
      cond("黄金承压", L, ["gold"], a => a < -0.3),
      cond("HYG 下跌而 HYG/IEF 不弱（利率效应）", L, ["hyg", "ratio:hyg-ief"], (a, b) => a < -0.3 && b >= -0.3),
    ] },
    { id: "deleveraging", label: "去杠杆压力", verify: "日本政策、利差变化与杠杆交易是否有进一步证据", conditions: [
      cond("USD/JPY 快跌（日元升值，z ≤ −1）", L, ["usdjpy"], a => a <= -1),
      cond("AUD/JPY 下跌", L, ["audjpy"], a => a < -0.3),
      cond("BTC 走弱", L, ["btc"], a => a < -0.3),
      cond("NQ 走弱", L, ["nq"], a => a < -0.3),
      cond("VIX 抬升", L, ["vix"], a => a > 0.3),
    ] },
    { id: "oil-supply-shock", label: "供给型油价冲击", verify: "战争、制裁、减产或航道问题；通胀与利率是否跟随", conditions: [
      cond("原油明显上涨（z ≥ 1）", L, ["wti"], a => a >= 1),
      cond("航空 JETS 走弱", L, ["jets"], a => a < -0.3),
      cond("铜未同步走强（z ≤ 0.3）", L, ["copper"], a => a <= 0.3),
      cond("短端收益率上行（通胀定价）", L, ["zt-yield"], a => a > 0.3),
    ] },
    { id: "demand-weakening", label: "需求转弱", verify: "收益率下降是否因衰退担忧，避免直接解释成利好股票", conditions: [
      cond("铜走弱", L, ["copper"], a => a < -0.3),
      cond("原油走弱", L, ["wti"], a => a < -0.3),
      cond("铜金比下行", L, ["ratio:copper-gold"], a => a < -0.3),
      cond("小盘弱于大盘", L, ["ratio:iwm-spy"], a => a < -0.3),
      cond("HYG/IEF 走弱", L, ["ratio:hyg-ief"], a => a < -0.3),
      cond("10 年收益率下行", L, ["zn-yield"], a => a < -0.3),
    ] },
    { id: "safe-haven", label: "避险需求升温", verify: "地缘事件或金融压力，避免机械套用黄金与美元反向关系", conditions: [
      cond("黄金上涨", L, ["gold"], a => a > 0.3),
      cond("美元走强", L, ["dxy"], a => a > 0.3),
      cond("ES 走弱", L, ["es"], a => a < -0.3),
      cond("VIX 上行", L, ["vix"], a => a > 0.3),
      cond("日元走强（USD/JPY 下跌）", L, ["usdjpy"], a => a < -0.3),
    ] },
  ];
  return defs.map(d => {
    const met = d.conditions.filter(c => c.state === "met").length, available = d.conditions.filter(c => c.state !== "missing").length;
    return { ...d, met, available, score: available ? round(met / available) : null, coverage: round(available / d.conditions.length)! };
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.coverage - a.coverage);
}

// ---------- Divergences ----------
export interface PremarketDivergence { id: string; text: string; citations: string[] }
export function premarketDivergences(metrics: PremarketMetric[], ratios: PremarketRatio[]): PremarketDivergence[] {
  const m = new Map(metrics.map(x => [x.key, x])), r = new Map(ratios.map(x => [x.key, x]));
  const z = (k: string) => m.get(k)?.z ?? null, c = (...keys: string[]) => keys.map(k => m.get(k)?.citation ?? r.get(k)?.citation ?? k);
  const out: PremarketDivergence[] = [];
  const opposite = (a: number | null, b: number | null, t = 0.5) => a !== null && b !== null && Math.abs(a) >= t && Math.abs(b) >= t && Math.sign(a) !== Math.sign(b);
  const es = z("es"), nq = z("nq"), rty = z("rty");
  if (es !== null && rty !== null && es > 0.3 && rty - es <= -1) out.push({ id: "narrow", text: "ES 上涨但 RTY 明显落后：上涨可能集中于大盘权重。", citations: c("es", "rty") });
  if (opposite(es, rty)) out.push({ id: "es-rty", text: "ES 与 RTY 方向相反：大盘与小盘分歧。", citations: c("es", "rty") });
  const semis = [z("soxx"), z("smh")].filter((v): v is number => v !== null);
  const semiZ = semis.length ? semis.reduce((a, b) => a + b, 0) / semis.length : null;
  for (const k of ["kospi", "ewy"]) if (opposite(semiZ, z(k))) out.push({ id: `semis-${k}`, text: `美国半导体与 ${m.get(k)!.label} 方向相反：查时差、汇率与行业构成。`, citations: c("soxx", "smh", k) });
  if (opposite(nq, z("btc"))) out.push({ id: "nq-btc", text: "NQ 与 BTC 方向相反：查加密市场独有事件。", citations: c("nq", "btc") });
  const hygIef = r.get("hyg-ief")?.z ?? null;
  if (es !== null && hygIef !== null && es > 0.5 && hygIef < -0.5) out.push({ id: "equity-credit", text: "股指期货上涨但 HYG/IEF 走弱：股债信用背离。", citations: c("es", "hyg-ief") });
  if (es !== null && z("vix") !== null && es > 0.5 && z("vix")! > 0.5) out.push({ id: "vix-es", text: "ES 与 VIX 同涨：上涨伴随对冲需求上升。", citations: c("es", "vix") });
  if (z("gold") !== null && z("dxy") !== null && z("gold")! > 0.5 && z("dxy")! > 0.5) out.push({ id: "gold-dxy", text: "黄金与美元同涨：常见于避险，不按美元/黄金反向套用。", citations: c("gold", "dxy") });
  if (z("wti") !== null && z("usdcad") !== null && z("wti")! > 0.5 && z("usdcad")! > 0.5) out.push({ id: "oil-cad", text: "油价上涨但加元走弱（USD/CAD 上涨）：美元或利差主导。", citations: c("wti", "usdcad") });
  if (opposite(z("copper"), z("wti"))) out.push({ id: "copper-oil", text: "铜与原油方向相反：区分工业需求与能源供给因素。", citations: c("copper", "wti") });
  const zt = z("zt"), zb = z("zb");
  if (opposite(zt, zb)) out.push({ id: "curve-twist", text: "2 年与 30 年国债期货方向相反：曲线扭转。", citations: c("zt", "zb") });
  if (opposite(es, z("ym"))) out.push({ id: "es-ym", text: "ES 与 YM 方向相反：三大期货不一致。", citations: c("es", "ym") });
  return out;
}

/** Curve shape from Treasury-futures yield proxies (section 6.6). Price z is flipped into yield direction. */
export function curveShape(metrics: PremarketMetric[]): { shape: "bear-steepening" | "bull-steepening" | "bear-flattening" | "bull-flattening" | "parallel" | "none" | "unknown"; label: string; citations: string[] } {
  const m = new Map(metrics.map(x => [x.key, x]));
  const short = m.get("zt"), zb = m.get("zb"), long = zb && zb.z !== null ? zb : m.get("zn");
  if (!short || !long || short.z === null || long.z === null) return { shape: "unknown", label: "缺少国债期货数据", citations: [] };
  const s = -short.z, l = -long.z, citations = [short.citation, long.citation];
  if (Math.abs(s) < 1 && Math.abs(l) < 1) return { shape: "none", label: "无明显形态（变化均小于 1 个日波动）", citations };
  if (Math.sign(s) === Math.sign(l) && Math.abs(Math.abs(l) - Math.abs(s)) < 0.3) return { shape: "parallel", label: s > 0 ? "收益率平行上行" : "收益率平行下行", citations };
  const up = (s + l) > 0, longer = Math.abs(l) > Math.abs(s);
  if (up) return longer ? { shape: "bear-steepening", label: "熊陡：长端收益率上行更多", citations } : { shape: "bear-flattening", label: "熊平：短端收益率上行更多", citations };
  return longer ? { shape: "bull-flattening", label: "牛平：长端收益率下行更多", citations } : { shape: "bull-steepening", label: "牛陡：短端收益率下行更多", citations };
}

/** Transparent equal-weight risk-appetite composite (section 6.8): each component's z clipped to ±3, sign so that + = risk-on. Reference only. */
export function riskComposite(metrics: PremarketMetric[], ratios: PremarketRatio[]) {
  const m = new Map(metrics.map(x => [x.key, x.z])), r = new Map(ratios.map(x => [x.key, x.z]));
  const parts = [
    { key: "es", label: "ES", sign: 1, z: m.get("es") }, { key: "nq", label: "NQ", sign: 1, z: m.get("nq") }, { key: "rty", label: "RTY", sign: 1, z: m.get("rty") },
    { key: "vix", label: "VIX（反向）", sign: -1, z: m.get("vix") }, { key: "hyg-ief", label: "HYG/IEF", sign: 1, z: r.get("hyg-ief") },
    { key: "audjpy", label: "AUD/JPY", sign: 1, z: m.get("audjpy") }, { key: "copper-gold", label: "铜金比", sign: 1, z: r.get("copper-gold") },
    { key: "dxy", label: "DXY（反向）", sign: -1, z: m.get("dxy") }, { key: "btc", label: "BTC", sign: 1, z: m.get("btc") },
  ].map(p => ({ ...p, z: p.z ?? null, contribution: p.z === null || p.z === undefined ? null : round(Math.max(-3, Math.min(3, p.z)) * p.sign) }));
  const used = parts.filter(p => p.contribution !== null);
  const score = used.length >= 5 ? round(used.reduce((a, p) => a + p.contribution!, 0) / used.length) : null;
  return { score, components: parts, label: score === null ? "数据不足" : score >= 0.5 ? "偏风险偏好" : score <= -0.5 ? "偏避险" : "中性/分化" };
}

export interface PremarketSnapshot {
  schemaVersion: 1; asOf: string; marketDate: string; openAt: string | null; basis: "calendar" | "weekday-default" | "manual";
  metrics: PremarketMetric[]; ratios: PremarketRatio[]; scenarios: ScenarioCheck[]; divergences: PremarketDivergence[];
  curve: ReturnType<typeof curveShape>; composite: ReturnType<typeof riskComposite>; warnings: string[];
}
export function buildPremarketSnapshot(input: { asOf: number; marketDate: string; openAt: string | null; basis: PremarketSnapshot["basis"]; series: Map<string, PmSeries | null> }): PremarketSnapshot {
  const metrics = PREMARKET_INSTRUMENTS.map(i => computePremarketMetric(i, input.series.get(i.key) ?? null, input.asOf));
  const ratios = premarketRatios(metrics);
  const missing = metrics.filter(m => m.last === null).map(m => m.label);
  const stale = metrics.filter(m => m.last !== null && !m.current).map(m => m.label);
  const warnings = [
    ...(missing.length ? [`缺数据：${missing.join("、")}`] : []),
    ...(stale.length ? [`盘前无成交、使用最新数据（前一时段）：${stale.join("、")}`] : []),
    "z = 变化 ÷ 近 20 个交易日日波动；期货含换月影响；ETF 盘前流动性低。",
  ];
  return { schemaVersion: 1, asOf: new Date(input.asOf).toISOString(), marketDate: input.marketDate, openAt: input.openAt, basis: input.basis,
    metrics, ratios, scenarios: premarketScenarios(metrics, ratios), divergences: premarketDivergences(metrics, ratios), curve: curveShape(metrics), composite: riskComposite(metrics, ratios), warnings };
}

// ---------- LLM output ----------
const text = z.string().trim().min(1).max(600);
const cites = z.array(z.string().min(1).max(180)).min(1).max(10);
export const PREMARKET_DRIVERS = { growth: "增长", rates: "利率", credit: "信用", liquidity: "流动性/去杠杆", "supply-shock": "供给冲击", "safe-haven": "避险", "idiosyncratic": "个别事件", unclear: "未明确" } as const;
export const PREMARKET_CHECK_KEYS = { breadth: "大盘与广度", futures: "盘前期货", "korea-semis": "韩国与半导体", rates: "利率", credit: "信用", dollar: "美元", fx: "汇率", crypto: "加密", metals: "金属", oil: "原油", volatility: "波动" } as const;
export const PremarketOutputSchema = z.object({
  stance: z.enum(["risk-on", "risk-off", "neutral", "mixed"]),
  headline: text,
  primaryDriver: z.enum(Object.keys(PREMARKET_DRIVERS) as [keyof typeof PREMARKET_DRIVERS, ...(keyof typeof PREMARKET_DRIVERS)[]]),
  driverExplanation: text,
  openingBias: z.object({ direction: z.enum(["up", "down", "flat", "two-way"]), conviction: z.enum(["low", "medium", "high"]), reason: text, citations: cites }).strict(),
  checklist: z.array(z.object({ key: z.enum(Object.keys(PREMARKET_CHECK_KEYS) as [keyof typeof PREMARKET_CHECK_KEYS, ...(keyof typeof PREMARKET_CHECK_KEYS)[]]), reading: text, signal: z.enum(["supportive", "adverse", "neutral", "missing"]), citations: z.array(z.string().max(180)).max(10) }).strict()).min(6).max(11),
  scenarios: z.array(z.object({ id: z.string().min(1).max(40), likelihood: z.enum(["high", "medium", "low"]), reason: text }).strict()).min(1).max(6),
  supporting: z.array(z.object({ text, citations: cites }).strict()).min(1).max(5),
  divergences: z.array(z.object({ text, explanation: text, citations: cites }).strict()).max(6),
  invalidation: z.array(text).min(1).max(4),
  openingChecks: z.array(text).min(3).max(5),
  portfolio: z.object({ relevance: text, citations: z.array(z.string().max(180)).max(10) }).strict(),
  dailyReportAlignment: text,
  limitations: z.array(text).min(1).max(5),
}).strict();
export type PremarketOutput = z.infer<typeof PremarketOutputSchema>;

export interface PremarketRun {
  id: string; marketDate: string; trigger: "auto" | "manual"; status: "running" | "completed" | "failed";
  createdAt: string; completedAt: string | null; provider: string | null; model: string | null; promptVersion: string;
  snapshot: PremarketSnapshot | null; context: { dailyReport: { citation: string; date: string; title: string } | null; positions: number; news: number } | null;
  output: PremarketOutput | null; error: string | null; usage: { inputTokens: number | null; outputTokens: number | null } | null;
}
export type PremarketRunSummary = Omit<PremarketRun, "snapshot" | "output"> & { stance: PremarketOutput["stance"] | null; headline: string | null };
export const premarketRunSummary = ({ snapshot: _s, output, ...rest }: PremarketRun): PremarketRunSummary => ({ ...rest, stance: output?.stance ?? null, headline: output?.headline ?? null });
