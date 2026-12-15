// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import Decimal from "decimal.js";
import { memo } from "react";
import type { MarkBasis, PositionSortKey, ValuedPosition, ValuedPositionGroup, ValuedPositionTotals } from "@invest/domain";
import { formatMarketTimestamp, formatMoney, formatTimestamp } from "./format";

// Shared live-valuation table for the positions page and the per-account broker view. Every number comes from
// `valuePositions` in the domain package; this file only decides how to show it (readable contract labels,
// signed colours, grouping by underlying, sortable headers and the card layout on narrow screens).
export const MARK_BASIS_LABEL: Record<MarkBasis, string> = { last: "最近成交价", mid: "买卖中间价" };
export const pnlClass = (value: string | null | undefined): string => value == null ? "" : new Decimal(value).gt(0) ? "pnl-positive" : new Decimal(value).lt(0) ? "pnl-negative" : "pnl-flat";
export const signedMoney = (value: string | null | undefined, scale = 2): string => value == null ? "—" : `${new Decimal(value).gt(0) ? "+" : ""}${formatMoney(value, scale)}`;
export const signedPercent = (value: string | null | undefined): string => value == null ? "—" : `${new Decimal(value).gt(0) ? "+" : ""}${new Decimal(value).toFixed(2)}%`;
const priceScale = (row: ValuedPosition) => row.kind === "期权" ? 4 : 2;
const expiryText = (row: ValuedPosition) => row.option === null ? "" : row.option.daysToExpiry === null ? "" : row.option.expired ? "（已到期）" : row.option.daysToExpiry === 0 ? "（今日到期）" : `（${row.option.daysToExpiry} 天后）`;
const directionText = (row: ValuedPosition) => {
  const long = row.direction === "long", size = row.contractSize && row.contractSize !== "1" ? ` · 每张 ×${row.contractSize}` : "";
  if (row.direction === "unknown" || row.direction === "mixed") return "多空待核实";
  if (row.option) return `${row.marketDirection === "bearish" ? "看空" : "看多"}标的 · ${long ? "买入" : "卖出"}${row.option.type === "P" ? "认沽" : "认购"}${size}`;
  return long ? "买入持有" : "卖出持有（空头）";
};
/** "10/14 16:00 ET": compact New York time for table sublines (the tiles keep the full timestamp). */
const shortMarketTime = (value: string | null): string => {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return `${new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value)).replace(",", "")} ET`;
};
export const markSourceLabel = (row: ValuedPosition): string => !row.mark ? "暂无报价"
  : row.mark.source === "broker-report" ? `券商报告价${row.reportDay ? ` · ${row.reportDay}` : ""}`
    : `${row.mark.marketState === "closed" ? "休市 · " : ""}${row.mark.source === "tradier-mid" ? "中间价 · " : ""}${shortMarketTime(row.mark.at)}`;

export function ValuationTiles({ totals, basis }: { totals: ValuedPositionTotals[]; basis: MarkBasis }) {
  if (!totals.length) return null;
  return <>{totals.map(t => <div className="valuation-tiles" key={t.currency} role="group" aria-label={`${t.currency} 持仓估值`}>
    <div><span>持仓市值 · {t.currency}</span><strong className="numeric">{formatMoney(t.marketValue)}</strong><p>{t.valued} / {t.count} 项已估值{t.reportPriced ? `，${t.reportPriced} 项暂按券商报告价（无 Tradier 报价）` : `，按 Tradier ${MARK_BASIS_LABEL[basis]}`}{t.quotedAt ? ` · 最新报价 ${formatMarketTimestamp(t.quotedAt)}` : ""}</p></div>
    <div><span>未实现盈亏 · {t.currency}</span><strong className={`numeric ${pnlClass(t.unrealizedPnl)}`}>{signedMoney(t.unrealizedPnl)}<small>{t.unrealizedPct === null ? "" : signedPercent(t.unrealizedPct)}</small></strong><p>券商报告口径 {t.reportedUnrealizedPnl === null ? "部分账户未提供" : signedMoney(t.reportedUnrealizedPnl)}</p></div>
    <div><span>今日变动 · {t.currency}</span><strong className={`numeric ${pnlClass(t.dayChange)}`}>{signedMoney(t.dayChange)}</strong><p>{t.dayChangeCount ? `${t.dayChangeCount} 项有 Tradier 当日涨跌额` : "暂无当日涨跌数据"}</p></div>
    <div><span>持仓净成本 · {t.currency}</span><strong className="numeric">{formatMoney(t.cost)}</strong><p>{t.costComplete ? "券商报告成本 · 多头为正、空头收入为负" : `${t.count - t.valued > 0 ? "部分持仓缺少成本或报价" : "部分持仓缺少成本"}`}</p></div>
  </div>)}</>;
}

