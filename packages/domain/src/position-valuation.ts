// free signals: https://194-242-56-10.sslip.io/m/gh
import { Decimal } from "decimal.js";
import { assetKind, brokerLabel } from "./broker-analytics.js";
import { brokerReportDay } from "./review-analytics.js";
import { tradierSymbol, type MarketQuote } from "./market-data.js";
import { marketDirection, optionIdentity, quantityDirection, type MarketDirection, type PositionDirection } from "./trade-direction.js";
import type { BrokerPosition, BrokerSnapshot } from "./workspace.js";

// Live valuation of broker inventory: the broker's reported quantity and cost stay as reported, and the
// market value / unrealized profit are recomputed from the latest Tradier quote (last trade, or bid/ask mid)
// instead of the price printed on the statement. A contract size is never assumed: it comes from the broker
// position, from the Tradier quote for that exact OCC contract, or is 1 for shares; otherwise the row is
// left unvalued with a note. Fees are not part of this view (the account performance keeps that accounting).
const Money = Decimal.clone({ precision: 40 });
const fixed = (value: InstanceType<typeof Money>) => value.toDecimalPlaces(8).toFixed();
const positive = (value: string | null | undefined): value is string => value != null && new Money(value).isFinite() && new Money(value).gt(0);
const finite = (value: string | null | undefined): value is string => value != null && new Money(value).isFinite();

export type MarkBasis = "last" | "mid";
export type MarkSource = "tradier-last" | "tradier-mid" | "broker-report";
export interface PositionMark {
  price: string; source: MarkSource; at: string | null;
  marketState: string | null; bid: string | null; ask: string | null; change: string | null; changePercent: string | null;
}
export interface PositionOptionInfo { expiry: string; strike: string; type: "C" | "P"; daysToExpiry: number | null; expired: boolean }
export interface ValuedPosition {
  key: string; broker: BrokerSnapshot["broker"]; brokerName: string; accountId: string; environment: BrokerSnapshot["environment"];
  asOf: string; reportDay: string | null; syncedAt: string; positionId: string;
  symbol: string; label: string; detail: string | null; underlying: string; kind: ReturnType<typeof assetKind>; option: PositionOptionInfo | null;
  quantity: string; direction: PositionDirection; marketDirection: MarketDirection;
  contractSize: string | null; contractSizeSource: "broker" | "tradier" | "equity" | null;
  currency: string; costBasis: string | null; averageCost: string | null;
  mark: PositionMark | null; marketValue: string | null; unrealizedPnl: string | null; unrealizedPct: string | null; dayChange: string | null;
  reported: { markPrice: string | null; marketValue: string | null; unrealizedPnl: string | null };
  notes: string[];
}
export interface ValuedPositionTotals {
  currency: string; count: number; valued: number;
  /** Rows priced from the broker report because Tradier had no quote for them. */
  reportPriced: number;
  cost: string | null; costComplete: boolean;
  marketValue: string | null; unrealizedPnl: string | null; unrealizedPct: string | null;
  dayChange: string | null; dayChangeCount: number;
  reportedMarketValue: string | null; reportedUnrealizedPnl: string | null;
  unvalued: string[]; quotedAt: string | null;
}
export interface ValuedPositionGroup {
  id: string; currency: string; underlying: string; kind: ReturnType<typeof assetKind>; rows: ValuedPosition[];
  legs: number; longLegs: number; shortLegs: number; expiries: string[]; brokers: string[];
  cost: string | null; marketValue: string | null; unrealizedPnl: string | null; dayChange: string | null; valued: number;
}
export interface ValuePositionsOptions { basis?: MarkBasis; now?: string | number | Date }

const newYorkDay = (now: string | number | Date | undefined) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now === undefined ? new Date() : new Date(now));
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

/** Readable label for an OCC contract ("TQQQ 75 Put") or the share symbol itself. */
export function positionLabel(symbol: string): { label: string; detail: string | null; underlying: string; option: Omit<PositionOptionInfo, "daysToExpiry" | "expired"> | null } {
  const normalized = tradierSymbol(symbol), identity = optionIdentity(normalized);
  if (!identity) return { label: normalized, detail: null, underlying: normalized, option: null };
  const expiry = `20${identity.expiry.slice(0, 2)}-${identity.expiry.slice(2, 4)}-${identity.expiry.slice(4, 6)}`;
  return { label: `${identity.underlying} ${identity.strike} ${identity.type === "P" ? "Put" : "Call"}`, detail: `${expiry} 到期 · ${normalized}`, underlying: identity.underlying, option: { expiry, strike: identity.strike, type: identity.type } };
}

