# Task T-006: 剧情分卷大总结（L1/L2 森林）与事件流水优化（v6.12.0）

> 完整归档方案见：`_docs/方案-v6.12.0-剧情分卷大总结与事件流水优化.md`（与本任务单同步；用户已拍板 **1.A 可选二级合卷 L2** + **2 默认 30 轮 / 20 条兜底 / 留尾 3 条可调** + **3 自动大总结默认关**）。

## 1. Goal（目标）
在 `dev` 分支落地 **v6.12.0**，彻底解决大总结「滚雪球重复压缩失真」「400 字硬截断」「压缩断崖」与事件流水「超过 8 条蒸发记忆黑洞」问题：
1. **不可变分卷归档（L0 → L1）**：废除「旧总结 + 新事件」混压与 `.slice(-2)` 丢弃；每次仅将未归卷连续事件压缩为独立 L1 分卷并永久保存，自动封卷默认留尾最新 3 条事件不压。
2. **可选二级合卷（L1 → L2）**：默认开启 `autoL2`——未归属 L2 的完好根 L1 攒满 `4 + 2 = 6` 卷时，自动把最旧 4 卷合为 1 条 L2 总览，**原 L1 完整保留可展开**；支持关闭自动 L2 及手动勾选连续分卷合并。
3. **森林选择 + 无痛局部降级**：借鉴柏宝书 `selectViewNodes`，删楼/删事件仅让受损分卷降级为其存活子事件，其余完好分卷与旁支 L1 不受影响；支持单卷编辑 / 单卷重生成 / 删卷不删事件。
4. **事件流水升级 + 保真压缩 Prompt + 旧档兼容**：放宽事件上限并消除 8 条截断黑洞；L1/L2 分层保真提示词并与设定库静态内容分工去重；老聊天旧版总结平滑兼容为第 1 卷。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **严禁修改的文件（Out of Scope）**：
  - `books/frag/*.md`、`books/sub/*.md`、`books/skeleton.json`、`books/entries.json`
  - `桌面编辑器.html`、`index.js`、`style.css`
  - `script/src/01-schema.js`、`02-store.js`、`08-maint.js`、`10b-assist.js`、`12-we-engine.js`
  - **严禁触碰 `main` 分支**；严禁 `git push --force`。
