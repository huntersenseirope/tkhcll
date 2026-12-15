# 盘前大盘分析

研究 → **盘前分析**（`#/research/premarket`）。每个交易日开盘前，用跨资产盘前数据（股指期货、利率、信用、汇率、商品、加密、波动率）按固定方法计算指标，再由日报 LLM 写出当天的大盘分析。只给开盘前的环境判断，不给日内或 0DTE 交易建议。

## 流程

1. **时点**：每个交易日常规开盘前 `PREMARKET_LEAD_MINUTES`（默认 15）分钟自动运行一次（Tradier 日历，提前收盘/休市照日历；无日历按工作日 09:30 ET）。窗口为 runAt 至开盘；重启后若已有当天自动记录不重复。`PREMARKET_AUTO=0` 关闭自动，页面“立即生成”可随时手动。
2. **快照**（`packages/domain/src/premarket.ts`，31 个品种）：期货/指数/汇率/BTC 用 Yahoo 15 分钟（含盘前盘后，1 个月）+ 日线（6 个月）；美股 ETF（SPY/QQQ/IWM/RSP/EWY/SOXX/SMH/HYG/IEF/JETS）用 Tradier 5 分钟分时（`session_filter=all`，21 天）+ 日线。并发 4，出口与研究行情相同（`DOCKER_EGRESS_PROXY_URL`）。快照 60 秒缓存。
3. **指标**：相对前收变化（收益率用 bp）、z = 变化 ÷ 20 日日波动、跳空 ÷ 14 日 ATR 分级、近 1 小时速度、隔夜区间位置、同时段 RVOL（10 个时段，少于 5 个不判）、MA20/50、5 日变化。国债期货 ZT/ZN/ZB 作为盘前收益率代理（价格涨 = 收益率跌）。
4. **盘前无成交**：使用最新数据（最近交易时段的值与变化），`current=false`，页面标“前一时段”，情景条件带 `stale`；LLM 必须写明不是隔夜变化。KOSPI 允许 18 小时（当日已收盘）。
5. **程序判读**：比值（铜金比、HYG/IEF、RSP/SPY、IWM/SPY、VIX/VIX3M）、六个情景条件核对（满足/不满足/缺数据 + 覆盖率）、背离清单、曲线形态、等权风险偏好合成分（仅参考）。
6. **LLM**（复用日报 LLM，`apps/server/src/premarket.ts`）：输入快照 + 最新一篇正式日报（附 `ageDays`）+ 当前持仓 + 近 18 小时新闻标题；输出立场、主驱动、开盘倾向、逐项清单、情景可能性、背离解释、推翻条件、开盘后验证 3–5 项、与持仓/日报的关系、局限。引用必须是输入 citation，情景 id 必须存在；结构或引用不合格自动重试一次。不给日内/0DTE 交易建议。
7. **存储**：`premarket_runs`（每次运行一行，含快照与输出），重启时把进行中的记录标为失败。

## 接口

- `GET /api/research/premarket`：历史列表、最新完整记录、下次运行时间、LLM 状态
- `GET /api/research/premarket/snapshot[?refresh=1]`：只取快照（不调用 LLM）
- `POST /api/research/premarket/runs`：手动生成（202，后台执行）
- `GET /api/research/premarket/runs/:id`

## 限制

- 没有经济日历；新闻只有标题，不作为已核实事实。
- Yahoo 为公开接口，可能限流或改格式；失败的品种标缺数据，不替代。
- VIX3M、10/30 年收益率指数盘前不更新（前一时段）。
- 情景/阈值是经验规则，不是回测结论；跳空只分级不给回补概率。

## 验证

- `tests/workspace/premarket.test.ts`（窗口起点、RVOL、z/ATR、前一时段标记、情景、日程、输出校验）
- 一次完整运行约输入 17k / 输出 7k tokens，用时 1–2 分钟（deepseek-flash）。
