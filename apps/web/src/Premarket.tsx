// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { useCallback, useEffect, useState } from "react";
import { PREMARKET_CHECK_KEYS, PREMARKET_DRIVERS, type DailyLlmStatus, type PremarketMetric, type PremarketRun, type PremarketRunSummary, type PremarketSnapshot } from "@invest/domain";
import { getJson, writeJson } from "./api";

// Pre-market cross-asset analysis (framework: before_day/盘前观察清单与关联.md).
const API = "/api/research/premarket";
const STANCES = { "risk-on": "偏风险偏好", "risk-off": "偏避险", neutral: "中性", mixed: "分化" } as const;
const BIAS = { up: "偏高开/上行", down: "偏低开/下行", flat: "平开", "two-way": "双向" } as const;
const CONVICTION = { low: "低", medium: "中", high: "高" } as const;
const SIGNAL = { supportive: "支持", adverse: "不利", neutral: "中性", missing: "缺数据" } as const;
const LIKELIHOOD = { high: "高", medium: "中", low: "低" } as const;
const GROUPS = { equity: "美股与期货", semis: "韩国与半导体", rates: "利率", credit: "信用", fx: "美元与汇率", crypto: "加密", metals: "金属", energy: "原油与航空", volatility: "波动率" } as const;
const GAP = { tiny: "微小", small: "小", medium: "中", large: "大" } as const;
const BAND = { flat: "平", mild: "温和", clear: "明显", extreme: "异常" } as const;
const stamp = (date: string | null) => date ? new Date(date).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) : "—";
const nyStamp = (date: string | null) => date ? new Date(date).toLocaleString("zh-CN", { timeZone: "America/New_York", hour12: false, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const tone = (v: number | null) => v === null ? "" : v > 0.3 ? "pnl-positive" : v < -0.3 ? "pnl-negative" : "pnl-flat";
const fmt = (v: number | null, digits = 2) => v === null ? "—" : v.toLocaleString("en-US", { maximumFractionDigits: digits });
const signed = (v: number | null, unit = "") => v === null ? "—" : `${v > 0 ? "+" : ""}${fmt(v)}${unit}`;

interface State { runs: PremarketRunSummary[]; latest: PremarketRun | null; running: boolean; schedule: { auto: boolean; leadMinutes: number; next: { date: string; openAt: string; runAt: string; basis: string } | null }; provider: DailyLlmStatus }

export function Premarket({ active }: { active: boolean }) {
  const [state, setState] = useState<State | null>(null), [run, setRun] = useState<PremarketRun | null>(null);
  const [error, setError] = useState(""), [starting, setStarting] = useState(false), [reload, setReload] = useState(0);
  const refresh = useCallback(() => setReload(n => n + 1), []);
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    void getJson<State>(API, abort.signal).then(s => { setState(s); setRun(current => current && current.status !== "running" && s.runs.some(r => r.id === current.id) && current.id !== s.latest?.id ? current : s.latest); setError(""); })
      .catch(e => { if (!abort.signal.aborted) setError(e instanceof Error ? e.message : "盘前分析读取失败"); });
    return () => abort.abort();
  }, [active, reload]);
  // Poll while a run is in progress.
  useEffect(() => {
    if (!active || !(state?.running || run?.status === "running")) return;
    const timer = setTimeout(refresh, 3000);
    return () => clearTimeout(timer);
  }, [active, state, run, refresh]);
  const start = async () => {
    setStarting(true); setError("");
    try { await writeJson(`${API}/runs`, "POST", {}); refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "无法开始盘前分析"); }
    finally { setStarting(false); }
  };
  const open = async (id: string) => {
    try { setRun((await getJson<{ run: PremarketRun }>(`${API}/runs/${id}`)).run); } catch (e) { setError(e instanceof Error ? e.message : "读取失败"); }
  };
  const next = state?.schedule.next;
  return <section className="premarket">
    <div className="content-heading"><div><p className="eyebrow">PRE-MARKET</p><h3>盘前大盘分析</h3></div>
      <div className="premarket-actions">
        <small>{state ? state.schedule.auto ? next ? `下次自动：${stamp(next.runAt)}（开盘前 ${state.schedule.leadMinutes} 分钟${next.basis === "calendar" ? "，按交易日历" : "，无日历按工作日"}）` : "近期无交易日" : "自动生成已关闭（PREMARKET_AUTO=0）" : "读取中…"}</small>
        <button className="primary-button" disabled={starting || !!state?.running} onClick={() => void start()}>{state?.running ? "分析进行中…" : starting ? "启动中…" : "立即生成"}</button>
      </div>
    </div>
    <p className="premarket-intro">每个交易日开盘前 {state?.schedule.leadMinutes ?? 15} 分钟，读取期货、利率、信用、汇率、加密、金属、原油与波动率的隔夜数据，按盘前观察清单计算指标与情景，再由 LLM 写成当天的大盘分析。盘前无成交的品种使用最新数据并标为“前一时段”。这是当天的市场背景，不是交易指令。</p>
    {state && !state.provider.configured && <p className="inline-error">LLM 尚未配置：仍会保存数据快照与程序判读，配置后可重新生成文字分析。</p>}
    {error && <p className="inline-error" role="alert">{error}</p>}
    {state && state.runs.length > 0 && <div className="premarket-history" aria-label="历史分析">{state.runs.slice(0, 12).map(r => <button key={r.id} aria-pressed={run?.id === r.id} onClick={() => void open(r.id)}>
      <strong>{r.marketDate}</strong><span>{r.trigger === "auto" ? "自动" : "手动"} · {nyStamp(r.createdAt)} ET</span><small>{r.status === "running" ? "进行中" : r.status === "failed" ? "未完成" : r.stance ? STANCES[r.stance] : ""}</small></button>)}</div>}
    {!run ? state && <p className="empty-state">还没有盘前分析。可点击“立即生成”，或等待下一个交易日开盘前自动生成。</p> : <RunView run={run} />}
  </section>;
}

