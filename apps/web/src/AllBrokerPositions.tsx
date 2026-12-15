// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { brokerLabel, comparePositionValuations, groupPositionValuations, valuePositions, valuedPositionTotals, type BrokerSnapshot, type MarkBasis, type PositionSortKey } from "@invest/domain";
import { useTradierQuotes } from "./useTradierQuotes";
import { getJson } from "./api";
import { formatTimestamp } from "./format";
import { MARK_BASIS_LABEL, PositionsTable, ValuationTiles, nextPositionSort, type PositionSort } from "./PositionsTable";

const ASSET_FILTERS = ["股票 / ETF", "期权", "其他"] as const;

export const AllBrokerPositions = memo(function AllBrokerPositions() {
  const [accounts, setAccounts] = useState<BrokerSnapshot[]>([]);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [broker, setBroker] = useState("all");
  const [asset, setAsset] = useState("all");
  const [query, setQuery] = useState("");
  const [environment, setEnvironment] = useState("real");
  const [basis, setBasis] = useState<MarkBasis>("last");
  const [grouped, setGrouped] = useState(true);
  const [sort, setSort] = useState<PositionSort>({ key: "marketValue", descending: true });
  // Inventory only: the trade history is not needed here and would make every 15 s poll far heavier.
  const refresh = useCallback(async () => { try { const data = await getJson<{ accounts: BrokerSnapshot[] }>("/api/brokers?trades=0"); setAccounts(data.accounts); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "持仓读取失败"); } finally { setLoaded(true); } }, []);
  useEffect(() => { const update = () => void refresh(); window.addEventListener("invest:broker-data-updated", update); void refresh(); const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 15000); return () => { window.removeEventListener("invest:broker-data-updated", update); window.clearInterval(timer); }; }, [refresh]);
  const selected = useMemo(() => accounts.filter(a => (environment === "real" ? a.environment !== "sandbox" : a.environment === "sandbox") && (broker === "all" || a.broker === broker)), [accounts, environment, broker]);
  const market = useTradierQuotes(selected);
  const valuation = useMemo(() => valuePositions(selected, market.quotes, { basis }), [selected, market.quotes, basis]);
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return valuation.rows.filter(r => (asset === "all" || r.kind === asset) && (!needle || `${r.label} ${r.symbol} ${r.underlying}`.toLowerCase().includes(needle))).sort(comparePositionValuations(sort.key, sort.descending));
  }, [valuation, asset, query, sort]);
  const totals = useMemo(() => valuedPositionTotals(rows), [rows]);
  const groups = useMemo(() => grouped ? groupPositionValuations(rows) : null, [rows, grouped]);
  const onSort = useCallback((key: PositionSortKey) => setSort(current => nextPositionSort(current, key)), []);
  const quoteStatus = market.error ? `Tradier 报价读取失败：${market.error}；已有报价保留原成交时间。` : market.receivedAt ? `Tradier 报价读取于 ${formatTimestamp(market.receivedAt)} · 约每 30 秒刷新${market.environment === "sandbox" ? " · 模拟环境延迟约 15 分钟" : ""}` : selected.some(a => a.positions.length) ? "正在读取 Tradier 报价…" : "";
  return <section className="widget all-broker-positions">
    <div className="content-heading"><div><p className="eyebrow">ALL BROKER POSITIONS</p><h3>全部券商持仓</h3><p className="muted">{selected.length} 个账户 · {rows.length} 项持仓 · 市值与未实现盈亏按 Tradier {MARK_BASIS_LABEL[basis]}实时估算，数量与成本保留券商报告。</p></div><a className="secondary-button" href="#/brokers">查看资金与同步 →</a></div>
    {error && <p className="inline-error" role="alert">{error}<button className="text-button" onClick={() => void refresh()}>重试</button></p>}
    <div className="filter-toolbar"><input aria-label="搜索全部券商持仓" placeholder="搜索标的、合约…" value={query} onChange={e => setQuery(e.target.value)} /><label>券商<select aria-label="持仓券商" value={broker} onChange={e => setBroker(e.target.value)}><option value="all">全部券商</option>{[...new Set(accounts.map(a => a.broker))].map(b => <option key={b} value={b}>{brokerLabel(b)}</option>)}</select></label><label>类型<select aria-label="持仓资产类型" value={asset} onChange={e => setAsset(e.target.value)}><option value="all">全部类型</option>{ASSET_FILTERS.map(k => <option key={k}>{k}</option>)}</select></label><label>环境<select aria-label="持仓账户环境" value={environment} onChange={e => setEnvironment(e.target.value)}><option value="real">实盘 / 报表</option><option value="sandbox">模拟</option></select></label></div>
    <div className="valuation-toolbar">
      <div className="valuation-control"><span id="valuation-basis-label">估值价</span><div className="segmented-control" role="group" aria-labelledby="valuation-basis-label"><button type="button" aria-pressed={basis === "last"} onClick={() => setBasis("last")}>最近成交</button><button type="button" aria-pressed={basis === "mid"} onClick={() => setBasis("mid")}>买卖中间价</button></div></div>
      <div className="valuation-control"><span id="valuation-layout-label">排列</span><div className="segmented-control" role="group" aria-labelledby="valuation-layout-label"><button type="button" aria-pressed={grouped} onClick={() => setGrouped(true)}>按标的分组</button><button type="button" aria-pressed={!grouped} onClick={() => setGrouped(false)}>平铺</button></div></div>
      {quoteStatus && <span className={`valuation-status${market.error ? " valuation-status--error" : ""}`} role={market.error ? "alert" : undefined}>{quoteStatus}</span>}
    </div>
    <ValuationTiles totals={totals} basis={basis} />
    {rows.length ? <div className="position-table-wrap"><PositionsTable rows={rows} groups={groups} showAccount sort={sort} onSort={onSort} /></div> : <p className="empty-state">{!loaded ? "正在读取券商持仓…" : "当前筛选下没有持仓。"}</p>}
    <details className="valuation-notes"><summary>口径说明与数据来源</summary>
      <ul>
        <li>市值 = 数量 × 合约规模 × 估值价；未实现盈亏 = 市值 − 券商报告成本（空头成本为负）；今日变动 = 数量 × 合约规模 × Tradier 当日涨跌额。均不含尚未结算的费用。</li>
        <li>估值价默认取 Tradier 最近成交价，休市时为最近一笔成交；可切换为买卖中间价（期权在成交稀疏时更接近当前价值）。没有 Tradier 报价时退回券商报告价并在该行标注。</li>
        <li>合约规模来自券商持仓或 Tradier 合约信息，不假设 100；缺失时该行不估值并说明原因。已到期合约等待券商的到期 / 指派记录，不推定结算结果。</li>
        <li>“券商报告”列保留原值：IBKR、大象为报表日快照，Tradier 持仓接口只提供数量与成本，不提供市值与盈亏。</li>
        <li>总览的“未实现净盈亏”按成交复盘口径计算（含已记录费用、只计已核对的持仓），与本页按最新报价的估值可能不同。</li>
      </ul>
      <div className="holdings-sources">{selected.map(a => <p key={`${a.broker}:${a.accountId}:${a.environment}`}><strong>{brokerLabel(a.broker)} · {a.accountId}</strong>：{a.positions.length} 项持仓 · 数据截至 {a.environment === "live" ? formatTimestamp(a.asOf) : a.asOf} · 同步 {formatTimestamp(a.syncedAt)}</p>)}</div>
    </details>
  </section>;
});