const COLUMNS: { key: PositionSortKey | null; label: string; className: string; numeric: boolean }[] = [
  { key: "label", label: "标的", className: "cell-symbol", numeric: false },
  { key: "quantity", label: "方向 / 数量", className: "cell-quantity", numeric: true },
  { key: "cost", label: "成本", className: "cell-cost", numeric: true },
  { key: "mark", label: "最新价", className: "cell-mark", numeric: true },
  { key: "marketValue", label: "市值", className: "cell-value", numeric: true },
  { key: "unrealizedPnl", label: "未实现盈亏", className: "cell-pnl", numeric: true },
  { key: "dayChange", label: "今日变动", className: "cell-day", numeric: true },
  { key: null, label: "券商报告", className: "cell-reported", numeric: true },
];
export interface PositionSort { key: PositionSortKey; descending: boolean }
export function nextPositionSort(current: PositionSort, key: PositionSortKey): PositionSort {
  return current.key === key ? { key, descending: !current.descending } : { key, descending: key !== "label" };
}
const groupSortValue = (group: ValuedPositionGroup, key: PositionSortKey): string | null => {
  switch (key) {
    case "label": return group.underlying;
    case "cost": return group.cost;
    case "marketValue": return group.marketValue;
    case "unrealizedPnl": return group.unrealizedPnl;
    case "dayChange": return group.dayChange;
    case "unrealizedPct": return group.unrealizedPnl !== null && group.cost !== null && !new Decimal(group.cost).isZero() ? new Decimal(group.unrealizedPnl).div(new Decimal(group.cost).abs()).toFixed() : null;
    case "quantity": return group.rows[0]?.quantity ?? null;
    case "mark": return group.rows[0]?.mark?.price ?? null;
  }
};
export function sortGroups(groups: ValuedPositionGroup[], sort: PositionSort): ValuedPositionGroup[] {
  return [...groups].sort((a, b) => {
    const left = groupSortValue(a, sort.key), right = groupSortValue(b, sort.key);
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    const order = sort.key === "label" ? left.localeCompare(right) : new Decimal(left).comparedTo(right);
    return sort.descending ? -order : order;
  });
}

export interface PositionsTableProps { rows: ValuedPosition[]; groups?: ValuedPositionGroup[] | null; showAccount?: boolean; sort: PositionSort; onSort: (key: PositionSortKey) => void }
export const PositionsTable = memo(function PositionsTable({ rows, groups, showAccount = false, sort, onSort }: PositionsTableProps) {
  const body = groups ? sortGroups(groups, sort).flatMap(group => [
    ...(group.legs > 1 ? [<GroupRow key={`group:${group.id}`} group={group} />] : []),
    ...group.rows.map(row => <PositionRow key={row.key} row={row} showAccount={showAccount} inGroup={group.legs > 1} />),
  ]) : rows.map(row => <PositionRow key={row.key} row={row} showAccount={showAccount} inGroup={false} />);
  return <table className="position-table positions-live">
    <thead><tr>{COLUMNS.map(column => <th key={column.label} scope="col" className={`${column.className}${column.numeric ? " numeric" : ""}`} aria-sort={column.key !== null && sort.key === column.key ? sort.descending ? "descending" : "ascending" : undefined}>
      {column.key === null ? column.label : <button type="button" className="sort-button" onClick={() => onSort(column.key!)}>{column.label}<i aria-hidden="true">{sort.key === column.key ? sort.descending ? "↓" : "↑" : "↕"}</i></button>}
    </th>)}</tr></thead>
    <tbody>{body}</tbody>
  </table>;
});

