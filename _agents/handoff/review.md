# Review: T-006 (Round 1)

- **Verdict**: CHANGES_REQUESTED

## Checked Criteria
- [x] 版本号同步 `6.12.0`，`ext/build-ext.mjs --check`、`books/build.mjs --check`、`test-drift.mjs`（57/0）与 `test-v2.mjs`（579/0）通过。
- [x] 禁改文件清单（`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01/02/08/10b/12`）零改动；`09-panel.css` 零反引号/反斜杠；全仓纯 LF；未触碰 `main`。
- [x] 不可变 L1 分卷保存（取消 `.slice(-2)`）、消除 8 条事件截断黑洞、留尾 3 条防断崖、L1/L2 分层保真与设定库去重 Prompt、旧档兼容与剧情卷宗 UI 主体落地。
- [ ] **未通过**：L2 完好性校验遗漏子卷重生成/过时事件检查、受损 L2 内部无子卷重生成入口且直接重生成 L2 会复用受损旧散文、自动封卷失败前提前覆盖 `autoSumAt` 导致跳过 30 轮、`storySortSums` 比较器非传递性风险与重复编辑按钮（见下方 5 项修复要求）。

## Issues & Required Fixes

1. **`script/src/04-story-inject.js:513-519`**（P1 · 过时 L2 静默复活，注入已删楼层旧内容）
   - 问题：`storyIsSumIntact` 对 `level === 2` 仅递归检查子 L1 是否完好，未校验 `l2.eventIds` 是否仍全部存活/与子 L1 一致，也未校验子 L1 是否在 L2 之后被重生成或手改（`child.at > node.at`）。当 `l2` 下的 `v1` 因删楼受损后用户重生成 `v1`，`l2` 的旧散文仍含已删剧情、却立刻恢复 `intact=true` 并盖掉刚修好的 `v1`（原 `_test/test-story-volumes.mjs:229-230` 甚至断言注入了旧的 `受损L2总览散文`）。
   - 修复要求：
     - `storyIsSumIntact` 的 `level === 2` 分支补充守卫：① 若 `node.eventIds` 非空，须全部存在于 `idx.evById` 且与全部子 L1 的事件集合一致（防事件删减/变动后 L2 残留旧剧情）；② 任一子 L1 若 `Number(child.at) > 0 && Number(node.at) > 0 && Number(child.at) > Number(node.at)` 则判该 L2 过时（`false`），注入自动降级为已更新的完好子 L1，直到用户重生成或删除该 L2。
     - 同步修正 `_test/test-story-volumes.mjs:224-232`：重生成 `v1` 后，`l2` 应继续降级、注入「重生成修复后的卷1散文 + 完好卷2 + 完好卷3」（不注入旧 `受损L2总览散文`）；再对 `l2` 执行 `regen` 后，`l2` 恢复完好并注入新生成的 L2 正文。

2. **`script/src/07-ui-pages.js:70-80` & `script/src/07-ui-pages.js:322-335`**（P1 · L2 含受损子卷时 UI 无修复入口且重生成 L2 会混入受损旧散文并死锁）
   - 问题：L2 的 `<details class="sjda-volsub">` 仅只读展示原 L1，没有子卷「重生成」按钮；而直接点 L2 的「重生成」会把受损子 L1 的旧散文直接喂给模型，且重生成后因受损子 L1 未修，L2 依然处于受损态。
   - 修复要求：
     - 在 `storyVolCardHtml`（L70–80）的 `.sjda-volsub-item` 中检测子 L1 完好性：受损子 L1 展示 `已受损` 徽标与 `<button class="sjda-mini" data-sjda-sumregen="<c.id>">重生成</button>`（并可提供 `编辑` 按钮）。
     - 在 `storyGenSummary({ regen: true })` 的 L2 分支（L322–328）：检查 `childSums` 是否全部完好；若存在受损子 L1，拦截模型调用、给出明确提示（请先展开「查看原分卷」重生成受损子卷，或删卷后重新合卷）并返回 `{ ok: false, why: 'broken_children' }`。
     - 在 `_test/test-story-volumes.mjs` 补测：含受损子 L1 时直接重生成 L2 返回 `{ ok: false, why: 'broken_children' }`；先修子卷再修 L2 全链路通过。

3. **`script/src/07-ui-pages.js:585-587`**（P1 · 自动封卷失败前提前推进 `st.autoSumAt`，单次 API 异常会跳过整整 30 轮）
   - 问题：`storyMaybeAutoSummary()` 在调用 `await storyGenSummary(...)` 前就落盘了 `st.autoSumAt = aiN`，若模型调用超时/报错/返回空，`st.autoSumAt` 已被改写，后续整整 30 轮都不会重试自动封卷。
   - 修复要求：
     - 移除调用前提前写死 `st.autoSumAt = aiN`（`storyGenSummary` L471 已在成功时写入 `st.autoSumAt = curAiCount()`）；改用内存态同轮防重标记（`chatKey + '|' + aiN`）防同轮并发/连触，确保单次失败不推进持久化 `st.autoSumAt`，下一轮可自然重试；成功写入后同轮 `aiN` 仍保持幂等不重触。
     - 在 `_test/test-story-volumes.mjs` 补测：第 30 轮自动封卷模型抛错失败 → `autoSumAt` 仍为 0，第 31 轮再次管理时能自动补触发并成功封卷。

4. **`script/src/04-story-inject.js:464-474`**（P2 · `storySortSums` 比较器非传递性风险）
   - 问题：`ka.ev !== 1e9 && kb.ev !== 1e9` 局部跳字段比较在 `legacy` 与多个普通卷混排时可能违背严格弱序。
   - 修复要求：`storySumSortKey` 增加 `tier: node.legacy ? 0 : 1`，`storySortSums` 严格按全序元组 `(tier, ev, fl, at, seq, sumIdx)` 字典序比较。

5. **`script/src/07-ui-pages.js:88` & `script/src/07-ui-pages.js:150`**（P2 · 卡片头部与最新卷存在重复的「编辑」按钮）
   - 问题：卡片头部有 `data-sjda-sumedit="1"`，下方最新分卷行又有 `data-sjda-sumedit="<s.id>"`，视觉冗余。
   - 修复要求：移除卡片头部重复的 `编辑` 按钮（头部仅保留 `清空`），最新分卷的编辑按钮改为 `data-sjda-sumedit="1"`（与 `data-sjda-sumview="1"` / `data-sjda-summeta="1"` 对齐，继续兼容 `test-ui-v2.mjs:2334`），其余分卷仍传 `s.id`。

## Summary
主体架构与森林降级思路落地得很扎实，但在「L2 过时/受损联动闭环」与「自动封卷失败回退」两处存在真实 P1 缺陷。请按上述 5 项精确修复、重跑 `node ext/build-ext.mjs` 与全量测试后交回 Round 2 复验。