function RunView({ run }: { run: PremarketRun }) {
  const out = run.output, snap = run.snapshot;
  return <>
    <div className="premarket-meta"><span>{run.marketDate} · {run.trigger === "auto" ? "自动" : "手动"}生成</span><span>数据时点 {snap ? `${nyStamp(snap.asOf)} ET（北京 ${stamp(snap.asOf)}）` : "—"}</span>{run.model && <span>模型 {run.model}</span>}{run.usage?.inputTokens != null && <span>输入 {run.usage.inputTokens} / 输出 {run.usage.outputTokens ?? "?"} tokens</span>}</div>
    {run.status === "running" && <p className="empty-state">正在读取数据并推理，通常需要 1–3 分钟…</p>}
    {run.status === "failed" && <p className="inline-error">{run.error}</p>}
    {out && <div className="premarket-summary">
      <div><span className={`premarket-stance stance-${out.stance}`}>{STANCES[out.stance]}</span><h4>{out.headline}</h4>
        <p><b>主驱动：</b>{PREMARKET_DRIVERS[out.primaryDriver]} — {out.driverExplanation}</p>
        <p><b>开盘倾向：</b>{BIAS[out.openingBias.direction]}（把握{CONVICTION[out.openingBias.conviction]}） — {out.openingBias.reason}</p>
        <p><b>与日报：</b>{out.dailyReportAlignment}</p>
        <p><b>与持仓：</b>{out.portfolio.relevance}</p></div>
      <div><h5>开盘后首先验证</h5><ol>{out.openingChecks.map((c, i) => <li key={i}>{c}</li>)}</ol>
        <h5>什么会推翻判断</h5><ul>{out.invalidation.map((c, i) => <li key={i}>{c}</li>)}</ul></div>
    </div>}
    {out && <div className="premarket-grid">
      <div><h5>逐项清单</h5><table className="premarket-table"><tbody>{out.checklist.map(c => <tr key={c.key}><th>{PREMARKET_CHECK_KEYS[c.key]}</th><td><span className={`premarket-signal signal-${c.signal}`}>{SIGNAL[c.signal]}</span></td><td>{c.reading}</td></tr>)}</tbody></table></div>
      <div><h5>支持证据</h5><ul>{out.supporting.map((s, i) => <li key={i}>{s.text}</li>)}</ul>
        {out.divergences.length > 0 && <><h5>背离与解释</h5><ul>{out.divergences.map((d, i) => <li key={i}><b>{d.text}</b> {d.explanation}</li>)}</ul></>}
        <h5>情景判断</h5><ul>{out.scenarios.map(s => <li key={s.id}><b>{snap?.scenarios.find(x => x.id === s.id)?.label ?? s.id}</b>（可能性{LIKELIHOOD[s.likelihood]}）：{s.reason}</li>)}</ul>
        <h5>局限</h5><ul className="premarket-muted">{out.limitations.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
    </div>}
    {snap && <SnapshotView snap={snap} />}
  </>;
}

function SnapshotView({ snap }: { snap: PremarketSnapshot }) {
  const groups = Object.entries(GROUPS).map(([g, label]) => [label, snap.metrics.filter(m => m.group === g)] as const).filter(([, rows]) => rows.length);
  return <div className="premarket-snapshot">
    <div className="premarket-grid">
      <div><h5>程序情景核对</h5>{snap.scenarios.map(s => <details key={s.id}><summary><b>{s.label}</b> {s.met}/{s.available} 满足{s.coverage < 1 ? `（数据覆盖 ${Math.round(s.coverage * 100)}%）` : ""}</summary>
        <ul>{s.conditions.map((c, i) => <li key={i} className={`cond-${c.state}`}>{c.state === "met" ? "✓" : c.state === "unmet" ? "✗" : "？"} {c.text}{c.stale ? "（含前一时段数据）" : ""}</li>)}</ul><small>排查：{s.verify}</small></details>)}</div>
      <div><h5>合成风险偏好 <span className={tone(snap.composite.score)}>{signed(snap.composite.score)}</span> · {snap.composite.label}</h5>
        <p className="premarket-muted">等权平均各分量 z（截断 ±3，VIX、DXY 反向），只作参考。曲线形态：{snap.curve.label}。</p>
        <h5>比值</h5><ul>{snap.ratios.map(r => <li key={r.key}><b>{r.label}</b> {r.key === "vix-vix3m" ? r.note : <>{signed(r.change, "%")} · z <span className={tone(r.z)}>{signed(r.z)}</span>{r.note && <small> {r.note}</small>}</>}<br /><small>{r.meaning}</small></li>)}</ul>
        {snap.divergences.length > 0 && <><h5>程序发现的背离</h5><ul>{snap.divergences.map(d => <li key={d.id}>{d.text}</li>)}</ul></>}</div>
    </div>
    <h5>跨资产快照</h5>
    <div className="table-scroll"><table className="premarket-table premarket-metrics">
      <thead><tr><th>品种</th><th>最新</th><th>变化</th><th>z</th><th>跳空/ATR</th><th>近 1 小时</th><th>隔夜位置</th><th>相对量</th><th>MA20</th><th>报价时间 (ET)</th></tr></thead>
      {groups.map(([label, rows]) => <tbody key={label}><tr className="premarket-group"><th colSpan={10}>{label}</th></tr>{rows.map(m => <MetricRow key={m.key} m={m} />)}</tbody>)}
    </table></div>
    <ul className="premarket-muted">{snap.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
  </div>;
}

function MetricRow({ m }: { m: PremarketMetric }) {
  const yieldNote = m.yieldDirection === undefined ? "" : m.yieldDirection > 0 ? " · 收益率↑" : m.yieldDirection < 0 ? " · 收益率↓" : "";
  return <tr className={m.current ? "" : "premarket-stale"} title={[m.note, ...m.warnings].join("\n")}>
    <th>{m.label}{!m.current && m.last !== null && <small> 前一时段</small>}</th>
    <td>{fmt(m.last, 4)}</td>
    <td className={tone(m.z)}>{signed(m.change, m.changeUnit)}{yieldNote}</td>
    <td className={tone(m.z)}>{signed(m.z)}{m.band ? <small> {BAND[m.band]}</small> : null}</td>
    <td>{m.gapAtr === null ? "—" : <>{signed(m.gapAtr)} <small>{m.gapBand ? GAP[m.gapBand] : ""}</small></>}</td>
    <td>{signed(m.speed1h, m.changeUnit)}</td>
    <td>{m.rangePosition === null ? "—" : `${Math.round(m.rangePosition * 100)}%`}</td>
    <td>{m.rvol === null ? "—" : <span className={m.rvol >= 1.5 ? "premarket-heavy" : m.rvol <= 0.7 ? "premarket-light" : ""}>{fmt(m.rvol)}×</span>}</td>
    <td>{m.ma20 === null || m.last === null ? "—" : m.last >= m.ma20 ? "上方" : "下方"}</td>
    <td>{nyStamp(m.lastAt)}</td>
  </tr>;
}