function GroupRow({ group }: { group: ValuedPositionGroup }) {
  return <tr className="position-group-row">
    <th scope="rowgroup" colSpan={2}><strong>{group.underlying}</strong><span>{group.legs} 腿 · {group.longLegs} 多 / {group.shortLegs} 空{group.expiries.length ? ` · 到期 ${group.expiries.join("、")}` : ""}{group.brokers.length > 1 ? ` · ${group.brokers.join(" + ")}` : ""}</span></th>
    <td className="numeric" data-label="成本合计">{formatMoney(group.cost)}</td>
    <td className="numeric cell-mark" aria-hidden="true" />
    <td className="numeric" data-label="市值合计">{formatMoney(group.marketValue)}</td>
    <td className={`numeric ${pnlClass(group.unrealizedPnl)}`} data-label="未实现合计">{signedMoney(group.unrealizedPnl)}</td>
    <td className={`numeric ${pnlClass(group.dayChange)}`} data-label="今日合计">{signedMoney(group.dayChange)}</td>
    <td className="numeric cell-reported" aria-hidden="true">{group.valued < group.legs ? `${group.valued} / ${group.legs} 已估值` : ""}</td>
  </tr>;
}

function PositionRow({ row, showAccount, inGroup }: { row: ValuedPosition; showAccount: boolean; inGroup: boolean }) {
  const scale = priceScale(row);
  return <tr className={`position-row${inGroup ? " position-row--leg" : ""}${row.marketValue === null ? " position-row--unvalued" : ""}`} data-symbol={row.symbol}>
    <td className="cell-symbol"><strong>{row.label}</strong><span>{row.option ? `${row.option.expiry} 到期${expiryText(row)} · ${row.symbol}` : row.kind}</span>{showAccount && <span className="position-account">{row.brokerName} · {row.accountId}</span>}{row.notes.length > 0 && <span className="position-note">{row.notes.join("；")}</span>}</td>
    <td className="numeric cell-quantity" data-label="方向 / 数量"><strong><i className={`direction-badge direction--${row.direction}`}>{row.direction === "long" ? "多" : row.direction === "short" ? "空" : "?"}</i>{new Decimal(row.quantity).abs().toFixed()}</strong><span>{directionText(row)}</span></td>
    <td className="numeric cell-cost" data-label="成本"><strong>{formatMoney(row.averageCost, scale)}</strong><span>合计 {formatMoney(row.costBasis)}</span></td>
    <td className="numeric cell-mark" data-label="最新价"><strong>{formatMoney(row.mark?.price ?? null, scale)}</strong><span>{markSourceLabel(row)}</span>{row.mark && row.mark.bid !== null && row.mark.ask !== null && <span>买 {formatMoney(row.mark.bid, scale)} / 卖 {formatMoney(row.mark.ask, scale)}</span>}</td>
    <td className="numeric cell-value" data-label="市值"><strong>{formatMoney(row.marketValue)}</strong>{row.marketValue !== null && row.reported.marketValue !== null && !new Decimal(row.marketValue).eq(row.reported.marketValue) && <span>报告 {formatMoney(row.reported.marketValue)}</span>}</td>
    <td className={`numeric cell-pnl ${pnlClass(row.unrealizedPnl)}`} data-label="未实现盈亏"><strong>{signedMoney(row.unrealizedPnl)}</strong><span className={pnlClass(row.unrealizedPct)}>{row.unrealizedPct === null ? "" : signedPercent(row.unrealizedPct)}</span></td>
    <td className={`numeric cell-day ${pnlClass(row.dayChange)}`} data-label="今日变动"><strong>{signedMoney(row.dayChange)}</strong><span className={pnlClass(row.mark?.change)}>{row.mark?.changePercent != null ? signedPercent(row.mark.changePercent) : row.mark?.source === "broker-report" ? "无当日数据" : ""}</span></td>
    <td className="numeric cell-reported" data-label="券商报告"><strong>{formatMoney(row.reported.unrealizedPnl)}</strong><span>{row.reported.markPrice != null ? `报告价 ${formatMoney(row.reported.markPrice, scale)} · ` : ""}{row.environment === "live" ? `同步 ${formatTimestamp(row.syncedAt)}` : `截至 ${row.reportDay ?? row.asOf}`}</span></td>
  </tr>;
}