- **关键契约（务必逐条遵守）**：
  1. `sjda_story` 槽键名不变；取消 `summaries.slice(-2)` 丢弃，旧版无 `level/childIds` 的总结条目自动向上兼容为 `level: 1`（无 `eventIds` 时标 `legacy: true` 视作完好原子卷）。
  2. `autoSum` 严格默认 `false`；`sumCfg` 默认 `{ rounds: 30, events: 20, keepRecent: 3, autoL2: true, l2Batch: 4, l2KeepRecent: 2 }`。
  3. **自动 L1 触发严格公式**：`unsum = storyUnsummarizedEvents(st)`，`sealable = cfg.keepRecent > 0 ? unsum.slice(0, Math.max(0, unsum.length - cfg.keepRecent)) : unsum`。当 `st.autoSum && sealable.length >= 1` 时：
     - 轮数到达：`deltaRounds = aiN - Math.min(st.autoSumAt, aiN) >= cfg.rounds` → 封存 `sealable`；
     - 或条数兜底：`cfg.events > 0 && unsum.length >= cfg.events + cfg.keepRecent` → 封存最旧 `cfg.events` 条；
     - 同一 `aiN` 仅触发一次（`st.autoSumAt === aiN` 幂等防重）；手动/自动封卷均更新 `st.autoSumAt = aiN`；`storyPruneDeadEvents()` 中若 `aiN < st.autoSumAt` 则钳制回 `aiN`。
  4. **DOM 稳定锚点**：`[data-sjda-story] > .sjda-pfcard` 必须严格保持 **4 个直接子元素**（`next` / `scene` / `sum` / `ev`）；保留 `data-sjda-sumcard`、`data-sjda-sumview`、`data-sjda-summeta`、`data-sjda-sumstale`（含「已删除的楼层 / 事件」文案）、`data-sjda-sumempty`、`data-sjda-sumadd`、`data-sjda-sumgen`、`data-sjda-sumregen`、`data-sjda-sumedit`、`data-sjda-sumedit-ta`、`data-sjda-sumeditok`、`data-sjda-sumclear`、`data-sjda-sumunsum`、`data-sjda-sumauto`、`data-sjda-sumdone`。其中 `summaryEditSheet(id)` 在 `id` 为空或 `'1'` 时默认编辑最新根总结。
  5. `script/src/09-panel.css`：**严禁反引号（`` ` ``）或反斜杠（`\`）**，所有 `{}` 与 `@media` 严格闭合；全仓纯 LF。

## 3. Ordered Steps（执行步骤）

1. **版本递增（`script/src/00-header.js`）**
   - 将 `VERSION` 升至 `'6.12.0'`。

2. **分卷数据模型、森林选择与局部降级（`script/src/04-story-inject.js`）**
   - 更新常量：`STORY_EVENT_TEXT_MAX = 140`、`STORY_EVENT_TEXT_CLIP = 100`、`STORY_EVENT_MAX_INJECT = 24`、`STORY_EVENT_INJECT_CHARS = 1600`、`STORY_SUM_L1_SOFT = 350`、`STORY_SUM_L1_HARD = 500`、`STORY_SUM_L2_SOFT = 550`、`STORY_SUM_L2_HARD = 750`、`STORY_SUM_CFG_DEF`。
   - 新增 `storySmartClip(txt, maxLen)`（优先按 `。！？；\n` 句末截断）、`storySumCfgNorm(o)`，升级 `storySumNorm(s)` 与 `storySlot`（支持 `level / seq / childIds / eventIds / timeStart / timeEnd / legacy` 与 `sumCfg`，移除 `.slice(-2)`，老数据无缝归一）。
   - 实现森林派生与选择算法：
     - `storyCoveredEventIds(st)`、`storyUnsummarizedEvents(st)`（基于全部 L1 的 `childIds`，不再只看最后一版）；
     - `storyIsSumIntact(st, node)`、`storyBrokenSummaryIds(st)`、`storySummaryStale(st)`；
     - `storySelectChronicle(st)`（最小拆解：完好 L2 → 整体注入；受损 L2 → 拆回完好子 L1 + 受损子 L1 降级为存活 L0；完好根 L1 → 整体注入；受损根 L1 → 降级为存活 L0；再合并未归卷 L0 并应用 24 条 / 1600 字安全预算）。
   - 更新 `storyChronicleInject(st)` 按 `[前情总览N · 范围]` / `[第N卷 · 范围]` + `最近事件：` 渲染；更新 `storyEventLine(e, idx)` 使用 `storySmartClip`。
   - 在 `storyPruneDeadEvents()` 中钳制 `st.autoSumAt`（删楼导致 `aiN < st.autoSumAt` 时回落），并在删楼/会话切换重置 `UI` 临时勾选状态（如 `UI.sumSel = []`）。

3. **L1/L2 生成、单卷重生成、合卷、编辑与剧情卷宗 UI（`script/src/07-ui-pages.js`）**
   - 拆分两套保真提示词：`mgrSummaryL1SystemPrompt` / `mgrSummaryL1UserPrompt`（仅压本卷事件 + 1 行上一卷衔接锚点 + 与设定库去重 + 命题/时间保真）与 `mgrSummaryL2SystemPrompt` / `mgrSummaryL2UserPrompt`（仅压连续 L1，聚焦阶段变化与持续后果）。
   - 升级 `storyGenSummary(opts)`：
     - 支持常规封卷（手动默认全压未归卷，支持 `opts.keepRecent`）、自动封卷（`auto: true`，使用 `sealable` 留尾）、单卷重生成（`regen: true, targetId` 原地更新该卷）。
     - 封卷后写入 `seq / childIds / eventIds / fromFloor / toFloor / timeStart / timeEnd` 并更新 `st.autoSumAt = curAiCount()`。
   - 新增 `storyMergeL2(opts)` 与 `storyMaybeAutoMergeL2()`（满 `l2Batch + l2KeepRecent` 完好根 L1 时自动合并最旧 `l2Batch` 卷为 L2，保留原 L1）。
   - 升级 `storyMaybeAutoSummary()` 实现 30 轮增量 / 20 条兜底 / 留尾 3 条，并在自动 L1 成功后串联调用 `storyMaybeAutoMergeL2()`。
   - 新增 `summaryDelete(id)`（仅删该总结节点，保留底层事件/子 L1），升级 `summaryEditSheet(id)` / `summaryEditOk(id)`（支持指定卷，`id` 为空/`'1'` 默认最新根卷），升级 `summaryClear()`（重置 `autoSumAt = 0`）。
   - 升级 `storySummaryCardHtml()` 为「剧情卷宗」：展示根卷列表（最新 2 卷默认展开，更早卷与 L2 原 L1 折叠可查）、受损卷黄条警告与单卷重生成、手动勾选连续 L1 合并为 L2、未归卷计数与距上次封卷轮数、自动开关（默认关）+ 折叠参数区（`rounds / events / keepRecent / autoL2 / l2Batch / l2KeepRecent`）。
   - 更新 `injPageHtml()` 中 `storyBlock` 头部 meta 细化展示命中总览数 / 分卷数 / 事件数与字数。

4. **事件流水 UI、副 API 提示词、事件委托与样式（`05-ui-core.js`、`10-subapi.js`、`11-sheets-export.js`、`13-templates-boot.js`、`09-panel.css`）**
   - **`script/src/05-ui-core.js`**：`UI` 新增 `sumSel: []`；`storyEventsCardHtml()` 改用 `storyUnsummarizedEvents(st)` 区分未归卷与已归卷，未归卷中最新 `keepRecent` 条（开启 `autoSum` 且 `keepRecent > 0` 时）标 `留尾`，已归卷区标注所属卷号（如 `第1卷`）；更新 `openEventSheet()` 字数提示为 ≤80 字（上限 140）。
   - **`script/src/10-subapi.js`**：增强 `@ 事件` 提示词（时间锚点、不把猜测写事实）；管理员上下文在 `【最近事件】` 前追加 1 行 `【上一卷衔接】`（最新完好总结的卷号/时间与末段预览），最近事件参考窗口扩至 12 条。
   - **`script/src/11-sheets-export.js`**：注册新增事件委托（`data-sjda-sumdel`、`data-sjda-summerge`、`data-sjda-sumsel`、`data-sjda-sumcfg` 表单变更、`data-sjda-sumauto` 提示文案同步新默认值、`data-sjda-sumedit`/`data-sjda-sumregen` 透传卷 id）；面板开合时重置 `UI.sumSel = []`。
   - **`script/src/13-templates-boot.js`**：保留 `hostWin().__sjdaStorySum = (opts) => storyGenSummary(opts || {})`，补充暴露 `hostWin().__sjdaStoryMergeL2 = (opts) => storyMergeL2(opts || {})` 便于自动化测试直接验证合卷。
   - **`script/src/09-panel.css`**：新增卷宗卡片、L2 徽标、受损警示、子卷折叠、参数配置格样式（严禁反引号与反斜杠）。

5. **构建、适配既有测试并新增分卷专项回归**
   - 运行 `node ext/build-ext.mjs` 同步生成产物与 `manifest.json`（`6.12.0`）。
   - 更新 `_test/test-v2.mjs`（24F/G 与 v6.8.0 G）与 `_test/test-ui-v2.mjs`（5u 与 P0 sumedit）以契合不可变分卷与新默认阈值（同时保留对核心交互和 P0 编辑弹窗防冲突的覆盖）。
   - 新增 `_test/test-story-volumes.mjs`，完整验证：不可变分卷不混压、无 `.slice(-2)` 丢卷、留尾 3 条防断崖、消除 8 条黑洞（18 条未归卷全注入）、自动与手动 L2 合卷且保留原 L1、删楼局部降级（L1 降级 + L2 拆解）、单卷重生成/编辑/删卷、旧版存档兼容、30 轮增量防重触发、`events=0` 纯轮数模式、句末智能截断。
   - 跑通全量验证命令，确认无残留临时文件。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 全部产物与源码一致，`manifest.json` = `6.12.0`，退出码 0。
- `node books/build.mjs --check` — 世界书产物一致，退出码 0。
- `node _test/test-drift.mjs` — 0 失败（纯 LF、CSS 括号与 `@media` 闭合、无反引号/反斜杠）。
- `node _test/test-story-volumes.mjs` — 新增分卷大总结专项测试全部通过，0 失败 0 SKIP。
- `for f in _test/test-*.mjs; do node "$f" || exit 1; done` — 全仓全部测试（含新增）**0 失败 0 SKIP**。

## 5. Acceptance Criteria（验收标准）
- [ ] 大总结彻底改为不可变分卷（L1）保存，不再把旧大总结与新事件混压，不再 `.slice(-2)` 丢弃历史卷。
- [ ] 支持自动 L2 合卷（默认满 4+2 卷触发、保留原 L1 可查看、可开关）与手动勾选连续分卷合并，支持删卷不删事件/子卷。
- [ ] 自动触发默认关闭；开启后默认按「距上次封卷满 30 轮 AI 回复 / 未归卷满 20 条兜底 / 留尾 3 条不压」执行，参数面板可调，`events=0` 可关闭条数兜底。
- [ ] 彻底消除事件流水 8 条截断黑洞；删楼后仅受损分卷在注入时自动降级为存活子事件，其余完好卷不受影响，且支持单卷重生成。
- [ ] 老聊天旧版 `sjda_story` 存档零报错平滑兼容；严禁修改文件 `git diff` 为零；构建校验、漂移测试与全量测试全部通过。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 需要修改禁止清单内的文件或引入第三方依赖；
- 发现既有测试中存在与新契约无法直接对齐的隐性依赖且需要架构裁决。