function selectMark(quote: MarketQuote | undefined, basis: MarkBasis, reported: string | null | undefined): PositionMark | null {
  if (quote) {
    const base = { marketState: quote.freshness?.marketState ?? null, bid: quote.bid, ask: quote.ask, change: quote.change, changePercent: quote.changePercent };
    const mid = finite(quote.bid) && finite(quote.ask) && new Money(quote.bid).gte(0) && new Money(quote.ask).gte(quote.bid) ? fixed(new Money(quote.bid).plus(quote.ask).div(2)) : null;
    const midAt = [quote.bidAt, quote.askAt].filter((v): v is string => !!v).sort().at(-1) ?? null;
    if (basis === "mid" && mid !== null) return { ...base, price: mid, source: "tradier-mid", at: midAt };
    if (finite(quote.last) && new Money(quote.last).gte(0)) return { ...base, price: new Money(quote.last).toFixed(), source: "tradier-last", at: quote.tradeAt };
    if (mid !== null) return { ...base, price: mid, source: "tradier-mid", at: midAt };
  }
  if (finite(reported) && new Money(reported!).gte(0)) return { price: new Money(reported!).toFixed(), source: "broker-report", at: null, marketState: null, bid: null, ask: null, change: null, changePercent: null };
  return null;
}

function valuePosition(account: BrokerSnapshot, position: BrokerPosition, quotes: ReadonlyMap<string, MarketQuote>, basis: MarkBasis, today: string): ValuedPosition {
  const named = positionLabel(position.symbol), symbol = tradierSymbol(position.symbol), kind = assetKind(position.assetType);
  const quote = position.currency === "USD" ? quotes.get(symbol) : undefined;
  const notes: string[] = [];
  const direction = quantityDirection(position.quantity);
  const option: PositionOptionInfo | null = named.option ? { ...named.option, daysToExpiry: daysBetween(today, named.option.expiry), expired: named.option.expiry < today } : null;
  let contractSize: string | null = null, contractSizeSource: ValuedPosition["contractSizeSource"] = null;
  if (positive(position.multiplier)) { contractSize = new Money(position.multiplier).toFixed(); contractSizeSource = "broker"; }
  else if (option && positive(quote?.contractSize)) { contractSize = new Money(quote!.contractSize!).toFixed(); contractSizeSource = "tradier"; }
  else if (!option && kind === "股票 / ETF") { contractSize = "1"; contractSizeSource = "equity"; }
  const mark = selectMark(quote, basis, position.markPrice);
  const quantity = new Money(position.quantity);
  const cost = finite(position.costBasis) ? new Money(position.costBasis) : null;
  let marketValue: InstanceType<typeof Money> | null = null, unrealized: InstanceType<typeof Money> | null = null, dayChange: InstanceType<typeof Money> | null = null;
  if (position.currency !== "USD") notes.push(`${position.currency} 持仓不请求 Tradier 报价，仅显示券商报告`);
  if (contractSize === null) notes.push("合约规模待核实，未按最新价估值");
  if (option?.expired) notes.push("合约已到期，等待券商的到期 / 指派结算记录");
  if (!mark) notes.push(position.currency === "USD" ? "暂无 Tradier 报价或券商报告价格，未估值" : "缺少报告价格，未估值");
  else if (mark.source === "broker-report" && position.currency === "USD") notes.push("暂无 Tradier 报价，采用券商报告价格");
  if (mark && contractSize !== null) {
    marketValue = quantity.mul(contractSize).mul(mark.price);
    if (cost) unrealized = marketValue.minus(cost); else notes.push("券商未提供成本，未计算未实现盈亏");
    if (mark.source !== "broker-report" && finite(mark.change)) dayChange = quantity.mul(contractSize).mul(mark.change);
  }
  const averageCost = finite(position.averageCost) ? new Money(position.averageCost).toFixed()
    : cost && contractSize !== null && !quantity.isZero() ? fixed(cost.abs().div(quantity.abs().mul(contractSize))) : null;
  return {
    key: `${account.broker}:${account.accountId}:${account.environment}:${position.id}`, broker: account.broker, brokerName: brokerLabel(account.broker), accountId: account.accountId, environment: account.environment,
    asOf: account.asOf, reportDay: brokerReportDay(account.asOf), syncedAt: account.syncedAt, positionId: position.id,
    symbol, label: named.label, detail: named.detail, underlying: named.underlying, kind, option,
    quantity: quantity.toFixed(), direction, marketDirection: marketDirection(symbol, direction),
    contractSize, contractSizeSource, currency: position.currency, costBasis: cost ? cost.toFixed() : null, averageCost,
    mark, marketValue: marketValue ? fixed(marketValue) : null, unrealizedPnl: unrealized ? fixed(unrealized) : null,
    unrealizedPct: unrealized && cost && !cost.isZero() ? fixed(unrealized.div(cost.abs()).mul(100)) : null,
    dayChange: dayChange ? fixed(dayChange) : null,
    reported: { markPrice: position.markPrice ?? null, marketValue: position.marketValue, unrealizedPnl: position.unrealizedPnl },
    notes,
  };
}

const sum = (values: (string | null)[]): string | null => { const known = values.filter((v): v is string => v !== null); return known.length ? fixed(known.reduce((n, v) => n.plus(v), new Money(0))) : null; };
const exact = (values: (string | null)[]): string | null => values.some(v => v === null) ? null : sum(values);

