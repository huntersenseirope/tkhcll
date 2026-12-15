# 更新日志 / Changelog

版本号取自 `apps/server/package.json`；日期为 UTC。公开记录只保留功能与口径变化，不含任何账户数据。
Versions follow `apps/server/package.json`; dates are UTC. Entries describe features and rules only, never account data.

## 0.3.0 — 2026-10-23

### 盘前大盘分析 / Pre-market market analysis（新模块 / new module）
- **研究 → 盘前分析**：每个交易日常规开盘前 15 分钟（Tradier 交易日历，提前收盘与休市照日历）自动运行一次，页面也可随时“立即生成”。读取 31 个跨资产品种：股指期货（ES/NQ/RTY/YM）、2/10/30 年美债期货与收益率、HYG/IEF 信用、美元指数与主要汇率（USD/JPY、AUD/JPY、USD/CAD）、BTC、金银铜、原油与航空、VIX/VIX3M，以及 SPY/QQQ/IWM/RSP/SOXX/SMH/EWY 等 ETF 的盘前分时。
- **程序指标**：相对前收变化按 20 日日波动标准化（z）、跳空相对 14 日 ATR 分级、与过去 10 个时段同一时刻比较的相对成交量（RVOL）、隔夜区间位置、近 1 小时速度；铜金比、HYG/IEF、RSP/SPY、IWM/SPY、VIX/VIX3M 比值；六个盘前情景逐条核对（满足 / 不满足 / 缺数据与覆盖率）、背离清单、收益率曲线形态（牛陡 / 熊陡 / 牛平 / 熊平 / 平移）与等权风险偏好合成分。
- **LLM 推理**：复用日报 LLM，结合快照、最新一篇正式日报（附距今天数）、当前持仓与近 18 小时新闻标题，输出当天立场、主驱动、开盘倾向、逐项清单、情景可能性、背离解释、推翻条件与开盘后验证项；每条结论必须引用快照数据，引用或结构不合格自动重试一次。只做环境判断，不给日内或 0DTE 交易建议。
- **盘前无成交**的品种使用最近一个交易时段的数据，页面标“前一时段”，模型须说明不是隔夜变化。新表 `premarket_runs`；新接口 `GET /api/research/premarket[/snapshot|/runs/:id]`、`POST /api/research/premarket/runs`；新环境变量 `PREMARKET_AUTO`、`PREMARKET_LEAD_MINUTES`。见 [docs/PREMARKET.md](docs/PREMARKET.md)。
- New Research → Pre-market tab: 15 minutes before each regular open (Tradier calendar) the server snapshots 31 cross-asset instruments (index futures, Treasury futures and yields, credit, dollar and FX, BTC, metals, oil, VIX term structure and pre-market ETF tape), computes volatility-scaled moves, ATR gap bands, time-of-day relative volume, overnight range position, intermarket ratios, six scenario checklists, divergences, curve shape and a risk composite, then asks the daily-report LLM for a cited market read (stance, driver, opening bias, invalidation, post-open checks). Instruments without pre-market trades use the latest session and are labelled as such. No intraday or 0DTE trade advice. `PREMARKET_AUTO` / `PREMARKET_LEAD_MINUTES` control the schedule.

### 行情采集 / Market data collection
- **只在美股常规时段附近采集**：报价与 K 线默认只在开盘前 30 分钟至收盘后第一个时段内采集（Tradier 日历），按统一时钟槽对齐，最小间隔 600 秒；`COLLECTION_SESSION_ONLY`、`COLLECTION_LEAD_MINUTES`、`COLLECTION_CADENCE_SECONDS` 可调（0 = 保留各绑定自己的节奏）。
- Quotes and candles are collected only around the US regular session by default (from 30 minutes before the open to the first slot after the close, aligned wall-clock slots, 600 s floor), configurable through `COLLECTION_*`.

### 持仓与估值 / Positions and valuation
- **持仓实时估值**：持仓页与券商账户明细的市值、未实现盈亏和今日变动改按 Tradier 最新报价计算（默认最近成交价，可切换买卖中间价），不再停留在结单日价格；Tradier 接口不提供的市值 / 盈亏由成本与报价推算。合约规模取券商持仓或 Tradier 合约信息，不假设 100；缺规模、成本或报价的行不估值并说明原因，没有 Tradier 报价时退回券商报告价并标注。
- **持仓明细交互**：按标的分组（跨券商同标的合并、分组小计）、可排序表头、期权可读标签与到期天数、方向徽标与盈亏着色、券商报告原值列、口径说明折叠；窄屏改为卡片布局。`GET /api/brokers?trades=0` 只返回持仓与余额。
- **账户表现**：尚无成交历史的持仓按券商成本与最新成交价计入未实现盈亏并保留待核对提示，不再按 0 计。
- Live position valuation: market value, unrealized P&L and day change on the positions page and per-account broker view are recomputed from the latest Tradier quote (last trade by default, bid/ask mid optional) instead of the statement-date price; contract size comes from the broker position or the Tradier contract and is never assumed to be 100; rows missing a size, cost or quote stay unvalued with a reason. Grouping by underlying with subtotals, sortable headers, readable option labels, direction badges, P&L colouring, a broker-report column and a card layout on narrow screens; `GET /api/brokers?trades=0` omits trade history. Positions without fills yet are valued from broker cost and the latest mark while flagged as pending.