export function valuedPositionTotals(rows: ValuedPosition[]): ValuedPositionTotals[] {
  const byCurrency = new Map<string, ValuedPosition[]>();
  for (const row of rows) byCurrency.set(row.currency, [...(byCurrency.get(row.currency) ?? []), row]);
  return [...byCurrency].map(([currency, list]) => {
    const valued = list.filter(r => r.marketValue !== null);
    const withPnl = valued.filter(r => r.unrealizedPnl !== null);
    const cost = sum(list.map(r => r.costBasis)), unrealized = sum(withPnl.map(r => r.unrealizedPnl));
    const pnlCost = withPnl.reduce((n, r) => n.plus(new Money(r.costBasis!).abs()), new Money(0));
    const quotedAt = list.map(r => r.mark?.source === "broker-report" ? null : r.mark?.at ?? null).filter((v): v is string => !!v).sort().at(-1) ?? null;
    return {
      currency, count: list.length, valued: valued.length, reportPriced: valued.filter(r => r.mark?.source === "broker-report").length, cost, costComplete: list.every(r => r.costBasis !== null),
      marketValue: sum(valued.map(r => r.marketValue)), unrealizedPnl: unrealized,
      unrealizedPct: unrealized !== null && pnlCost.gt(0) ? fixed(new Money(unrealized).div(pnlCost).mul(100)) : null,
      dayChange: sum(list.map(r => r.dayChange)), dayChangeCount: list.filter(r => r.dayChange !== null).length,
      reportedMarketValue: exact(list.map(r => r.reported.marketValue)), reportedUnrealizedPnl: exact(list.map(r => r.reported.unrealizedPnl)),
      unvalued: list.filter(r => r.marketValue === null || r.unrealizedPnl === null).map(r => `${r.brokerName} ${r.label}`), quotedAt,
    };
  });
}

/** Same underlying (and currency) across accounts in one group: shares first, then contracts by expiry and strike. */
export function groupPositionValuations(rows: ValuedPosition[]): ValuedPositionGroup[] {
  const groups = new Map<string, ValuedPosition[]>();
  for (const row of rows) { const id = `${row.currency}:${row.underlying}`; groups.set(id, [...(groups.get(id) ?? []), row]); }
  return [...groups].map(([id, list]) => {
    const sorted = [...list].sort((a, b) => Number(!!a.option) - Number(!!b.option) || (a.option && b.option ? a.option.expiry.localeCompare(b.option.expiry) || new Money(a.option.strike).comparedTo(b.option.strike) || a.option.type.localeCompare(b.option.type) : 0) || a.brokerName.localeCompare(b.brokerName));
    const first = sorted[0]!;
    return {
      id, currency: first.currency, underlying: first.underlying, kind: sorted.every(r => r.kind === "期权") ? "期权" : sorted.every(r => r.kind === "股票 / ETF") ? "股票 / ETF" : "其他", rows: sorted,
      legs: sorted.length, longLegs: sorted.filter(r => r.direction === "long").length, shortLegs: sorted.filter(r => r.direction === "short").length,
      expiries: [...new Set(sorted.flatMap(r => r.option ? [r.option.expiry] : []))].sort(), brokers: [...new Set(sorted.map(r => r.brokerName))],
      cost: sum(sorted.map(r => r.costBasis)), marketValue: sum(sorted.map(r => r.marketValue)), unrealizedPnl: sum(sorted.map(r => r.unrealizedPnl)), dayChange: sum(sorted.map(r => r.dayChange)),
      valued: sorted.filter(r => r.marketValue !== null).length,
    };
  });
}

export type PositionSortKey = "label" | "quantity" | "cost" | "mark" | "marketValue" | "unrealizedPnl" | "unrealizedPct" | "dayChange";
const sortValue = (row: ValuedPosition, key: PositionSortKey): string | null => key === "label" ? row.label : key === "quantity" ? row.quantity : key === "cost" ? row.costBasis : key === "mark" ? row.mark?.price ?? null : row[key];
/** Numeric sort on decimal strings; unvalued rows always sink to the end regardless of direction. */
export function comparePositionValuations(key: PositionSortKey, descending: boolean) {
  return (a: ValuedPosition, b: ValuedPosition): number => {
    const left = sortValue(a, key), right = sortValue(b, key);
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    const order = key === "label" ? left.localeCompare(right) : new Money(left).comparedTo(right);
    return descending ? -order : order;
  };
}

export function valuePositions(accounts: readonly BrokerSnapshot[], quotes: ReadonlyMap<string, MarketQuote>, options: ValuePositionsOptions = {}): { rows: ValuedPosition[]; totals: ValuedPositionTotals[]; groups: ValuedPositionGroup[]; basis: MarkBasis } {
  const basis = options.basis ?? "last", today = newYorkDay(options.now);
  const rows = accounts.flatMap(account => account.positions.filter(p => finite(p.quantity) && !new Money(p.quantity).isZero()).map(position => valuePosition(account, position, quotes, basis, today)));
  return { rows, totals: valuedPositionTotals(rows), groups: groupPositionValuations(rows), basis };
}