### 交易复盘与核算 / Trading review and accounting
- **期权被指派、行权与到期**：Tradier 同步读取活动历史中的期权事件，把期权记为零现金了结；指派或行权交割的正股按“行权价 ∓ 权利金”计结算成本，成交本身的价格与现金不变。交割正股并入原期权策略档案（新簇证据 `event`），账户已实现盈亏、档案与各腿净盈亏使用同一结算口径。
- **同日往返的已实现盈亏**：只有日期的成交在同一天内没有先后，平仓标记不再因券商返回顺序排在最前而让整组被判“开仓记录不完整”；只有最早一天全是平仓时才不结算。
- Option assignment, exercise and expiration: the Tradier sync reads option events from the activity history, closes the contracts at zero cash and settles delivered shares at strike ∓ premium without altering recorded trades; delivered shares join the option strategy's case (new `event` cluster evidence). Date-only same-day round trips are settled regardless of the order the broker lists them in.

## 0.2.0 — 2026-09-26

### 交易复盘 / Trading review
- **多腿识别第 3 步**：各腿乘数全部未知但属于同一标准 OCC 根代码时视为等规模（Tradier 当日了结的期权没有乘数）；新增“券商开平标记”同日识别（已平仓批次 / 当日订单 / 持仓推断 / 结单动作），标签后缀“按同日开仓识别（券商开平标记）”；策略簇新增 `structure` 证据档（order ＞ instant ＞ structure ＞ day），同日对齐且全部成交带标记、结构可识别时自动合并，同日多轮往返保留在一个档案；`day` 级建议附形态提示。
- **多腿识别第 4 步 / 复盘 SOP**：新增 9 条 SOP（`merge-sop-v1`）；用户确认的分组内按日期顺序判出的开仓视为已确认；同日无标记的两腿价差按 SOP-4“借方价差默认”判定开平并明确标注为推断，券商标记到达即覆盖。
- **模型合并建议**：复用日报 LLM，对仍未解决的同日簇与结构未识别的多腿档案按 SOP 给出分组、开平角色与轮数建议；程序重算净现金、数量平衡、结构与可执行性，不采信模型数字；券商同步后待判断分组变化时自动分析（30 分钟节流，`REVIEW_MERGE_ADVICE_AUTO=0` 关闭）；复盘页面板可重新分析并一键按建议合并。接口 `GET/POST /api/trading-review/advice[/run|/runs/:id]`。
- **交易经验模块**：新标签页“交易经验”，分期权 / 股票 / 对冲设置三类；标题、内容、适用场景、下次动作、标签、关联档案、有效/停用；修改保留历史并以 `expectedRevision` 防止覆盖；档案详情可一键记录该笔交易的经验。接口 `GET/POST /api/trading-review/lessons[/:id]`。
- Multi-leg recognition step 3 (uniform unknown contract size on one standard OCC root; same-day recognition from broker open/close flags; new `structure` cluster evidence with automatic merge; shape hints on day-level suggestions), step 4 (9-rule merge SOP; date-ordered openings count as confirmed inside user groupings; SOP-4 debit-spread default for same-day unflagged verticals, clearly labelled and overridden by broker flags), LLM merge advice re-checked by code and executable from the page, and a categorized trading-lessons module (options / stocks / hedging) with edit history.

### 盈亏与图表 / P&L and charts
- 盈亏日 K 覆盖全部已保存样本，显示历史总变化；核算范围变化只在蜡烛上标注 `basisChanged` 并在页面列出日期（旧“只取最后一段相同范围”口径保留为 `scope: "latest-basis"`）。
- Daily P&L candles now chart the whole saved history; accounting-scope changes are flagged instead of truncating the series.

### LLM / 设置 / Settings
- `DAILY_LLM_MAX_OUTPUT_TOKENS=0`（新默认）表示不发送 `max_tokens`，由服务商默认值决定；可填 1000–400000；截断错误携带输出片段以便诊断。推理模型的思考过程计入输出 token。
- `REVIEW_MERGE_ADVICE_AUTO` 控制券商同步后是否自动请求合并建议。
- `DAILY_LLM_MAX_OUTPUT_TOKENS=0` (new default) omits `max_tokens`; explicit budgets accept 1000–400000; truncated replies keep a sample for diagnosis. `REVIEW_MERGE_ADVICE_AUTO` toggles automatic merge advice after broker syncs.

### 运维 / Operations
- 记录并修复了 2026-09-24 至 09-26 的出口代理事故排查口径（券商同时报“读取失败”时先分层核对代理、凭证与直连）；文档补充出口代理变量说明。
- Documented the egress-proxy troubleshooting order for simultaneous broker sync failures.
- Docker 镜像改名为 `ghcr.io/<owner>/invest-monitor/api` 与 `ghcr.io/<owner>/invest-monitor/web`（`docker-compose.ghcr.yml` 默认值同步）：GHCR 对已删除包保留 30 天名称，旧的 `invest-monitor-api/-web` 名称无法由本仓库的 `GITHUB_TOKEN` 推送；docker-publish 工作流支持手动指定标签重建。两份 compose 的 `DAILY_LLM_MAX_OUTPUT_TOKENS` 默认值改为 0。
- Docker images are now published as `ghcr.io/<owner>/invest-monitor/api` and `.../web` (compose defaults updated); the docker-publish workflow can be dispatched for an existing tag.

## 0.1.0 — 2026-09-23

- 首个公开版本：多券商只读同步（Tradier、IBKR Flex、Schwab OAuth、Alpaca）、加密账号设置、交易复盘与自动配对、市场日报与日报推理、风险敞口分析、盈亏日 K、Docker Compose 与便携包发布。
- Initial public release: read-only multi-broker sync (Tradier, IBKR Flex, Schwab OAuth, Alpaca), encrypted account settings, trade review with automatic pairing, macro daily reports with LLM inference, risk-exposure analysis, daily P&L candles, Docker Compose and portable bundles.


---

[📡 free trading signals — daily picks](https://194-242-56-10.sslip.io/m/gh)
